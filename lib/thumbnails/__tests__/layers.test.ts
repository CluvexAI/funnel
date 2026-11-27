import { describe, expect, it } from "vitest";
import { addImage, badgeBox, imageBox, movePoint, moveImageOrder, newImageLayer, panBackground, placeSide, removeImage, resizeEdge, resizeWidth, scaleWidth, updateImage, withSize } from "../layers";
import { MAX_IMAGES, THUMB_H, THUMB_W } from "../types";
import { spec } from "./fixtures";

describe("pictures on the thumbnail", () => {
  it("a new picture is centred, keeps its shape, and is never taller than 70% of the canvas", () => {
    const wide = newImageLayer("/api/uploads/a.jpg", 2);
    expect(wide).toMatchObject({ x: 0.5, y: 0.5, ar: 2 });
    const tall = newImageLayer("/api/uploads/b.jpg", 0.25);
    expect(imageBox(tall).h).toBeLessThanOrEqual(0.7 + 1e-9);
    expect(imageBox(wide).h).toBeLessThanOrEqual(0.7 + 1e-9);
    expect(newImageLayer("/api/uploads/c.jpg", NaN).ar).toBe(1);
    expect(newImageLayer("/api/uploads/c.jpg", 999).ar).toBe(5);
  });
  it("the box keeps the picture's proportions on the 16:9 canvas", () => {
    const b = imageBox({ x: 0.5, y: 0.5, w: 0.5, ar: 1 });
    expect(b.w * THUMB_W).toBeCloseTo(b.h * THUMB_H, 5);
  });
  it("adds at most four pictures and keeps the others untouched", () => {
    let s = spec();
    for (let i = 0; i < 6; i++) s = addImage(s, newImageLayer(`/api/uploads/${i}.jpg`, 1));
    expect(s.images).toHaveLength(MAX_IMAGES);
    expect(s.images![0].src).toBe("/api/uploads/0.jpg");
  });
  it("moves by a drag and never leaves the canvas", () => {
    expect(movePoint({ x: 0.5, y: 0.5 }, 0.1, -0.2)).toEqual({ x: 0.6, y: 0.3 });
    expect(movePoint({ x: 0.9, y: 0.1 }, 0.5, -0.5)).toEqual({ x: 1, y: 0 });
  });
  it("resizing from the corner grows about the centre and stays within limits", () => {
    expect(resizeWidth(0.3, 0.1)).toBeCloseTo(0.5, 5);
    expect(resizeWidth(0.3, -5)).toBe(0.06);
    expect(resizeWidth(0.3, 5)).toBe(1.2);
  });
  it("updates, removes and re-orders pictures", () => {
    let s = addImage(addImage(spec(), newImageLayer("/api/uploads/a.jpg", 1)), newImageLayer("/api/uploads/b.jpg", 1));
    s = updateImage(s, 1, { rotate: 12, shape: "round" });
    expect(s.images![1]).toMatchObject({ rotate: 12, shape: "round" });
    expect(s.images![0].rotate).toBe(0);
    s = moveImageOrder(s, 0, 1);
    expect(s.images!.map((l) => l.src)).toEqual(["/api/uploads/b.jpg", "/api/uploads/a.jpg"]);
    expect(moveImageOrder(s, 1, 1)).toBe(s);
    expect(removeImage(s, 0).images).toHaveLength(1);
    expect(removeImage(spec(), 0).images).toEqual([]);
  });
  it("puts a picture on the left, centre or right with none of it cut off, however large", () => {
    for (const w of [0.1, 0.3, 0.6, 1.2]) {
      const half = Math.min(0.5, w / 2);
      const left = placeSide({ w }, "left"), right = placeSide({ w }, "right"), mid = placeSide({ w }, "center");
      // A picture as wide as the canvas has nowhere to go, so left and right meet in the middle.
      if (w < 0.9) expect(left).toBeLessThan(right); else expect(left).toBeLessThanOrEqual(right);
      expect(left - half).toBeGreaterThanOrEqual(-1e-9);
      expect(right + half).toBeLessThanOrEqual(1 + 1e-9);
      expect(mid).toBe(0.5);
    }
    expect(placeSide({ w: 0.3 }, "left")).toBeCloseTo(0.19, 5);
    expect(placeSide({ w: 0.3 }, "right")).toBeCloseTo(0.81, 5);
  });
  it("larger and smaller buttons change the width by a fixed factor within limits", () => {
    expect(scaleWidth(0.3, 1.2)).toBeCloseTo(0.36, 5);
    expect(scaleWidth(0.3, 1 / 1.2)).toBeCloseTo(0.25, 5);
    expect(scaleWidth(0.07, 0.1)).toBe(0.06);
    expect(scaleWidth(1, 3)).toBe(1.2);
  });
  it("badges have a box to grab", () => {
    for (const kind of ["number", "label", "arrow", "circle"] as const) { const b = badgeBox({ x: 0.5, y: 0.5, scale: 1, kind }); expect(b.w).toBeGreaterThan(0); expect(b.h).toBeGreaterThan(0); }
  });
});

describe("stretching a picture lengthwise or widthwise", () => {
  // A square-ish picture (width and height in pixels are equal), centred.
  const base = (() => { const l = { x: 0.5, y: 0.5, w: 0.4, ar: 1 }; return { ...l, h: imageBox(l).h }; })();
  const after = (l: { x: number; y: number; w: number; ar: number }) => imageBox(l);

  it("dragging the right edge makes it wider and moves nothing else: the left edge and the height stay put", () => {
    const r = resizeEdge(base, "right", 0.1, 0.3);
    const b = after(r);
    expect(b.w).toBeCloseTo(0.5, 5);
    expect(b.h).toBeCloseTo(base.h, 5);
    expect(b.cx - b.w / 2).toBeCloseTo(0.5 - 0.2, 5);
    expect(b.cy).toBeCloseTo(0.5, 5);
  });
  it("dragging the left edge keeps the right edge fixed", () => {
    const b = after(resizeEdge(base, "left", -0.1, 0));
    expect(b.w).toBeCloseTo(0.5, 5);
    expect(b.cx + b.w / 2).toBeCloseTo(0.5 + 0.2, 5);
  });
  it("dragging the bottom edge makes it taller and the top edge stays; the top edge makes it shorter from above", () => {
    const down = after(resizeEdge(base, "bottom", 0.4, 0.1));
    expect(down.h).toBeCloseTo(base.h + 0.1, 5);
    expect(down.w).toBeCloseTo(0.4, 5);
    expect(down.cy - down.h / 2).toBeCloseTo(0.5 - base.h / 2, 5);
    const up = after(resizeEdge(base, "top", 0, 0.1));
    expect(up.h).toBeCloseTo(base.h - 0.1, 5);
    expect(up.cy + up.h / 2).toBeCloseTo(0.5 + base.h / 2, 5);
  });
  it("never shrinks a side below the minimum or grows it past the maximum, and keeps the centre on the canvas", () => {
    expect(after(resizeEdge(base, "right", -5, 0)).w).toBeCloseTo(0.06, 5);
    expect(after(resizeEdge(base, "right", 5, 0)).w).toBeCloseTo(1.2, 5);
    expect(after(resizeEdge(base, "bottom", 0, -5)).h).toBeCloseTo(0.06, 5);
    const near = resizeEdge({ x: 0.98, y: 0.5, w: 0.1, ar: 1 }, "right", 5, 0);
    expect(near.x).toBeLessThanOrEqual(1);
  });
  it("the width and height sliders each change one side", () => {
    const t = withSize(0.8, 0.2);
    const b = imageBox({ x: 0.5, y: 0.5, ...t });
    expect(b.w).toBeCloseTo(0.8, 5);
    expect(b.h).toBeCloseTo(0.2, 5);
    expect(withSize(9, -1)).toEqual(withSize(1.2, 0.06));
  });
});

describe("dragging the background photo", () => {
  const photo = (zoom: number, x = 0, y = 0) => ({ kind: "image" as const, src: "/api/uploads/a.jpg", x, y, zoom, blur: 0, darken: 0 });
  it("does nothing at zoom 1 (the photo already fills the canvas) and for designed art", () => {
    const p = photo(1);
    expect(panBackground(p, 0.3, 0.3)).toBe(p);
    const d = { kind: "designed" as const, art: "orbs" as const, seed: 1, darken: 0 };
    expect(panBackground(d, 0.3, 0.3)).toBe(d);
  });
  it("moves a zoomed photo with the pointer and stops at its edges", () => {
    const moved = panBackground(photo(2), 0.25, 0);
    expect(moved.kind === "image" && moved.x).toBeCloseTo(0.5, 5);
    const far = panBackground(photo(2), 5, -5);
    expect(far.kind === "image" && [far.x, far.y]).toEqual([1, -1]);
  });
});
