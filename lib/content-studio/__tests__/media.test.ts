// Content Studio — media validation (plan §8, §16): header dimension parsing and
// per-platform spec checks.
import { describe, expect, it } from "vitest";
import { PLATFORM_SPECS, readImageDims, validateMediaSpec, validateVariantMedia } from "@/lib/content-studio/media";

function pngBytes(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(24);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  // IHDR length + type omitted — parser only needs the signature and offset 16..23.
  buf[16] = (width >>> 24) & 0xff;
  buf[17] = (width >>> 16) & 0xff;
  buf[18] = (width >>> 8) & 0xff;
  buf[19] = width & 0xff;
  buf[20] = (height >>> 24) & 0xff;
  buf[21] = (height >>> 16) & 0xff;
  buf[22] = (height >>> 8) & 0xff;
  buf[23] = height & 0xff;
  return buf;
}

function gifBytes(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(10);
  buf.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0);
  buf[6] = width & 0xff;
  buf[7] = (width >>> 8) & 0xff;
  buf[8] = height & 0xff;
  buf[9] = (height >>> 8) & 0xff;
  return buf;
}

function jpegBytes(width: number, height: number): Uint8Array {
  // SOI + SOF0 segment carrying precision and the dimensions.
  const buf = new Uint8Array(11);
  buf.set([0xff, 0xd8, 0xff, 0xc0], 0);
  buf[4] = 0x00;
  buf[5] = 0x0b; // segment length
  buf[6] = 0x08; // precision
  buf[7] = (height >>> 8) & 0xff;
  buf[8] = height & 0xff;
  buf[9] = (width >>> 8) & 0xff;
  buf[10] = width & 0xff;
  return buf;
}

describe("readImageDims", () => {
  it("parses PNG, GIF and JPEG headers", () => {
    expect(readImageDims(pngBytes(1080, 1080))).toEqual({ width: 1080, height: 1080, type: "png" });
    expect(readImageDims(gifBytes(480, 320))).toEqual({ width: 480, height: 320, type: "gif" });
    expect(readImageDims(jpegBytes(1200, 628))).toEqual({ width: 1200, height: 628, type: "jpeg" });
  });

  it("returns null for unrecognised bytes", () => {
    expect(readImageDims(new Uint8Array([1, 2, 3, 4]))).toBeNull();
  });
});

describe("validateMediaSpec", () => {
  it("accepts a valid square image on all platforms", () => {
    const spec = { type: "image" as const, bytes: 1_000_000, width: 1080, height: 1080, durationMs: null };
    for (const platform of ["facebook", "instagram", "gbp"] as const) {
      expect(validateMediaSpec(spec, platform).ok, platform).toBe(true);
    }
  });

  it("rejects oversized files and bad aspect ratios", () => {
    const big = { type: "image" as const, bytes: PLATFORM_SPECS.instagram.imageMaxBytes + 1, width: 1080, height: 1080, durationMs: null };
    expect(validateMediaSpec(big, "instagram").ok).toBe(false);

    const wide = { type: "image" as const, bytes: 1000, width: 3000, height: 500, durationMs: null };
    const check = validateMediaSpec(wide, "facebook");
    expect(check.ok).toBe(false);
    expect(check.reasons.join(" ")).toContain("Aspect");
  });

  it("checks video duration bounds per platform", () => {
    const longReel = { type: "video" as const, bytes: 10_000_000, width: 1080, height: 1920, durationMs: 20 * 60 * 1000 };
    expect(validateMediaSpec(longReel, "instagram").ok).toBe(false);
    const tiny = { type: "video" as const, bytes: 10_000, width: 1080, height: 1920, durationMs: 500 };
    expect(validateMediaSpec(tiny, "facebook").ok).toBe(false);
  });

  it("checks minimum dimensions", () => {
    const tiny = { type: "image" as const, bytes: 1000, width: 100, height: 100, durationMs: null };
    const check = validateMediaSpec(tiny, "facebook");
    expect(check.ok).toBe(false);
    expect(check.reasons.join(" ")).toContain("minimum");
  });
});

describe("validateVariantMedia", () => {
  it("requires media for Instagram and for media formats", () => {
    expect(validateVariantMedia([], "instagram", "image").ok).toBe(false);
    expect(validateVariantMedia([{ type: "image", bytes: 1000, width: 1080, height: 1080, durationMs: null }], "instagram", "image").ok).toBe(true);
    expect(validateVariantMedia([{ type: "video", bytes: 1000, width: 1080, height: 1080, durationMs: 10_000 }], "facebook", "image").ok).toBe(false);
  });

  it("allows text posts without media on Facebook", () => {
    expect(validateVariantMedia([], "facebook", "text").ok).toBe(true);
  });
});
