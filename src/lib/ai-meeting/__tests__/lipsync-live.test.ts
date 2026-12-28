import { describe, expect, it } from "vitest";
import { bestShift, followShift, openness, patchRect, toGray, trackRect } from "../lipsync-live";

/** A picture of soft blobs (like a face's texture), w by h. */
const scene = (w: number, h: number, ox = 0, oy = 0): Uint8Array => {
  const g = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = x - ox, Y = y - oy;
    g[y * w + x] = Math.max(0, Math.min(255, 120 + 70 * Math.sin(X / 5) * Math.cos(Y / 7) + 40 * Math.sin((X + Y) / 11)));
  }
  return g;
};

describe("bestShift", () => {
  it.each([[0, 0], [3, 0], [-4, 2], [2, -5], [6, 6]])("finds a head that moved by (%i, %i)", (dx, dy) => {
    expect(bestShift(scene(64, 48), scene(64, 48, dx, dy), 64, 48, 8)).toEqual({ dx, dy });
  });
  it("reports no move for the same picture", () => {
    expect(bestShift(scene(64, 48), scene(64, 48), 64, 48, 6)).toEqual({ dx: 0, dy: 0 });
  });
});

describe("regions", () => {
  it("keep the patch and the tracked area inside the video, around the mouth", () => {
    for (const m of [{ x: 0.5, y: 0.66 }, { x: 0.2, y: 0.15 }, { x: 0.8, y: 0.92 }]) {
      for (const r of [patchRect(m, 1280, 720), trackRect(m, 1280, 720)]) {
        expect(r.x).toBeGreaterThanOrEqual(0); expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.x + r.w).toBeLessThanOrEqual(1280); expect(r.y + r.h).toBeLessThanOrEqual(720);
      }
    }
    const p = patchRect({ x: 0.5, y: 0.66 }, 1280, 720);
    expect(p.x).toBeLessThan(640); expect(p.x + p.w).toBeGreaterThan(640);
    expect(p.y).toBeLessThan(0.66 * 720); expect(p.y + p.h).toBeGreaterThan(0.66 * 720);
    expect(trackRect({ x: 0.5, y: 0.66 }, 1280, 720).y + trackRect({ x: 0.5, y: 0.66 }, 1280, 720).h).toBeLessThan(0.66 * 720); // above the mouth
  });
});

describe("openness", () => {
  const rect = (darkShare: number) => { const g = new Uint8Array(1000).fill(190); for (let i = 0; i < 1000 * darkShare; i++) g[i] = 30; return g; };
  it("is low for closed lips and high for an open mouth", () => {
    expect(openness(rect(0.04))).toBeLessThan(0.08);
    expect(openness(rect(0.35))).toBeGreaterThan(0.25);
    expect(openness(new Uint8Array(0))).toBe(0);
  });
});

describe("toGray / followShift", () => {
  it("turns RGBA into brightness", () => {
    expect(Array.from(toGray([255, 255, 255, 255, 0, 0, 0, 255]))).toEqual([255, 0]);
  });
  it("glides toward the new position", () => {
    expect(followShift({ dx: 0, dy: 0 }, { dx: 10, dy: -5 }, 0.5)).toEqual({ dx: 5, dy: -2.5 });
  });
});
