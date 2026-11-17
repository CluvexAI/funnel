// Pure edits on a LogoSpec, used by the editor (and tested without a browser). Every function returns a new spec and never changes the old
// one, which is what makes undo and redo simple.

import { mixHex } from "@/lib/theme/engine";
import { PAIRINGS, pairingByKey, textWidth } from "./fonts";
import { isDuo, toneFor } from "./icons";
import { fitPalette, textOn } from "./palettes";
import { MAX_LAYERS, type IconLayer, type LogoLayer, type LogoSpec, type Palette, type TextLayer } from "./types";

const uid = (p: string): string => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function updateLayer(spec: LogoSpec, id: string, patch: Partial<LogoLayer>): LogoSpec {
  return { ...spec, layers: spec.layers.map((l) => (l.id === id ? ({ ...l, ...patch } as LogoLayer) : l)) };
}

export function removeLayer(spec: LogoSpec, id: string): LogoSpec {
  const l = spec.layers.find((x) => x.id === id);
  // The name is what the logo is for: it can be edited but not deleted.
  if (!l || (l.kind === "text" && l.role === "name")) return spec;
  return { ...spec, layers: spec.layers.filter((x) => x.id !== id) };
}

export function duplicateLayer(spec: LogoSpec, id: string): LogoSpec {
  const i = spec.layers.findIndex((l) => l.id === id);
  if (i < 0 || spec.layers.length >= MAX_LAYERS) return spec;
  const l = spec.layers[i];
  if (l.kind === "text" && l.role === "name") return spec;
  const copy = { ...l, id: uid("cp"), x: l.x + 24, y: l.y + 24 } as LogoLayer;
  return { ...spec, layers: [...spec.layers.slice(0, i + 1), copy, ...spec.layers.slice(i + 1)] };
}

/** Moves a layer one step toward the front (+1) or the back (-1). */
export function moveLayer(spec: LogoSpec, id: string, dir: 1 | -1): LogoSpec {
  const i = spec.layers.findIndex((l) => l.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= spec.layers.length) return spec;
  const layers = [...spec.layers];
  [layers[i], layers[j]] = [layers[j], layers[i]];
  return { ...spec, layers };
}

export function addText(spec: LogoSpec, text = "Your text"): LogoSpec {
  if (spec.layers.length >= MAX_LAYERS) return spec;
  const name = spec.layers.find((l): l is TextLayer => l.kind === "text" && l.role === "name");
  const layer: TextLayer = { id: uid("tx"), kind: "text", role: "free", text, font: name?.font ?? "inter", weight: 400, size: 48, tracking: 0, fill: spec.palette.ink, x: spec.canvas.w / 2, y: spec.canvas.h - 80, anchor: "middle", textCase: "none" };
  return { ...spec, layers: [...spec.layers, layer] };
}

export function addIcon(spec: LogoSpec, iconKey: string): LogoSpec {
  if (spec.layers.length >= MAX_LAYERS) return spec;
  const layer: IconLayer = { id: uid("ic"), kind: "icon", iconKey, fill: spec.palette.primary, ...(isDuo(iconKey) ? { tone: toneFor(spec.palette.primary, spec.palette.primary, spec.palette.accent, spec.palette.secondary) } : {}), x: spec.canvas.w / 2 + 160, y: spec.canvas.h / 2 - 120, size: 120, strokeW: 1.75, rotate: 0, flip: false };
  return { ...spec, layers: [...spec.layers, layer] };
}

const mutedOf = (p: Palette): string => mixHex(p.ink, p.bg, 0.3);

/** Recolours every layer by its role: name → ink, slogan → muted ink, shapes and icons → primary, thin bars → accent, text on a shape → readable on it. */
export function applyPalette(spec: LogoSpec, paletteIn: Palette): LogoSpec {
  const p = fitPalette(paletteIn);
  const shapes = spec.layers.filter((l) => l.kind === "shape" && l.fill !== "none");
  const layers = spec.layers.map((l): LogoLayer => {
    if (l.kind === "text") {
      if (l.role === "name") return { ...l, fill: p.ink };
      if (l.role === "slogan") return { ...l, fill: mutedOf(p) };
      if (l.role === "initials") return { ...l, fill: textOn(p.primary) };
      return { ...l, fill: p.ink };
    }
    if (l.kind === "shape") {
      if (l.fill === "none") return { ...l, stroke: p.primary };
      return { ...l, fill: Math.min(l.w, l.h) <= 24 ? p.accent : p.primary };
    }
    const onShape = shapes.some((s) => s.kind === "shape" && Math.abs(s.x - l.x) < 20 && Math.abs(s.y - l.y) < 20 && s.w > l.size);
    const fill = onShape ? textOn(p.primary) : p.primary;
    return { ...l, fill, ...(isDuo(l.iconKey) ? { tone: toneFor(fill, p.primary, p.accent, p.secondary) } : {}) };
  });
  return { ...spec, layers, palette: p, bg: p.bg.toUpperCase() === "#FFFFFF" ? { kind: "none", a: "#FFFFFF", b: "#FFFFFF" } : { kind: "solid", a: p.bg, b: p.bg } };
}

export interface Box { x: number; y: number; w: number; h: number }
/** The area a layer covers on the artboard, for selection and dragging. Text is measured from the font's average width. */
export function boxOf(l: LogoLayer): Box {
  if (l.kind === "icon") return { x: l.x - l.size / 2, y: l.y - l.size / 2, w: l.size, h: l.size };
  if (l.kind === "shape") return { x: l.x - l.w / 2, y: l.y - l.h / 2, w: l.w, h: l.h };
  const w = textWidth(l.text, l.font, l.size, l.weight, l.tracking, l.textCase === "upper");
  const left = l.anchor === "start" ? l.x : l.anchor === "end" ? l.x - w : l.x - w / 2;
  return { x: left, y: l.y - l.size * 0.85, w, h: l.size * 1.1 };
}

/** Sets (or clears) the tagline: a text layer under the name, in the pairing's quiet font. Empty text removes it. */
export function withTagline(spec: LogoSpec, text: string): LogoSpec {
  const name = spec.layers.find((l): l is TextLayer => l.kind === "text" && l.role === "name");
  const slogan = spec.layers.find((l): l is TextLayer => l.kind === "text" && l.role === "slogan");
  const clean = text.replace(/[<>]/g, "").slice(0, 60);
  if (!clean.trim()) return slogan ? { ...spec, layers: spec.layers.filter((l) => l.id !== slogan.id) } : spec;
  if (slogan) return updateLayer(spec, slogan.id, { text: clean } as Partial<LogoLayer>);
  if (!name || spec.layers.length >= MAX_LAYERS) return spec;
  const pr = pairingByKey(spec.pairing) ?? PAIRINGS[0];
  const upper = pr.style === "minimal" || pr.style === "bold";
  const size = Math.max(20, Math.min(44, Math.round(name.size * 0.34)));
  const layer: TextLayer = { id: uid("sl"), kind: "text", role: "slogan", text: clean, font: pr.slogan, weight: pr.sloganWeight, size, tracking: Math.round(size * (upper ? 0.16 : 0.04)), fill: mutedOf(spec.palette), x: name.x, y: name.y + size * 1.6, anchor: name.anchor, textCase: upper ? "upper" : "none" };
  return { ...spec, layers: [...spec.layers, layer] };
}
