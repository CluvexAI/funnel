// Minimal, dependency-free PNG writer + a tiny rasteriser for launcher icons.
//
// The Android build pipeline needs real PNGs (launcher mipmaps, the Play Store
// kit's 512×512 icon and 1024×500 feature graphic) but the repo deliberately
// carries no image libraries, so we encode them here: RGBA → filter-0 scanlines
// → zlib → PNG chunks. The glyph is the same shopping-bag mark as the vector
// launcher icon in lib/client-portals/android-project.ts.

import { deflateSync, inflateSync } from "node:zlib";
import { crc32 } from "./zip";

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** #RGB / #RRGGBB (any case) → RGBA. */
export function hexToRgba(hex: string, alpha = 255): Rgba {
  const v = hex.trim().replace(/^#/, "");
  const six = /^([0-9a-fA-F]{6})$/.exec(v);
  if (six) {
    const n = parseInt(six[1], 16);
    return { r: (n >> 16) & 0xff, g: (n >> 8) & 0xff, b: n & 0xff, a: alpha };
  }
  const three = /^([0-9a-fA-F]{3})$/.exec(v);
  if (three) {
    const [r, g, b] = three[1].split("");
    return {
      r: parseInt(r + r, 16),
      g: parseInt(g + g, 16),
      b: parseInt(b + b, 16),
      a: alpha,
    };
  }
  return { r: 0x33, g: 0x33, b: 0x33, a: alpha };
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "ascii"), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** Encode an RGBA buffer (row-major, 4 bytes/pixel) as a PNG. */
export function encodePng(width: number, height: number, rgba: Uint8Array): Buffer {
  if (rgba.length !== width * height * 4) {
    throw new Error(`RGBA buffer length ${rgba.length} ≠ ${width}×${height}×4`);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.writeUInt8(8, 8); // bit depth
  ihdr.writeUInt8(6, 9); // colour type: RGBA
  ihdr.writeUInt8(0, 10); // deflate
  ihdr.writeUInt8(0, 11); // adaptive filtering
  ihdr.writeUInt8(0, 12); // no interlace

  // Filter type 0 (None) per scanline.
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y += 1) {
    raw[y * (1 + width * 4)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(
      raw,
      y * (1 + width * 4) + 1,
    );
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ─── Rasteriser (rects, circles, the bag glyph) ─────────────────────────────

export class Canvas {
  readonly data: Uint8Array;

  constructor(
    readonly width: number,
    readonly height: number,
    fill: Rgba | null,
  ) {
    this.data = new Uint8Array(width * height * 4);
    if (fill) {
      for (let i = 0; i < width * height; i += 1) {
        this.data[i * 4] = fill.r;
        this.data[i * 4 + 1] = fill.g;
        this.data[i * 4 + 2] = fill.b;
        this.data[i * 4 + 3] = fill.a;
      }
    }
  }

  /** Source-over blend at one pixel. */
  blend(x: number, y: number, color: Rgba): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (y * this.width + x) * 4;
    const sa = color.a / 255;
    const da = this.data[i + 3] / 255;
    const oa = sa + da * (1 - sa);
    if (oa <= 0) return;
    this.data[i] = Math.round((color.r * sa + this.data[i] * da * (1 - sa)) / oa);
    this.data[i + 1] = Math.round((color.g * sa + this.data[i + 1] * da * (1 - sa)) / oa);
    this.data[i + 2] = Math.round((color.b * sa + this.data[i + 2] * da * (1 - sa)) / oa);
    this.data[i + 3] = Math.round(oa * 255);
  }

  fillRoundedRect(x: number, y: number, w: number, h: number, radius: number, color: Rgba): void {
    const r = Math.min(radius, w / 2, h / 2);
    for (let py = Math.floor(y); py < Math.ceil(y + h); py += 1) {
      for (let px = Math.floor(x); px < Math.ceil(x + w); px += 1) {
        // Distance to the nearest inner corner, in the rounded-rect metric.
        const cx = Math.max(x + r, Math.min(px + 0.5, x + w - r));
        const cy = Math.max(y + r, Math.min(py + 0.5, y + h - r));
        const dx = px + 0.5 - cx;
        const dy = py + 0.5 - cy;
        if (dx * dx + dy * dy <= r * r) this.blend(px, py, color);
      }
    }
  }

  fillCircle(cx: number, cy: number, radius: number, color: Rgba): void {
    const r2 = radius * radius;
    for (let py = Math.floor(cy - radius); py <= Math.ceil(cy + radius); py += 1) {
      for (let px = Math.floor(cx - radius); px <= Math.ceil(cx + radius); px += 1) {
        const dx = px + 0.5 - cx;
        const dy = py + 0.5 - cy;
        if (dx * dx + dy * dy <= r2) this.blend(px, py, color);
      }
    }
  }

  /** Thick circular arc between two angles (radians, y-down). */
  strokeArc(cx: number, cy: number, radius: number, width: number, from: number, to: number, color: Rgba): void {
    const steps = Math.max(16, Math.round(radius * 4));
    for (let i = 0; i <= steps; i += 1) {
      const t = from + ((to - from) * i) / steps;
      this.fillCircle(cx + Math.cos(t) * radius, cy + Math.sin(t) * radius, width / 2, color);
    }
  }

  /** Thick line segment with round caps — the primitive behind the monogram. */
  strokeSegment(x1: number, y1: number, x2: number, y2: number, width: number, color: Rgba): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.sqrt(dx * dx + dy * dy);
    const steps = Math.max(2, Math.ceil((len / Math.max(1, width / 2)) * 1.5));
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      this.fillCircle(x1 + dx * t, y1 + dy * t, width / 2, color);
    }
  }

  /** Polyline stroke with round joins — sampled arcs arrive as polylines. */
  strokePolyline(points: Array<[number, number]>, width: number, color: Rgba, closed = false): void {
    for (let i = 1; i < points.length; i += 1) {
      this.strokeSegment(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1], width, color);
    }
    if (closed && points.length > 2) {
      const last = points[points.length - 1];
      this.strokeSegment(last[0], last[1], points[0][0], points[0][1], width, color);
    }
  }

  /** Soft inner shadow: darken towards the rounded-rect edge, inside only. */
  innerShadow(radius: number, strength: number, blur: number): void {
    for (let y = 0; y < this.height; y += 1) {
      for (let x = 0; x < this.width; x += 1) {
        // Distance to the rounded-rect boundary (negative inside the blur zone).
        const cx = Math.max(radius, Math.min(x + 0.5, this.width - radius));
        const cy = Math.max(radius, Math.min(y + 0.5, this.height - radius));
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const distToCorner = Math.sqrt(dx * dx + dy * dy) - radius; // < 0 inside
        const edgeDist = Math.min(
          x + 0.5,
          y + 0.5,
          this.width - x - 0.5,
          this.height - y - 0.5,
          -distToCorner + radius,
        );
        const k = 1 - Math.min(1, Math.max(0, edgeDist / blur));
        if (k > 0) {
          const i = (y * this.width + x) * 4;
          const f = 1 - strength * k * k;
          this.data[i] = Math.round(this.data[i] * f);
          this.data[i + 1] = Math.round(this.data[i + 1] * f);
          this.data[i + 2] = Math.round(this.data[i + 2] * f);
        }
      }
    }
  }

  /** Punch out everything outside a centred circle (round launcher mask). */
  clipCircle(): void {
    const cx = this.width / 2;
    const cy = this.height / 2;
    const r2 = (Math.min(this.width, this.height) / 2) ** 2;
    for (let y = 0; y < this.height; y += 1) {
      for (let x = 0; x < this.width; x += 1) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        if (dx * dx + dy * dy > r2) this.data[(y * this.width + x) * 4 + 3] = 0;
      }
    }
  }
}

/**
 * Box-filter downsample — supersample the rasteriser (draw at size×factor) and
 * shrink for clean anti-aliased edges on monogram strokes and masks.
 */
export function downsample(rgba: Uint8Array, width: number, height: number, factor: number): Uint8Array {
  if (factor <= 1) return rgba;
  const w = Math.floor(width / factor);
  const h = Math.floor(height / factor);
  const out = new Uint8Array(w * h * 4);
  const area = factor * factor;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < factor; sy += 1) {
        for (let sx = 0; sx < factor; sx += 1) {
          const i = ((y * factor + sy) * width + (x * factor + sx)) * 4;
          // Premultiply so transparent pixels don't bleed into edges.
          const al = rgba[i + 3];
          r += rgba[i] * al;
          g += rgba[i + 1] * al;
          b += rgba[i + 2] * al;
          a += al;
        }
      }
      const o = (y * w + x) * 4;
      out[o] = a > 0 ? Math.round(r / a) : 0;
      out[o + 1] = a > 0 ? Math.round(g / a) : 0;
      out[o + 2] = a > 0 ? Math.round(b / a) : 0;
      out[o + 3] = Math.round(a / area);
    }
  }
  return out;
}

// ─── PNG decoder (uploaded logos) ───────────────────────────────────────────

export interface DecodedPng {
  width: number;
  height: number;
  rgba: Uint8Array;
}

/**
 * Minimal PNG reader for uploaded logos: 8-bit greyscale / RGB / RGBA / palette,
 * non-interlaced. That covers everything browsers emit from a canvas — the
 * upload flow normalises logos to PNG first. Other variants throw a clear error.
 */
export function decodePng(buf: Buffer): DecodedPng {
  if (buf.length < 8 || !buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    throw new Error("Not a PNG file");
  }

  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let palette: Buffer | null = null;
  let transparency: Buffer | null = null;
  const idat: Buffer[] = [];

  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("ascii", pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;

    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === "PLTE") {
      palette = Buffer.from(data);
    } else if (type === "tRNS") {
      transparency = Buffer.from(data);
    } else if (type === "IDAT") {
      idat.push(Buffer.from(data));
    } else if (type === "IEND") {
      break;
    }
  }

  if (!width || !height) throw new Error("PNG is missing IHDR");
  if (bitDepth !== 8) throw new Error(`Unsupported PNG bit depth ${bitDepth} — upload an 8-bit PNG`);
  if (interlace !== 0) throw new Error("Interlaced PNGs are not supported — re-save without interlacing");

  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 0 ? 1 : colorType === 3 ? 1 : 0;
  if (channels === 0) throw new Error(`Unsupported PNG colour type ${colorType}`);

  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = new Uint8Array(width * height * 4);

  // Unfilter scanline by scanline (filters: 0 None, 1 Sub, 2 Up, 3 Average, 4 Paeth).
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride));
    for (let i = 0; i < stride; i += 1) {
      const left = i >= channels ? line[i - channels] : 0;
      const up = prev[i];
      const upLeft = i >= channels ? prev[i - channels] : 0;
      if (filter === 1) line[i] = (line[i] + left) & 0xff;
      else if (filter === 2) line[i] = (line[i] + up) & 0xff;
      else if (filter === 3) line[i] = (line[i] + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        line[i] = (line[i] + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft)) & 0xff;
      } else if (filter !== 0) throw new Error(`Unsupported PNG filter ${filter}`);
    }
    for (let x = 0; x < width; x += 1) {
      const o = (y * width + x) * 4;
      if (colorType === 6) {
        out[o] = line[x * 4];
        out[o + 1] = line[x * 4 + 1];
        out[o + 2] = line[x * 4 + 2];
        out[o + 3] = line[x * 4 + 3];
      } else if (colorType === 2) {
        out[o] = line[x * 3];
        out[o + 1] = line[x * 3 + 1];
        out[o + 2] = line[x * 3 + 2];
        out[o + 3] = 255;
      } else if (colorType === 0) {
        out[o] = out[o + 1] = out[o + 2] = line[x];
        out[o + 3] = 255;
      } else if (colorType === 3) {
        const idx = line[x];
        if (!palette) throw new Error("Palette PNG is missing PLTE");
        out[o] = palette[idx * 3] ?? 0;
        out[o + 1] = palette[idx * 3 + 1] ?? 0;
        out[o + 2] = palette[idx * 3 + 2] ?? 0;
        out[o + 3] = transparency && idx < transparency.length ? transparency[idx] : 255;
      }
    }
    prev = line;
  }

  return { width, height, rgba: out };
}

/** Alpha-composite `src` onto `dst` at (dx, dy), scaled to (dw, dh), contain-fit. */
export function blitScaled(
  dst: Canvas,
  src: DecodedPng,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
): void {
  for (let y = 0; y < dh; y += 1) {
    for (let x = 0; x < dw; x += 1) {
      const sx = Math.min(src.width - 1, Math.floor((x * src.width) / dw));
      const sy = Math.min(src.height - 1, Math.floor((y * src.height) / dh));
      const si = (sy * src.width + sx) * 4;
      dst.blend(dx + x, dy + y, {
        r: src.rgba[si],
        g: src.rgba[si + 1],
        b: src.rgba[si + 2],
        a: src.rgba[si + 3],
      });
    }
  }
}
