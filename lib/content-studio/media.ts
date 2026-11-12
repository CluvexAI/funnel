// Content Studio — Media Service (plan §8). Validates dimensions, aspect ratio, file
// size and duration per platform, and records the per-platform verdict on the asset.
// Image dimensions are read from the file headers (PNG/JPEG/GIF/WebP) so validation works
// without external dependencies; video duration/codec is accepted from the uploader and
// marked "unverified" otherwise.

import type { MediaSpecCheck, Platform, PostFormat } from "./types";

export interface ImageDims {
  width: number;
  height: number;
  type: "png" | "jpeg" | "gif" | "webp" | "unknown";
}

/** Parse image dimensions from a buffer's header bytes. Returns null when unrecognised. */
export function readImageDims(buf: Uint8Array): ImageDims | null {
  const b = buf;
  // PNG: 8-byte signature + IHDR width/height at offset 16 (big-endian 32-bit).
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    const width = (b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19];
    const height = (b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23];
    return { width, height, type: "png" };
  }
  // GIF: "GIF87a"/"GIF89a", little-endian 16-bit width/height at offset 6/8.
  if (b.length >= 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) {
    const width = b[6] | (b[7] << 8);
    const height = b[8] | (b[9] << 8);
    return { width, height, type: "gif" };
  }
  // WebP: "RIFF....WEBP", then VP8/VP8L/VP8X chunk.
  if (
    b.length >= 30 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
  ) {
    const fourcc = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (fourcc === "VP8X") {
      const width = 1 + (b[24] | (b[25] << 8) | (b[26] << 16));
      const height = 1 + (b[27] | (b[28] << 8) | (b[29] << 16));
      return { width, height, type: "webp" };
    }
    if (fourcc === "VP8 ") {
      const width = b[26] | (b[27] << 8);
      const height = b[28] | (b[29] << 8);
      return { width: width & 0x3fff, height: height & 0x3fff, type: "webp" };
    }
    if (fourcc === "VP8L") {
      const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      return { width, height, type: "webp" };
    }
    return null;
  }
  // JPEG: scan segments for a SOFn marker (0xC0–0xC3, 0xC5–0xC7, 0xC9–0xCB, 0xCD–0xCF).
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let off = 2;
    while (off + 8 < b.length) {
      if (b[off] !== 0xff) {
        off++;
        continue;
      }
      const marker = b[off + 1];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const height = (b[off + 5] << 8) | b[off + 6];
        const width = (b[off + 7] << 8) | b[off + 8];
        return { width, height, type: "jpeg" };
      }
      const segLen = (b[off + 2] << 8) | b[off + 3];
      if (segLen < 2) break;
      off += 2 + segLen;
    }
    return null;
  }
  return null;
}

export interface MediaSpec {
  type: "image" | "video";
  bytes: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
}

interface PlatformSpec {
  imageMaxBytes: number;
  videoMaxBytes: number;
  videoMaxMs: number;
  videoMinMs: number;
  aspectMin: number;
  aspectMax: number;
  /** Reels / vertical video are 9:16 (0.56) — wider allowance than still images. */
  videoAspectMin: number;
  minDim: number;
  needsMedia: boolean;
}

/** Plan §5 matrix + common platform ingestion limits (verify at build start). */
export const PLATFORM_SPECS: Record<Platform, PlatformSpec> = {
  facebook: {
    imageMaxBytes: 10 * 1024 * 1024,
    videoMaxBytes: 1024 * 1024 * 1024,
    videoMaxMs: 4 * 60 * 60 * 1000,
    videoMinMs: 1000,
    aspectMin: 0.8,
    aspectMax: 1.91,
    videoAspectMin: 0.5,
    minDim: 600,
    needsMedia: false,
  },
  instagram: {
    imageMaxBytes: 8 * 1024 * 1024,
    videoMaxBytes: 250 * 1024 * 1024,
    videoMaxMs: 15 * 60 * 1000, // Reels up to 15 min via API (verify current)
    videoMinMs: 3000,
    aspectMin: 0.8,
    aspectMax: 1.91,
    videoAspectMin: 0.5,
    minDim: 320,
    needsMedia: true, // Instagram always requires media (plan §2)
  },
  gbp: {
    imageMaxBytes: 5 * 1024 * 1024,
    videoMaxBytes: 100 * 1024 * 1024,
    videoMaxMs: 30 * 1000,
    videoMinMs: 1000,
    aspectMin: 0.8,
    aspectMax: 1.91,
    videoAspectMin: 0.5,
    minDim: 250,
    needsMedia: false,
  },
  linkedin: {
    imageMaxBytes: 8 * 1024 * 1024,
    videoMaxBytes: 200 * 1024 * 1024,
    videoMaxMs: 10 * 60 * 1000,
    videoMinMs: 3000,
    aspectMin: 0.5,
    aspectMax: 2.4,
    videoAspectMin: 0.4,
    minDim: 200,
    needsMedia: false,
  },
};

export const FORMAT_MEDIA: Record<PostFormat, ("image" | "video")[]> = {
  text: [],
  image: ["image"],
  video: ["video"],
  reel: ["video"],
  carousel: ["image"],
  offer: ["image"],
  event: ["image"],
};

/** Validate one asset against a platform's ingestion rules. */
export function validateMediaSpec(spec: MediaSpec, platform: Platform): MediaSpecCheck {
  const rules = PLATFORM_SPECS[platform];
  const reasons: string[] = [];
  const dims = spec.width != null && spec.height != null ? { width: spec.width, height: spec.height } : null;

  if (spec.type === "image") {
    if (spec.bytes > rules.imageMaxBytes) {
      reasons.push(`Image ${(spec.bytes / 1e6).toFixed(1)}MB exceeds ${platform} limit ${(rules.imageMaxBytes / 1e6).toFixed(0)}MB.`);
    }
  } else {
    if (spec.bytes > rules.videoMaxBytes) {
      reasons.push(`Video ${(spec.bytes / 1e6).toFixed(1)}MB exceeds ${platform} limit ${(rules.videoMaxBytes / 1e6).toFixed(0)}MB.`);
    }
    if (spec.durationMs != null) {
      if (spec.durationMs > rules.videoMaxMs) {
        reasons.push(`Video ${Math.round(spec.durationMs / 1000)}s exceeds ${platform} limit ${Math.round(rules.videoMaxMs / 1000)}s.`);
      }
      if (spec.durationMs < rules.videoMinMs) {
        reasons.push(`Video ${Math.round(spec.durationMs / 1000)}s is below ${platform} minimum ${Math.round(rules.videoMinMs / 1000)}s.`);
      }
    }
  }

  if (dims) {
    if (dims.width < rules.minDim || dims.height < rules.minDim) {
      reasons.push(`${dims.width}×${dims.height} is below the ${platform} minimum of ${rules.minDim}px.`);
    }
    const aspect = dims.width / dims.height;
    const aMin = spec.type === "video" ? rules.videoAspectMin : rules.aspectMin;
    if (aspect < aMin || aspect > rules.aspectMax) {
      reasons.push(`Aspect ${aspect.toFixed(2)} falls outside the ${platform} range ${aMin}–${rules.aspectMax}.`);
    }
  }

  return { ok: reasons.length === 0, reasons };
}

/** Validate the full media set a variant wants to publish. */
export function validateVariantMedia(
  assets: MediaSpec[],
  platform: Platform,
  format: PostFormat,
): MediaSpecCheck {
  const reasons: string[] = [];
  const wanted = FORMAT_MEDIA[format];
  const has = assets.map((a) => a.type);
  if (wanted.length > 0 && assets.length === 0) {
    return { ok: false, reasons: [`Format "${format}" requires ${wanted.join("/")} media on ${platform}.`] };
  }
  if (wanted.length > 0 && !wanted.some((t) => has.includes(t))) {
    reasons.push(`Format "${format}" needs ${wanted.join("/")} media on ${platform}, got ${has.join("/") || "none"}.`);
  }
  for (const asset of assets) {
    const check = validateMediaSpec(asset, platform);
    if (!check.ok) reasons.push(...check.reasons);
  }
  return { ok: reasons.length === 0, reasons };
}
