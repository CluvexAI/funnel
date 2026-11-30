// The maths of moving things on the thumbnail: pure functions the drag-and-resize stage and the tests share. Positions and sizes are fractions of the canvas;
// the canvas shape (16:9, square, portrait, vertical) only matters when a width fraction is turned into a height, so those functions take the canvas size (default 16:9).

import { MAX_IMAGES, THUMB_H, THUMB_W, type Background, type Badge, type ImageLayer, type ThumbnailSpec } from "./types";

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const MIN_IMAGE_W = 0.06;
export const MAX_IMAGE_W = 1.2;

export interface Box { cx: number; cy: number; w: number; h: number }
/** The canvas size in pixels (only its shape matters). */
export interface Dims { w: number; h: number }
export const D169: Dims = { w: THUMB_W, h: THUMB_H };

/** An image's box on the canvas (fractions of the canvas width and height). */
export function imageBox(l: Pick<ImageLayer, "x" | "y" | "w" | "ar">, d: Dims = D169): Box {
  return { cx: l.x, cy: l.y, w: l.w, h: (l.w * d.w) / l.ar / d.h };
}

/** A badge's rough box, for dragging it (it is drawn round or as a label of about this size). */
export function badgeBox(b: Pick<Badge, "x" | "y" | "scale" | "kind">, d: Dims = D169): Box {
  const k = b.scale * Math.min(d.w / THUMB_W, d.h / THUMB_H);
  const px = (b.kind === "label" ? 240 : b.kind === "arrow" ? 300 : b.kind === "circle" ? 270 : 190) * k;
  return { cx: b.x, cy: b.y, w: px / d.w, h: ((b.kind === "label" ? 70 : b.kind === "arrow" ? 150 : b.kind === "circle" ? 220 : 190) * k) / d.h };
}

/** A new picture, centred, about a third of the width, and never taller than 70 % of the canvas. */
export function newImageLayer(src: string, ar: number, d: Dims = D169): ImageLayer {
  const a = clamp(Number.isFinite(ar) && ar > 0 ? ar : 1, 0.2, 5);
  const w = clamp(Math.min(0.35, (0.7 * d.h * a) / d.w), MIN_IMAGE_W, MAX_IMAGE_W);
  return { src, x: 0.5, y: 0.5, w, ar: a, rotate: 0, shape: "rounded", border: false };
}

export type Side = "left" | "center" | "right";
/** Puts a picture on the left, in the middle or on the right, fully inside the canvas (its centre is moved in far enough that no part is cut off). */
export function placeSide(l: Pick<ImageLayer, "w">, side: Side): number {
  const half = Math.min(0.5, l.w / 2);
  return clamp(side === "left" ? 0.04 + half : side === "right" ? 0.96 - half : 0.5, half, 1 - half);
}

/** Makes a picture larger or smaller by a factor (1.15 = 15 % larger), within limits. */
export const scaleWidth = (w: number, factor: number): number => clamp(w * factor, MIN_IMAGE_W, MAX_IMAGE_W);

/** Adds a picture (at most four); returns the spec unchanged when it is full. */
export function addImage(spec: ThumbnailSpec, layer: ImageLayer): ThumbnailSpec {
  const images = spec.images ?? [];
  return images.length >= MAX_IMAGES ? spec : { ...spec, images: [...images, layer] };
}

/** Moves a centre by a drag of (dx, dy) fractions. The centre stays on the canvas, so a picture can't be lost off the edge. */
export function movePoint(p: { x: number; y: number }, dx: number, dy: number): { x: number; y: number } {
  return { x: clamp(p.x + dx, 0, 1), y: clamp(p.y + dy, 0, 1) };
}

export type Edge = "left" | "right" | "top" | "bottom";

/** Sets the box's width and height on their own (fractions of the canvas width and height), so a picture can be made longer or wider without the other changing. */
export function withSize(wFrac: number, hFrac: number, d: Dims = D169): Pick<ImageLayer, "w" | "ar"> {
  const w = clamp(wFrac, MIN_IMAGE_W, MAX_IMAGE_W), h = clamp(hFrac, MIN_IMAGE_W, MAX_IMAGE_W);
  return { w, ar: (w * d.w) / (h * d.h) };
}

/** Drags one side of the box: only that side moves (the opposite side stays put), so dragging the right edge makes the picture wider and nothing else.
 *  `dx` and `dy` are the drag as fractions of the canvas. */
export function resizeEdge(l: Pick<ImageLayer, "x" | "y" | "w" | "ar">, edge: Edge, dx: number, dy: number, d: Dims = D169): Pick<ImageLayer, "x" | "y" | "w" | "ar"> {
  const b = imageBox(l, d);
  let { w, h, cx, cy } = b;
  if (edge === "right") { const n = clamp(w + dx, MIN_IMAGE_W, MAX_IMAGE_W); cx += (n - w) / 2; w = n; }
  else if (edge === "left") { const n = clamp(w - dx, MIN_IMAGE_W, MAX_IMAGE_W); cx += (w - n) / 2; w = n; }
  else if (edge === "bottom") { const n = clamp(h + dy, MIN_IMAGE_W, MAX_IMAGE_W); cy += (n - h) / 2; h = n; }
  else { const n = clamp(h - dy, MIN_IMAGE_W, MAX_IMAGE_W); cy += (h - n) / 2; h = n; }
  return { x: clamp(cx, 0, 1), y: clamp(cy, 0, 1), ...withSize(w, h, d) };
}

/** Resizes a picture from its corner handle: it grows about its centre, so dragging out by dx widens it by 2 dx. */
export function resizeWidth(w: number, dx: number): number {
  return clamp(w + dx * 2, MIN_IMAGE_W, MAX_IMAGE_W);
}

/** Drags the background photo. Only a zoomed-in photo has room to move: at zoom 1 it already fills the canvas. */
export function panBackground(bg: Background, dx: number, dy: number): Background {
  if (bg.kind !== "image" || bg.zoom <= 1) return bg;
  // The room to move is (zoom - 1) / 2 of the canvas on each axis, so the canvas shape cancels out.
  const room = (bg.zoom - 1) / 2;
  return { ...bg, x: clamp(bg.x + dx / room, -1, 1), y: clamp(bg.y + dy / room, -1, 1) };
}

export function updateImage(spec: ThumbnailSpec, i: number, patch: Partial<ImageLayer>): ThumbnailSpec {
  return { ...spec, images: (spec.images ?? []).map((l, k) => (k === i ? { ...l, ...patch } : l)) };
}
export const removeImage = (spec: ThumbnailSpec, i: number): ThumbnailSpec => ({ ...spec, images: (spec.images ?? []).filter((_, k) => k !== i) });

/** Picture order: later ones are drawn on top. */
export function moveImageOrder(spec: ThumbnailSpec, i: number, dir: 1 | -1): ThumbnailSpec {
  const a = [...(spec.images ?? [])], j = i + dir;
  if (j < 0 || j >= a.length) return spec;
  [a[i], a[j]] = [a[j], a[i]];
  return { ...spec, images: a };
}
