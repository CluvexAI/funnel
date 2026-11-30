// App icon generation (Store Studio ▸ Mobile App) — the store's logo mark.
//
// Everything is rendered here so the launcher icon, the Studio preview, the
// Play Store kit and the web-app manifest all show the exact same mark:
//   · a polished rounded gradient (theme colour → violet) or solid/outline look
//   · a bold geometric monogram of the store's initials — or the uploaded logo
//   · soft inner shadow, safe-zone padding (foreground inside 66 % for adaptive
//     icons), and anti-aliased edges via supersampling
//
// There is deliberately no lock, padlock or placeholder glyph anywhere in the
// icon pipeline: when the owner gives us nothing, we generate the monogram.

import path from "node:path";
import { existsSync, readFileSync } from "node:fs";
import {
  Canvas,
  blitScaled,
  decodePng,
  downsample,
  encodePng,
  hexToRgba,
  type DecodedPng,
  type Rgba,
} from "./png";
import type { AppIconConfig } from "./types";

export type { AppIconConfig };

export type IconLayer = "composite" | "background" | "foreground" | "monochrome";
export type IconMask = "none" | "circle" | "squircle" | "square";

// ─── Colour helpers ─────────────────────────────────────────────────────────

function mix(a: Rgba, b: Rgba, t: number): Rgba {
  return {
    r: Math.round(a.r + (b.r - a.r) * t),
    g: Math.round(a.g + (b.g - a.g) * t),
    b: Math.round(a.b + (b.b - a.b) * t),
    a: 255,
  };
}

/** Gradient end colour: the brand colour blended towards violet (pink→violet). */
export function deriveSecondary(primary: string): string {
  const end = mix(hexToRgba(primary), hexToRgba("#8B5CF6"), 0.62);
  return `#${[end.r, end.g, end.b].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

/** Store initials: "Kaltivater Groups" → "KG", sanitised to the font's glyphs. */
export function deriveMonogram(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  const letters = words.length >= 2 ? `${words[0][0]}${words[1][0]}` : (words[0] ?? "").slice(0, 2);
  return (letters.toUpperCase().replace(/[^A-Z0-9]/g, "") || "GO").slice(0, 2);
}

export function defaultIconConfig(primary: string, businessName: string): AppIconConfig {
  return {
    style: "gradient",
    background: (primary || "#EC4899").toUpperCase(),
    secondary: deriveSecondary(primary || "#EC4899"),
    foreground: "#FFFFFF",
    monogram: deriveMonogram(businessName),
    logoUrl: null,
    seed: 1,
  };
}

// ─── Geometric stroke font (A–Z, 0–9) ───────────────────────────────────────
// Each glyph is a set of strokes on a 100×100 box (y-down). Lines are plain
// segments; curves are sampled arcs. Round caps/joins come from the rasteriser.

type Stroke =
  | { k: "line"; a: [number, number]; b: [number, number] }
  | { k: "poly"; pts: Array<[number, number]>; closed?: boolean }
  | { k: "arc"; c: [number, number]; r: number; from: number; to: number };

const L = (a: [number, number], b: [number, number]): Stroke => ({ k: "line", a, b });
const P = (pts: Array<[number, number]>, closed = false): Stroke => ({ k: "poly", pts, closed });
const A = (c: [number, number], r: number, from: number, to: number): Stroke => ({ k: "arc", c, r, from, to });

const R90 = Math.PI / 2;

const GLYPHS: Record<string, Stroke[]> = {
  A: [P([[14, 90], [50, 10], [86, 90]]), L([28, 62], [72, 62])],
  B: [
    L([24, 10], [24, 90]),
    P([[24, 10], [56, 10]]),
    A([56, 30], 20, -R90, R90),
    P([[56, 50], [24, 50]]),
    P([[24, 50], [58, 50]]),
    A([58, 70], 20, -R90, R90),
    P([[58, 90], [24, 90]]),
  ],
  C: [A([50, 50], 36, (40 * Math.PI) / 180, (320 * Math.PI) / 180)],
  D: [L([24, 10], [24, 90]), P([[24, 10], [52, 10]]), A([52, 50], 40, -R90, R90), P([[52, 90], [24, 90]])],
  E: [L([24, 10], [24, 90]), L([24, 10], [78, 10]), L([24, 50], [68, 50]), L([24, 90], [78, 90])],
  F: [L([24, 10], [24, 90]), L([24, 10], [78, 10]), L([24, 50], [68, 50])],
  G: [
    A([50, 50], 36, (40 * Math.PI) / 180, (315 * Math.PI) / 180),
    L([86, 42], [86, 60]),
    L([86, 60], [56, 60]),
  ],
  H: [L([24, 10], [24, 90]), L([76, 10], [76, 90]), L([24, 50], [76, 50])],
  I: [L([50, 10], [50, 90])],
  J: [L([72, 10], [72, 62]), A([46, 62], 26, 0, Math.PI)],
  K: [L([24, 10], [24, 90]), L([76, 10], [28, 52]), L([42, 42], [78, 90])],
  L: [L([24, 10], [24, 90]), L([24, 90], [76, 90])],
  M: [P([[18, 90], [18, 10], [50, 54], [82, 10], [82, 90]])],
  N: [P([[22, 90], [22, 10], [78, 90], [78, 10]])],
  O: [A([50, 50], 36, 0, 2 * Math.PI)],
  P: [L([24, 90], [24, 10]), P([[24, 10], [56, 10]]), A([56, 31], 21, -R90, R90), P([[56, 52], [24, 52]])],
  Q: [A([50, 50], 36, 0, 2 * Math.PI), L([62, 66], [86, 92])],
  R: [
    L([24, 90], [24, 10]),
    P([[24, 10], [56, 10]]),
    A([56, 31], 21, -R90, R90),
    P([[56, 52], [24, 52]]),
    L([46, 52], [80, 90]),
  ],
  S: [
    P([
      [78, 26], [68, 12], [44, 10], [26, 22], [26, 38], [40, 48], [62, 52],
      [76, 62], [76, 78], [58, 90], [34, 90], [22, 78],
    ]),
  ],
  T: [L([50, 10], [50, 90]), L([16, 10], [84, 10])],
  U: [L([24, 10], [24, 62]), A([50, 62], 26, Math.PI, 0), L([76, 10], [76, 62])],
  V: [P([[16, 10], [50, 90], [84, 10]])],
  W: [P([[12, 10], [32, 90], [50, 38], [68, 90], [88, 10]])],
  X: [L([20, 10], [80, 90]), L([80, 10], [20, 90])],
  Y: [P([[20, 10], [50, 52], [80, 10]]), L([50, 52], [50, 90])],
  Z: [P([[20, 10], [82, 10], [20, 90], [82, 90]])],
  "0": [A([50, 50], 36, 0, 2 * Math.PI), L([32, 72], [68, 28])],
  "1": [P([[32, 30], [52, 10], [52, 90]])],
  "2": [P([[24, 30], [42, 10], [64, 10], [80, 28], [74, 48], [24, 90]]), L([24, 90], [82, 90])],
  "3": [P([[26, 18], [48, 10], [74, 20], [64, 44], [44, 46]]), P([[64, 46], [80, 58], [74, 80], [50, 90], [26, 82]])],
  "4": [L([64, 90], [64, 10]), P([[64, 10], [16, 64], [86, 64]])],
  "5": [P([[78, 10], [30, 10], [26, 44], [54, 40], [76, 52], [76, 72], [56, 90], [28, 82]])],
  "6": [P([[74, 18], [52, 10], [32, 26], [26, 54], [28, 74], [46, 90], [68, 84], [76, 66], [66, 52], [42, 52], [28, 62]])],
  "7": [L([20, 10], [82, 10]), L([82, 10], [40, 90])],
  "8": [A([50, 30], 18, 0, 2 * Math.PI), A([50, 68], 21, 0, 2 * Math.PI)],
  "9": [P([[26, 82], [48, 90], [70, 74], [74, 46], [72, 26], [54, 10], [32, 16], [24, 34], [34, 48], [58, 48], [72, 38]])],
};

const GLYPH_W = 100;
const GLYPH_H = 100;

/** Draw one glyph centred at (cx, cy) with cap height `em` px. */
function drawGlyph(c: Canvas, ch: string, cx: number, cy: number, em: number, width: number, color: Rgba): void {
  const glyph = GLYPHS[ch];
  if (!glyph) return;
  const s = em / GLYPH_H;
  const ox = cx - (GLYPH_W * s) / 2;
  const oy = cy - (GLYPH_H * s) / 2;
  const tx = (x: number) => ox + x * s;
  const ty = (y: number) => oy + y * s;

  for (const stroke of glyph) {
    if (stroke.k === "line") {
      c.strokeSegment(tx(stroke.a[0]), ty(stroke.a[1]), tx(stroke.b[0]), ty(stroke.b[1]), width, color);
    } else if (stroke.k === "poly") {
      c.strokePolyline(stroke.pts.map(([x, y]) => [tx(x), ty(y)] as [number, number]), width, color, stroke.closed);
    } else {
      c.strokeArc(tx(stroke.c[0]), ty(stroke.c[1]), stroke.r * s, width, stroke.from, stroke.to, color);
    }
  }
}

/** Draw a 1–2 character monogram, centred, inside a safe square of `box` px. */
function drawMonogram(
  c: Canvas,
  text: string,
  cx: number,
  cy: number,
  box: number,
  color: Rgba,
  hollowOn?: Rgba,
): void {
  const chars = [...text].slice(0, 2);
  if (chars.length === 0) return;
  const em = box * (chars.length === 1 ? 0.92 : 0.68);
  const advance = em * 0.82;
  const totalW = chars.length === 1 ? em * 0.62 : em * 0.62 + advance;
  const width = em * 0.14;

  chars.forEach((ch, i) => {
    const x = cx - totalW / 2 + em * 0.31 + i * advance;
    drawGlyph(c, ch, x, cy, em, width, color);
    if (hollowOn) {
      // Outline look: a thinner background-coloured stroke inside the letter.
      drawGlyph(c, ch, x, cy, em, width * 0.42, hollowOn);
    }
  });
}

// ─── Rendering ──────────────────────────────────────────────────────────────

export interface RenderIconOptions {
  size: number;
  layer?: IconLayer;
  mask?: IconMask;
  /** Decoded uploaded logo, when the owner set one. */
  logo?: DecodedPng | null;
}

function backgroundCanvas(config: AppIconConfig, size: number): Canvas {
  const c = new Canvas(size, size, null);
  const a = hexToRgba(config.background);
  const b = hexToRgba(config.secondary);

  if (config.style === "outline") {
    const base = hexToRgba("#FFFFFF");
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) c.blend(x, y, base);
    return c;
  }
  if (config.style === "solid" || config.background === config.secondary) {
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) c.blend(x, y, a);
    return c;
  }

  // Diagonal gradient; the seed nudges the axis for "Regenerate" variations.
  const tilt = 0.22 * Math.sin(config.seed * 1.7);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const t = Math.min(1, Math.max(0, (x / size + y / size) / 2 + tilt * ((x - y) / size)));
      c.blend(x, y, mix(a, b, t));
    }
  }
  return c;
}

function drawMark(c: Canvas, config: AppIconConfig, box: number, cx: number, cy: number, opts: RenderIconOptions): void {
  if (opts.logo) {
    // Uploaded logo: contain-fit inside the safe box.
    const scale = Math.min(box / opts.logo.width, box / opts.logo.height);
    const w = Math.round(opts.logo.width * scale);
    const h = Math.round(opts.logo.height * scale);
    blitScaled(c, opts.logo, Math.round(cx - w / 2), Math.round(cy - h / 2), w, h);
    return;
  }
  if (config.style === "outline") {
    // Hollow letters: brand-coloured strokes with a thin white core.
    drawMonogram(c, config.monogram, cx, cy, box, hexToRgba(config.background), hexToRgba("#FFFFFF"));
    return;
  }
  drawMonogram(c, config.monogram, cx, cy, box, hexToRgba(config.foreground));
}

/**
 * The one renderer every surface uses. Layers:
 *   composite   — background + mark (legacy mipmaps, Play icon, previews)
 *   background  — adaptive-icon background layer (full bleed)
 *   foreground  — adaptive-icon foreground layer (mark in the 66 % safe zone)
 *   monochrome  — themed-icon layer (white mark on transparent)
 */
export function renderAppIconPng(config: AppIconConfig, opts: RenderIconOptions): Buffer {
  const { size } = opts;
  const layer = opts.layer ?? "composite";
  const mask = opts.mask ?? "none";
  const factor = size <= 128 ? 3 : 2; // supersample for clean strokes
  const S = size * factor;

  let c: Canvas;
  if (layer === "background") {
    c = backgroundCanvas(config, S);
  } else {
    c = new Canvas(S, S, null);
    if (layer === "composite") {
      c = backgroundCanvas(config, S);
      // Soft inner shadow so the tile doesn't look flat.
      c.innerShadow(S * 0.22, 0.16, S * 0.3);
      drawMark(c, config, S * 0.52, S / 2, S / 2, opts);
    } else if (layer === "foreground") {
      // Adaptive safe zone: the mark lives in the middle 66 % of 108 dp.
      drawMark(c, config, S * 0.52, S / 2, S / 2, opts);
    } else {
      // monochrome — white mark only (themed icons).
      drawMark(c, { ...config, foreground: "#FFFFFF", style: "solid" }, S * 0.52, S / 2, S / 2, {
        ...opts,
        logo: null,
      });
    }
  }

  // Masks for previews and legacy launcher icons.
  if (mask === "circle") {
    clip(c, (x, y) => {
      const dx = x + 0.5 - S / 2;
      const dy = y + 0.5 - S / 2;
      return dx * dx + dy * dy <= (S / 2) ** 2;
    });
  } else if (mask === "squircle" || mask === "square") {
    const r = S * (mask === "squircle" ? 0.22 : 0.1);
    clip(c, (x, y) => {
      const cx = Math.max(r, Math.min(x + 0.5, S - r));
      const cy = Math.max(r, Math.min(y + 0.5, S - r));
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      return dx * dx + dy * dy <= r * r;
    });
  }

  const small = factor > 1 ? downsample(c.data, S, S, factor) : c.data;
  return encodePng(size, size, small);
}

function clip(c: Canvas, inside: (x: number, y: number) => boolean): void {
  for (let y = 0; y < c.height; y += 1) {
    for (let x = 0; x < c.width; x += 1) {
      if (!inside(x, y)) c.data[(y * c.width + x) * 4 + 3] = 0;
    }
  }
}

/** Play Store feature graphic (1024×500) — the mark on the brand gradient. */
export function renderFeatureGraphicPng(config: AppIconConfig, opts: { logo?: DecodedPng | null } = {}): Buffer {
  const w = 1024;
  const h = 500;
  const factor = 2;
  const c = backgroundCanvas(config, w * factor);
  // Soft vertical wash so the mark reads at small listing sizes.
  c.innerShadow(0, 0.18, h * factor * 0.35);
  drawMark(c, config, h * factor * 0.62, (w * factor) / 2, (h * factor) / 2, {
    size: w,
    logo: opts.logo ?? null,
  });
  return encodePng(w, h, downsample(c.data, w * factor, h * factor, factor));
}

// ─── Uploaded logos ─────────────────────────────────────────────────────────

/**
 * Load an uploaded logo PNG from the media store (/api/uploads/{name}). Only
 * PNGs are accepted server-side — the Studio upload flow normalises any image
 * to PNG in the browser first.
 */
export function loadLogoPng(logoUrl: string | null | undefined): DecodedPng | null {
  if (!logoUrl) return null;
  const match = /^\/api\/uploads\/([A-Za-z0-9._-]+)$/.exec(logoUrl.trim());
  if (!match) return null;
  const file = path.join(process.cwd(), "uploads", match[1]);
  if (!existsSync(file)) return null;
  try {
    return decodePng(readFileSync(file));
  } catch {
    return null;
  }
}
