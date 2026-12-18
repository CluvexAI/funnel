// What can be measured on the finished picture (server only: uses sharp). The Quality Assurance Engine (quality.ts) turns these numbers into points.
// Everything is computed on small greyscale copies, so a check takes a few tens of milliseconds.

import type { Box } from "./presets";
import { THUMB_H, THUMB_W } from "./types";

export interface Pixels {
  width: number; height: number; bytes: number; format: string; space: string;
  /** Variance of the Laplacian on a 640 px wide copy: higher is sharper. A blurry or flat picture is below ~60. */
  sharpness: number;
  /** The same, inside the face box (null without a face). */
  faceSharpness: number | null;
  /** Spread of brightness (0 to 128). Low means a flat, low-contrast picture. */
  lumaStd: number;
  /** Share of pixels that are edges (0 to 1): a busy picture is high. */
  edgeDensity: number;
  /** Edge density in the outer 4 percent frame divided by the density overall. Above ~1.6 something important runs to the edge. */
  edgeRatio: number;
  /** Brightness spread and edge density at phone size (168 px wide). */
  mobileStd: number; mobileEdge: number;
  /** Average spread of the colour channels (0 to 1). */
  colourSpread: number;
  /** Where the dark and bright weight sits left to right, -1 (all on the left) to 1. */
  balance: number;
}

type Grey = { data: Uint8Array; w: number; h: number };

async function grey(sharp: typeof import("sharp").default, bytes: Buffer, width: number): Promise<Grey> {
  const { data, info } = await sharp(bytes, { failOn: "none" }).resize({ width }).greyscale().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), w: info.width, h: info.height };
}

/** Laplacian response at one pixel (4-neighbour). */
const lap = (g: Grey, x: number, y: number) => 4 * g.data[y * g.w + x] - g.data[y * g.w + x - 1] - g.data[y * g.w + x + 1] - g.data[(y - 1) * g.w + x] - g.data[(y + 1) * g.w + x];

function edges(g: Grey, box?: { x0: number; y0: number; x1: number; y1: number }) {
  const { x0, y0, x1, y1 } = box ?? { x0: 1, y0: 1, x1: g.w - 1, y1: g.h - 1 };
  let n = 0, sum = 0, sum2 = 0, strong = 0;
  for (let y = Math.max(1, y0); y < Math.min(g.h - 1, y1); y++) for (let x = Math.max(1, x0); x < Math.min(g.w - 1, x1); x++) {
    const l = lap(g, x, y);
    n++; sum += l; sum2 += l * l;
    if (Math.abs(l) > 40) strong++;
  }
  if (!n) return { variance: 0, density: 0 };
  const mean = sum / n;
  return { variance: sum2 / n - mean * mean, density: strong / n };
}

/** Measures the rendered thumbnail. `face` is the face box in the 1280 x 720 layout, when there is a face. */
export async function measurePixels(bytes: Buffer, face?: Box): Promise<Pixels> {
  const sharp = (await import("sharp")).default;
  const meta = await sharp(bytes, { failOn: "none" }).metadata();
  const g = await grey(sharp, bytes, 640);
  const all = edges(g);

  let sum = 0, sum2 = 0;
  for (let i = 0; i < g.data.length; i++) { const v = g.data[i]; sum += v; sum2 += v * v; }
  const mean = sum / g.data.length;
  const lumaStd = Math.sqrt(Math.max(0, sum2 / g.data.length - mean * mean));

  // Edge energy in the outer 4 percent frame, against the whole picture.
  const mx = Math.round(g.w * 0.04), my = Math.round(g.h * 0.04);
  let em = 0, emN = 0;
  for (let y = 1; y < g.h - 1; y++) for (let x = 1; x < g.w - 1; x++) {
    if (x >= mx && x < g.w - mx && y >= my && y < g.h - my) continue;
    emN++; if (Math.abs(lap(g, x, y)) > 40) em++;
  }
  const edgeRatio = all.density > 0.002 && emN ? em / emN / all.density : 1;

  // Which side carries more weight (distance from the average brightness), left to right.
  let left = 0, right = 0;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) { const d = Math.abs(g.data[y * g.w + x] - mean); if (x < g.w / 2) left += d; else right += d; }
  const balance = left + right > 0 ? (right - left) / (left + right) : 0;

  let faceSharpness: number | null = null;
  if (face) {
    const f = edges(g, { x0: Math.round((face.x / THUMB_W) * g.w), y0: Math.round((face.y / THUMB_H) * g.h), x1: Math.round(((face.x + face.w) / THUMB_W) * g.w), y1: Math.round(((face.y + face.h) / THUMB_H) * g.h) });
    faceSharpness = f.variance;
  }

  const m = await grey(sharp, bytes, 168);
  let ms = 0, ms2 = 0;
  for (let i = 0; i < m.data.length; i++) { ms += m.data[i]; ms2 += m.data[i] * m.data[i]; }
  const mm = ms / m.data.length;
  const mobileStd = Math.sqrt(Math.max(0, ms2 / m.data.length - mm * mm));

  const stats = await sharp(bytes, { failOn: "none" }).resize({ width: 160 }).removeAlpha().stats();
  const colourSpread = stats.channels.length ? stats.channels.reduce((s, c) => s + c.stdev, 0) / stats.channels.length / 255 : 0;

  return {
    width: meta.width ?? 0, height: meta.height ?? 0, bytes: bytes.length, format: meta.format ?? "", space: meta.space ?? "",
    sharpness: all.variance, faceSharpness, lumaStd, edgeDensity: all.density, edgeRatio, mobileStd, mobileEdge: edges(m).density, colourSpread, balance,
  };
}
