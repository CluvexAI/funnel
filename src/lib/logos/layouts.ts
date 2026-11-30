// Layouts: each turns the logo's content (name, slogan, icon) plus a palette and a font pairing into positioned layers. Text is sized to fit
// before it is placed, using the font's average width, so nothing overflows the artboard. The editor's "Layout" buttons call the same code.

import { mixHex } from "@/lib/theme/engine";
import { textWidth, pairingByKey, PAIRINGS, type Pairing } from "./fonts";
import { isDuo, toneFor } from "./icons";
import { textOn } from "./palettes";
import type { IconLayer, LayoutKey, LogoBg, LogoLayer, Palette, ShapeKind, ShapeLayer, TextLayer } from "./types";

export interface LogoContent { name: string; slogan: string; iconKey: string | null }
export interface BuiltLayout { canvas: { w: 1000; h: number }; bg: LogoBg; layers: LogoLayer[] }

let counter = 0;
const lid = (p: string): string => `${p}${(counter = (counter + 1) % 100000).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** The largest size (from `max` down to `min`) at which the text is no wider than `maxW`. */
function fit(text: string, font: string, weight: number, maxW: number, max: number, min: number, upper: boolean, trackRatio: number): number {
  let size = max;
  while (size > min && textWidth(text, font, size, weight, size * trackRatio, upper) > maxW) size *= 0.95;
  return Math.max(min, Math.round(size));
}

export const initialsOf = (name: string): string => {
  const words = name.trim().split(/[^A-Za-z0-9]+/).filter(Boolean);
  const letters = words.length >= 2 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
};

const mutedOf = (p: Palette): string => mixHex(p.ink, p.bg, 0.3);

function bgOf(p: Palette): LogoBg {
  return p.bg.toUpperCase() === "#FFFFFF" ? { kind: "none", a: "#FFFFFF", b: "#FFFFFF" } : { kind: "solid", a: p.bg, b: p.bg };
}

function nameLayer(c: LogoContent, p: Palette, pr: Pairing, size: number, x: number, y: number, anchor: TextLayer["anchor"]): TextLayer {
  return { id: lid("nm"), kind: "text", role: "name", text: c.name, font: pr.name, weight: pr.nameWeight, size, tracking: pr.upper ? Math.round(size * 0.05) : 0, fill: p.ink, x, y, anchor, textCase: pr.upper ? "upper" : "none" };
}
function sloganLayer(c: LogoContent, p: Palette, pr: Pairing, size: number, x: number, y: number, anchor: TextLayer["anchor"]): TextLayer {
  const upper = pr.style === "minimal" || pr.style === "bold";
  return { id: lid("sl"), kind: "text", role: "slogan", text: c.slogan, font: pr.slogan, weight: pr.sloganWeight, size, tracking: upper ? Math.round(size * 0.16) : Math.round(size * 0.04), fill: mutedOf(p), x, y, anchor, textCase: upper ? "upper" : "none" };
}
const iconLayer = (key: string, fill: string, x: number, y: number, size: number, strokeW = 1.75): IconLayer => ({ id: lid("ic"), kind: "icon", iconKey: key, fill, x, y, size, strokeW, rotate: 0, flip: false });
/** Line weight of the icon by style: thin for minimal and elegant, heavy for bold, soft in between for organic. */
const STROKE: Record<string, number> = { minimal: 1.25, bold: 2.5, elegant: 1.25, organic: 2 };
function shapeLayer(shape: ShapeKind, fill: string, x: number, y: number, w: number, h: number): ShapeLayer {
  return { id: lid("sh"), kind: "shape", shape, fill, stroke: "none", strokeW: 0, x, y, w, h, radius: Math.round(Math.min(w, h) * 0.22) };
}

/** Slogan size: about a third of the name, never wider than the name, never tiny. */
function sloganSize(c: LogoContent, pr: Pairing, nameW: number, nameSize: number, maxW: number): number {
  if (!c.slogan) return 0;
  let s = Math.max(20, Math.min(44, Math.round(nameSize * 0.34)));
  const upper = pr.style === "minimal" || pr.style === "bold";
  const limit = Math.min(maxW, Math.max(nameW * 1.15, 320));
  while (s > 18 && textWidth(c.slogan, pr.slogan, s, pr.sloganWeight, s * (upper ? 0.16 : 0.04), upper) > limit) s -= 1;
  return s;
}

/** Builds a layout, then gives every two-tone icon its second colour from the palette. */
export function buildLayout(layout: LayoutKey, c: LogoContent, p: Palette, pairingKey: string, shape: ShapeKind = "circle"): BuiltLayout {
  const b = buildLayoutRaw(layout, c, p, pairingKey, shape);
  return { ...b, layers: b.layers.map((l) => (l.kind === "icon" && isDuo(l.iconKey) ? { ...l, tone: toneFor(l.fill, p.primary, p.accent, p.secondary) } : l)) };
}
function buildLayoutRaw(layout: LayoutKey, c: LogoContent, p: Palette, pairingKey: string, shape: ShapeKind = "circle"): BuiltLayout {
  const pr = pairingByKey(pairingKey) ?? PAIRINGS[0];
  const bg = bgOf(p);
  const layers: LogoLayer[] = [];
  const hasIcon = !!c.iconKey;
  const tr = pr.upper ? 0.05 : 0;
  const sw = STROKE[pr.style] ?? 1.75;

  if (layout === "horizontal" && hasIcon) {
    const icon = 200, gap = 44;
    let nameSize = fit(c.name, pr.name, pr.nameWeight, 560, 120, 44, pr.upper, tr);
    let nameW = textWidth(c.name, pr.name, nameSize, pr.nameWeight, nameSize * tr, pr.upper);
    let sSize = sloganSize(c, pr, nameW, nameSize, 600);
    let sW = sSize ? textWidth(c.slogan, pr.slogan, sSize, pr.sloganWeight, sSize * 0.1, true) : 0;
    const group = () => icon + gap + Math.max(nameW, sW);
    while (group() > 900 && nameSize > 40) { nameSize -= 4; nameW = textWidth(c.name, pr.name, nameSize, pr.nameWeight, nameSize * tr, pr.upper); sSize = sloganSize(c, pr, nameW, nameSize, 600); sW = sSize ? textWidth(c.slogan, pr.slogan, sSize, pr.sloganWeight, sSize * 0.1, true) : 0; }
    const left = (1000 - group()) / 2;
    const base = 300 + (sSize ? nameSize * 0.12 : nameSize * 0.34);
    layers.push(iconLayer(c.iconKey!, p.primary, left + icon / 2, 300, icon, sw));
    layers.push(nameLayer(c, p, pr, nameSize, left + icon + gap, base, "start"));
    if (sSize) layers.push(sloganLayer(c, p, pr, sSize, left + icon + gap, base + sSize * 1.6, "start"));
    return { canvas: { w: 1000, h: 600 }, bg, layers };
  }

  const dot = (x: number, y: number, r: number, fill: string): ShapeLayer => shapeLayer("circle", fill, x, y, r * 2, r * 2);
  const initialsLayer = (x: number, y: number, size: number, fill: string): TextLayer => ({ id: lid("in"), kind: "text", role: "initials", text: initialsOf(c.name), font: pr.name, weight: Math.max(pr.nameWeight, 700), size, tracking: Math.round(size * 0.04), fill, x, y, anchor: "middle", textCase: "none" });

  // Round emblem: a double ring, the name bent over the top, the tagline under the bottom, the icon (or initials) in the middle.
  if (layout === "emblem") {
    const cx = 500, cy = 500, rOut = 440, rIn = 330;
    const ring = (r: number, w: number): ShapeLayer => ({ ...shapeLayer("ring", p.primary, cx, cy, r * 2, r * 2), stroke: p.primary, strokeW: w });
    layers.push(ring(rOut, 10), ring(rOut - 22, 3), shapeLayer("circle", p.primary, cx, cy, rIn * 2 - 20, rIn * 2 - 20));
    const nm = c.name.toUpperCase();
    const topR = rIn + 26;
    let nSize = 84;
    while (nSize > 34 && textWidth(nm, pr.name, nSize, Math.max(pr.nameWeight, 700), nSize * 0.12, true) > Math.PI * topR * 0.8) nSize -= 3;
    layers.push({ id: lid("nm"), kind: "text", role: "name", text: c.name, font: pr.name, weight: Math.max(pr.nameWeight, 700), size: nSize, tracking: Math.round(nSize * 0.12), fill: p.ink, x: cx, y: cy, anchor: "middle", textCase: "upper", arc: { r: topR, side: "top" } });
    if (c.slogan) {
      const bR = rOut - 30, sl = c.slogan.toUpperCase();
      let sSize = 40;
      while (sSize > 20 && textWidth(sl, pr.slogan, sSize, 700, sSize * 0.2, true) > Math.PI * bR * 0.7) sSize -= 2;
      layers.push({ id: lid("sl"), kind: "text", role: "slogan", text: c.slogan, font: pr.slogan, weight: 700, size: sSize, tracking: Math.round(sSize * 0.2), fill: mutedOf(p), x: cx, y: cy, anchor: "middle", textCase: "upper", arc: { r: bR, side: "bottom" } });
    }
    layers.push(dot(cx - (rIn + 42), cy, 7, p.accent), dot(cx + (rIn + 42), cy, 7, p.accent));
    if (hasIcon) layers.push(iconLayer(c.iconKey!, textOn(p.primary), cx, cy, 290, sw));
    else layers.push(initialsLayer(cx, cy + 62, 190, textOn(p.primary)));
    return { canvas: { w: 1000, h: 1000 }, bg, layers };
  }

  // Monogram frame: initials inside a thin square frame, the name spaced out underneath, a small rule and the tagline.
  if (layout === "frame") {
    const box = 330;
    const nameSize = fit(c.name, pr.name, pr.nameWeight, 780, 96, 36, true, 0.14);
    const nameW = textWidth(c.name, pr.name, nameSize, pr.nameWeight, nameSize * 0.14, true);
    const sSize = sloganSize(c, pr, nameW, nameSize, 780);
    const block = box + 70 + nameSize + (sSize ? 46 + sSize * 1.2 : 0);
    const top = Math.max(60, (1000 - block) / 2), cy = top + box / 2;
    const frame = (w: number, sz: number): ShapeLayer => ({ ...shapeLayer("rounded", "none", 500, cy, w, w), stroke: p.primary, strokeW: sz, radius: 6 });
    layers.push(frame(box, 8), frame(box - 34, 2));
    if (hasIcon) layers.push(iconLayer(c.iconKey!, p.primary, 500, cy, 150, sw));
    else layers.push(initialsLayer(500, cy + 62, 190, p.primary));
    const base = top + box + 70 + nameSize * 0.78;
    layers.push({ ...nameLayer(c, p, pr, nameSize, 500, base, "middle"), tracking: Math.round(nameSize * 0.14), textCase: "upper" });
    if (sSize) {
      layers.push(shapeLayer("rounded", p.accent, 500, base + 36, 90, 4));
      layers.push(sloganLayer(c, p, pr, sSize, 500, base + 36 + sSize * 1.6, "middle"));
    }
    return { canvas: { w: 1000, h: 1000 }, bg, layers };
  }

  // Stamp: the name in a bold bordered box, a line of small print under it, two dots either side, an icon on top when there is one.
  if (layout === "stamp") {
    const nameSize = fit(c.name, pr.name, Math.max(pr.nameWeight, 700), 700, 120, 44, true, 0.08);
    const nameW = textWidth(c.name, pr.name, nameSize, Math.max(pr.nameWeight, 700), nameSize * 0.08, true);
    const sSize = sloganSize(c, pr, nameW, nameSize, 760);
    const boxW = Math.min(900, nameW + 130), boxH = nameSize * 1.9;
    const iconSize = hasIcon ? 150 : 0;
    const block = iconSize + (hasIcon ? 30 : 0) + boxH + (sSize ? 36 + sSize * 1.4 : 0);
    const top = Math.max(50, (800 - block) / 2);
    const boxY = top + iconSize + (hasIcon ? 30 : 0) + boxH / 2;
    if (hasIcon) layers.push(iconLayer(c.iconKey!, p.primary, 500, top + iconSize / 2, iconSize, sw));
    layers.push({ ...shapeLayer("rounded", "none", 500, boxY, boxW, boxH), stroke: p.primary, strokeW: 10, radius: 18 });
    layers.push({ ...nameLayer(c, p, pr, nameSize, 500, boxY + nameSize * 0.36, "middle"), weight: Math.max(pr.nameWeight, 700), tracking: Math.round(nameSize * 0.08), textCase: "upper" });
    if (sSize) {
      const sy = boxY + boxH / 2 + 36 + sSize;
      layers.push(sloganLayer(c, p, pr, sSize, 500, sy, "middle"));
      layers.push(dot(500 - Math.min(450, textWidth(c.slogan, pr.slogan, sSize, pr.sloganWeight, sSize * 0.1, true) / 2 + 36), sy - sSize * 0.35, 6, p.accent), dot(500 + Math.min(450, textWidth(c.slogan, pr.slogan, sSize, pr.sloganWeight, sSize * 0.1, true) / 2 + 36), sy - sSize * 0.35, 6, p.accent));
    }
    return { canvas: { w: 1000, h: 800 }, bg, layers };
  }

  if (layout === "wordmark" || (!hasIcon && layout !== "monogram")) {
    const nameSize = fit(c.name, pr.name, pr.nameWeight, 860, 190, 56, pr.upper, tr);
    const nameW = textWidth(c.name, pr.name, nameSize, pr.nameWeight, nameSize * tr, pr.upper);
    const sSize = sloganSize(c, pr, nameW, nameSize, 860);
    const base = 290 + nameSize * 0.2;
    layers.push(nameLayer(c, p, pr, nameSize, 500, base, "middle"));
    layers.push(shapeLayer("rounded", p.accent, 500, base + nameSize * 0.22, Math.min(Math.max(nameW * 0.3, 120), 280), 12));
    if (sSize) layers.push(sloganLayer(c, p, pr, sSize, 500, base + nameSize * 0.22 + sSize * 1.9, "middle"));
    return { canvas: { w: 1000, h: 600 }, bg, layers };
  }

  // stacked, badge, monogram: a mark above the name, centred as one block
  const mark = layout === "stacked" ? 320 : 300;
  const nameSize = fit(c.name, pr.name, pr.nameWeight, 800, 140, 48, pr.upper, tr);
  const nameW = textWidth(c.name, pr.name, nameSize, pr.nameWeight, nameSize * tr, pr.upper);
  const sSize = sloganSize(c, pr, nameW, nameSize, 800);
  const block = mark + 56 + nameSize * 0.75 + (sSize ? sSize * 1.9 : 0);
  const top = Math.max(60, (1000 - block) / 2);
  const markY = top + mark / 2;
  const nameBase = top + mark + 56 + nameSize * 0.75;
  if (layout === "stacked" && hasIcon) layers.push(iconLayer(c.iconKey!, p.primary, 500, markY, mark, sw));
  else if (layout === "monogram") {
    const sh = shapeLayer(shape, p.primary, 500, markY, mark, mark);
    layers.push(sh);
    const letters = initialsOf(c.name);
    const size = letters.length > 1 ? 150 : 190;
    layers.push({ id: lid("in"), kind: "text", role: "initials", text: letters, font: pr.name, weight: Math.max(pr.nameWeight, 700), size, tracking: Math.round(size * 0.04), fill: textOn(p.primary), x: 500, y: markY + size * 0.34, anchor: "middle", textCase: "upper" });
  } else {
    layers.push(shapeLayer(shape, p.primary, 500, markY, mark, mark));
    if (hasIcon) layers.push(iconLayer(c.iconKey!, textOn(p.primary), 500, markY, Math.round(mark * 0.52), sw));
  }
  layers.push(nameLayer(c, p, pr, nameSize, 500, nameBase, "middle"));
  if (sSize) layers.push(sloganLayer(c, p, pr, sSize, 500, nameBase + sSize * 1.8, "middle"));
  return { canvas: { w: 1000, h: 1000 }, bg, layers };
}
