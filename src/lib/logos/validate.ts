// Every spec that comes from a browser is rebuilt from known parts before it is stored. Only known layer kinds, icons that exist in the
// library, fonts on the allow-list and #rrggbb colours get through; numbers are clamped; text is cleaned. The server never keeps raw SVG.

import { safeHex } from "@/lib/theme/engine";
import { fontByKey } from "./fonts";
import { hasIcon } from "./icons";
import { PAIRINGS } from "./fonts";
import { cleanLogoText } from "./slogans";
import { LAYOUT_KEYS, MAX_LAYERS, MAX_NAME, MAX_SHORTLIST, MAX_SLOGAN, SHAPE_KINDS, type LogoBrief, type LogoLayer, type LogoSpec, type Palette, type ShapeKind } from "./types";

type R<T> = { ok: true; value: T } | { ok: false; error: string };
const bad = (error: string): { ok: false; error: string } => ({ ok: false, error });
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const clamp = (v: unknown, lo: number, hi: number, fb: number): number => { const n = typeof v === "number" && Number.isFinite(v) ? v : fb; return Math.min(hi, Math.max(lo, n)); };
const id = (v: unknown, fb: string): string => (typeof v === "string" && /^[A-Za-z0-9_-]{1,24}$/.test(v) ? v : fb);
const color = (v: unknown, fb: string): string => safeHex(v) || fb;
const paintOrNone = (v: unknown, fb: string): string => (v === "none" ? "none" : color(v, fb));

function palette(raw: unknown): Palette {
  const p = obj(raw) ?? {};
  return {
    id: id(p.id, "custom"), name: cleanLogoText(p.name, 30) || "Palette", primary: color(p.primary, "#2563EB"), secondary: color(p.secondary, "#1E3A8A"),
    accent: color(p.accent, "#22C1DC"), ink: color(p.ink, "#0B1020"), bg: color(p.bg, "#FFFFFF"),
  };
}

function layer(raw: unknown, i: number): R<LogoLayer> {
  const l = obj(raw);
  if (!l) return bad("A layer isn't valid.");
  const lid = id(l.id, `l${i}`);
  if (l.kind === "icon") {
    if (typeof l.iconKey !== "string" || !hasIcon(l.iconKey)) return bad("That icon isn't in the library.");
    return { ok: true, value: { id: lid, kind: "icon", iconKey: l.iconKey, fill: color(l.fill, "#111111"), ...(typeof l.tone === "string" ? { tone: color(l.tone, color(l.fill, "#111111")) } : {}), x: clamp(l.x, -200, 1200, 500), y: clamp(l.y, -200, 1200, 300), size: clamp(l.size, 16, 1000, 200), strokeW: clamp(l.strokeW, 0.5, 4, 1.75), rotate: clamp(l.rotate, -360, 360, 0), flip: l.flip === true } };
  }
  if (l.kind === "shape") {
    const shape: ShapeKind = SHAPE_KINDS.includes(l.shape as ShapeKind) ? (l.shape as ShapeKind) : "circle";
    return { ok: true, value: { id: lid, kind: "shape", shape, fill: paintOrNone(l.fill, "#2563EB"), stroke: paintOrNone(l.stroke, "none"), strokeW: clamp(l.strokeW, 0, 60, 0), x: clamp(l.x, -200, 1200, 500), y: clamp(l.y, -200, 1200, 300), w: clamp(l.w, 4, 1200, 300), h: clamp(l.h, 4, 1200, 300), radius: clamp(l.radius, 0, 600, 40) } };
  }
  if (l.kind === "text") {
    const role = l.role === "name" || l.role === "slogan" || l.role === "initials" ? l.role : "free";
    const font = (typeof l.font === "string" ? fontByKey(l.font)?.key : undefined) ?? "inter";
    const text = cleanLogoText(l.text, role === "slogan" ? MAX_SLOGAN : MAX_NAME);
    if (!text) return bad("Text can't be empty.");
    return { ok: true, value: { id: lid, kind: "text", role, text, font, weight: Math.round(clamp(l.weight, 300, 900, 700) / 100) * 100, size: clamp(l.size, 10, 400, 80), tracking: clamp(l.tracking, -10, 60, 0), fill: color(l.fill, "#111111"), x: clamp(l.x, -200, 1200, 500), y: clamp(l.y, -200, 1200, 400), anchor: l.anchor === "start" || l.anchor === "end" ? l.anchor : "middle", textCase: l.textCase === "upper" ? "upper" : "none", ...(obj(l.arc) ? { arc: { r: clamp(obj(l.arc)!.r, 40, 600, 300), side: obj(l.arc)!.side === "bottom" ? "bottom" as const : "top" as const } } : {}) } };
  }
  return bad("That layer type isn't allowed.");
}

export function validateSpec(raw: unknown): R<LogoSpec> {
  const s = obj(raw);
  if (!s || s.v !== 1) return bad("That isn't a logo.");
  if (!Array.isArray(s.layers) || s.layers.length === 0) return bad("A logo needs at least one layer.");
  if (s.layers.length > MAX_LAYERS) return bad(`A logo can have up to ${MAX_LAYERS} layers.`);
  const layers: LogoLayer[] = [];
  for (let i = 0; i < s.layers.length; i++) {
    const r = layer(s.layers[i], i);
    if (!r.ok) return r;
    layers.push(r.value);
  }
  if (!layers.some((l) => l.kind === "text" && l.role === "name")) return bad("A logo needs its name.");
  const c = obj(s.canvas) ?? {};
  const bg = obj(s.bg) ?? {};
  const layout = LAYOUT_KEYS.includes(s.layout as never) ? (s.layout as LogoSpec["layout"]) : "stacked";
  return {
    ok: true,
    value: {
      v: 1, canvas: { w: 1000, h: clamp(c.h, 400, 1000, 1000) }, layers, palette: palette(s.palette), layout,
      bg: { kind: bg.kind === "solid" || bg.kind === "gradient" ? bg.kind : "none", a: color(bg.a, "#FFFFFF"), b: color(bg.b, color(bg.a, "#FFFFFF")) },
      seed: Math.floor(clamp(s.seed, 0, 2 ** 31, 1)), pairing: PAIRINGS.some((p) => p.key === s.pairing) ? (s.pairing as string) : PAIRINGS[0].key,
    },
  };
}

export function validateBrief(raw: unknown): LogoBrief {
  const b = obj(raw) ?? {};
  const list = (v: unknown, n: number, max: number): string[] => (Array.isArray(v) ? v : []).map((x) => cleanLogoText(x, max)).filter(Boolean).slice(0, n);
  return {
    name: cleanLogoText(b.name, MAX_NAME), industry: cleanLogoText(b.industry, 40) || "Other", keywords: list(b.keywords, 8, 24), slogans: list(b.slogans, 3, MAX_SLOGAN),
    iconKeys: (Array.isArray(b.iconKeys) ? b.iconKeys : []).filter((k): k is string => typeof k === "string" && hasIcon(k)).slice(0, 6),
    paletteIds: list(b.paletteIds, 4, 24), tone: ["friendly", "professional", "bold", "luxury"].includes(b.tone as string) ? (b.tone as string) : "professional",
  };
}

export function validateShortlist(raw: unknown): LogoSpec[] {
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_SHORTLIST).flatMap((x) => { const r = validateSpec(x); return r.ok ? [r.value] : []; });
}

/** A name for a logo project: the brand name, letters digits and common punctuation only. */
export const cleanProjectName = (v: unknown): string => cleanLogoText(v, MAX_NAME).replace(/[^\p{L}\p{N} &.'\-]/gu, "").trim();
