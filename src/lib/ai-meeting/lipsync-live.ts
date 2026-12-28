// AI Meeting, live lip-sync on the persona's own video, with nothing outside the app. The recorded video carries the real head, hand and body movement,
// but its mouth says whatever the person said when they recorded it. So while the AI speaks, a closed mouth taken from a quiet frame of the same video
// is laid over the mouth (following the head as it moves), and that patch opens and closes with the AI's voice. Pure maths here, shared by the page and the tests;
// the page does the drawing.

import type { Mouth } from "./face-math";

export interface Rect { x: number; y: number; w: number; h: number }

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** The patch laid over the mouth, in video pixels: wide enough to hide a talking mouth, with room below for the jaw, and narrow enough to stay inside the face. */
export function patchRect(m: Mouth, vw: number, vh: number): Rect {
  const w = vw * 0.20, h = vh * 0.15;
  const x = clamp(m.x * vw - w / 2, 0, vw - w), y = clamp(m.y * vh - h * 0.40, 0, vh - h);
  return { x, y, w, h };
}

/** The part of the face that does not move when talking (cheeks, nose, eyes), above the mouth, used to follow the head. Video pixels. */
export function trackRect(m: Mouth, vw: number, vh: number): Rect {
  const w = vw * 0.26, h = vh * 0.24;
  const x = clamp(m.x * vw - w / 2, 0, vw - w), y = clamp(m.y * vh - vh * 0.31, 0, vh - h);
  return { x, y, w, h };
}

/** Brightness (0 to 255) of each pixel from RGBA bytes. */
export function toGray(rgba: ArrayLike<number>): Uint8Array {
  const n = Math.floor(rgba.length / 4), out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = (rgba[i * 4] * 77 + rgba[i * 4 + 1] * 150 + rgba[i * 4 + 2] * 29) >> 8;
  return out;
}

/**
 * How far `cur` has moved against `ref` (two same-size grey pictures, w by h), in pixels, searching up to `range` each way. The shift with the smallest
 * total difference wins; ties keep the smaller move. Only the middle of the picture is compared, so what slides in at the edge cannot fool it.
 */
export function bestShift(ref: Uint8Array, cur: Uint8Array, w: number, h: number, range: number): { dx: number; dy: number } {
  let best = Infinity, bx = 0, by = 0;
  const r = Math.max(0, Math.floor(range));
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      let sad = 0;
      for (let y = r; y < h - r; y++) {
        const a = y * w, b = (y + dy) * w + dx;
        for (let x = r; x < w - r; x++) sad += Math.abs(ref[a + x] - cur[b + x]);
      }
      const score = sad + (Math.abs(dx) + Math.abs(dy)) * 0.5;
      if (score < best) { best = score; bx = dx; by = dy; }
    }
  }
  return { dx: bx, dy: by };
}

/** How open a mouth looks in a grey picture of just the mouth area: the share of clearly dark pixels (the inside of an open mouth), 0 to 1. */
export function openness(gray: Uint8Array): number {
  if (!gray.length) return 0;
  let sum = 0;
  for (let i = 0; i < gray.length; i++) sum += gray[i];
  const cut = (sum / gray.length) * 0.55;
  let dark = 0;
  for (let i = 0; i < gray.length; i++) if (gray[i] < cut) dark++;
  return dark / gray.length;
}

/** Smooths the followed position so the patch glides with the head and does not jitter from frame to frame. */
export function followShift(prev: { dx: number; dy: number }, next: { dx: number; dy: number }, k = 0.6): { dx: number; dy: number } {
  return { dx: prev.dx + (next.dx - prev.dx) * k, dy: prev.dy + (next.dy - prev.dy) * k };
}
