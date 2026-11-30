// Everything that comes from a browser is rebuilt from known parts before it is stored: known keys only, #rrggbb colours, clamped numbers, cleaned text,
// and image paths that are this workspace's own uploads. The server never keeps raw SVG or HTML.

import { uploadOwner } from "@/lib/uploads/owners";
import type { WorkspaceId } from "@/lib/workspace";
import { safeHex } from "@/lib/theme/engine";
import { PALETTES, themeByKey } from "./presets";
import {
  ASPECT_KEYS, BACKGROUND_SOURCES, DESIGNED_ART, FONT_KEYS, LAYOUT_KEYS, MAX_IMAGES, MAX_NAME, MAX_TITLE, PALETTE_KEYS, PRESET_KEYS,
  type Background, type Badge, type BadgeKind, type Emphasis, type ImageLayer, type Palette, type ThumbnailBrief, type ThumbnailSpec,
} from "./types";

type R<T> = { ok: true; value: T } | { ok: false; error: string };
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const clamp = (v: unknown, lo: number, hi: number, fb: number): number => { const n = typeof v === "number" && Number.isFinite(v) ? v : fb; return Math.min(hi, Math.max(lo, n)); };
const pick = <T extends string>(v: unknown, allowed: readonly T[], fb: T): T => (typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : fb);
const color = (v: unknown, fb: string): string => safeHex(v) || fb;

/** Text that goes on the picture or into a form: no markup, no links, no control characters, one line of spaces. */
export function cleanText(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/<[^>]*>/g, "").replace(/https?:\/\/\S+|www\.\S+/gi, "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
}
export const cleanName = (v: unknown): string => cleanText(v, MAX_NAME);

/** An upload of this workspace: "/api/uploads/<name>" (or "" for none). Files of other workspaces are refused. */
export function uploadPath(v: unknown, ws: WorkspaceId): string | null {
  if (v === "" || v === undefined || v === null) return "";
  if (typeof v !== "string") return null;
  const m = /^\/api\/uploads\/([A-Za-z0-9][A-Za-z0-9._-]{0,120})$/.exec(v);
  if (!m || m[1].includes("..")) return null;
  const owner = uploadOwner(m[1]);
  return (owner === undefined ? null : owner) === ws ? v : null;
}

/** The agency's own logo (served by the sync route) is also allowed on a thumbnail. */
const logoPath = (v: unknown, ws: WorkspaceId): string => (v === "/api/sync/agency-logo" ? v : (uploadPath(v, ws) ?? ""));

function palette(raw: unknown, key: keyof typeof PALETTES): Palette {
  const p = obj(raw) ?? {};
  const d = PALETTES[key];
  return { bg1: color(p.bg1, d.bg1), bg2: color(p.bg2, d.bg2), text: color(p.text, d.text), stroke: color(p.stroke, d.stroke), accent: color(p.accent, d.accent), accentText: color(p.accentText, d.accentText), badge: color(p.badge, d.badge) };
}

const BADGE_KINDS: readonly BadgeKind[] = ["number", "arrow", "circle", "label"];
function badges(raw: unknown): Badge[] {
  return (Array.isArray(raw) ? raw : []).slice(0, 3).flatMap((b): Badge[] => {
    const o = obj(b);
    if (!o) return [];
    const kind = pick(o.kind, BADGE_KINDS, "label");
    return [{ kind, text: cleanText(o.text, 12), x: clamp(o.x, 0, 1, 0.5), y: clamp(o.y, 0, 1, 0.5), scale: clamp(o.scale, 0.4, 2.5, 1) }];
  });
}

/** Pictures the user added: this workspace's own uploads only, at most four, numbers clamped. One that isn't valid is dropped. */
function imageLayers(raw: unknown, ws: WorkspaceId): ImageLayer[] {
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_IMAGES).flatMap((r): ImageLayer[] => {
    const o = obj(r);
    const src = o ? uploadPath(o.src, ws) : null;
    if (!o || !src) return [];
    return [{ src, x: clamp(o.x, 0, 1, 0.5), y: clamp(o.y, 0, 1, 0.5), w: clamp(o.w, 0.06, 1.2, 0.3), ar: clamp(o.ar, 0.08, 40, 1), rotate: clamp(o.rotate, -45, 45, 0), shape: pick(o.shape, ["rect", "rounded", "round"] as const, "rounded"), border: o.border === true, ...(o.stretch === true ? { stretch: true } : {}) }];
  });
}

function background(raw: unknown, ws: WorkspaceId): Background | null {
  const b = obj(raw);
  if (!b) return null;
  if (b.kind === "designed") return { kind: "designed", art: pick(b.art, DESIGNED_ART, "orbs"), seed: Math.floor(clamp(b.seed, 0, 1_000_000, 1)), darken: clamp(b.darken, 0, 0.8, 0) };
  const src = uploadPath(b.src, ws);
  if (!src) return null;
  return { kind: "image", src, x: clamp(b.x, -1, 1, 0), y: clamp(b.y, -1, 1, 0), zoom: clamp(b.zoom, 1, 3, 1), blur: clamp(b.blur, 0, 24, 0), darken: clamp(b.darken, 0, 0.8, 0.25) };
}

export function validateSpec(raw: unknown, ws: WorkspaceId): R<ThumbnailSpec> {
  const s = obj(raw);
  if (!s) return { ok: false, error: "The thumbnail design isn't valid." };
  const paletteKey = pick(s.paletteKey, PALETTE_KEYS, "contrast");
  const bg = background(s.background, ws);
  if (!bg) return { ok: false, error: "The background image isn't one of your uploads." };
  const hook = (Array.isArray(s.hook) ? s.hook : []).slice(0, 3).map((l) => cleanText(l, 24)).filter(Boolean);
  if (!hook.length) return { ok: false, error: "Add a few words to put on the thumbnail." };
  if (hook.join(" ").split(" ").length > 10) return { ok: false, error: "Use fewer words: a thumbnail should have five or less." };
  const t = obj(s.text) ?? {};
  let face: ThumbnailSpec["face"];
  const f = obj(s.face);
  if (f) { const src = uploadPath(f.src, ws); if (!src) return { ok: false, error: "The face photo isn't one of your uploads." }; face = { src, scale: clamp(f.scale, 0.6, 1.4, 1), offsetY: clamp(f.offsetY, -0.3, 0.3, 0) }; }
  const layout = pick(s.layout, LAYOUT_KEYS, "big-center");
  return {
    ok: true,
    value: {
      layout, paletteKey, palette: palette(s.palette, paletteKey === "brand" ? "contrast" : paletteKey), ...(themeByKey(s.theme) ? { theme: String(s.theme) } : {}), ...(pick(s.aspect, ASPECT_KEYS, "16:9") !== "16:9" ? { aspect: pick(s.aspect, ASPECT_KEYS, "16:9") } : {}),
      hook, highlight: cleanText(s.highlight, 24), emphasis: pick(s.emphasis, ["box", "underline", "none"] as readonly Emphasis[], "none"),
      font: pick(s.font, FONT_KEYS, "poppins"),
      text: { upper: t.upper !== false, strokeWidth: clamp(t.strokeWidth, 0, 20, 8), shadow: t.shadow !== false, align: pick(t.align, ["left", "center", "right"] as const, "left"), scale: clamp(t.scale, 0.5, 1.2, 1) },
      background: bg, ...(face ? { face } : {}), images: imageLayers(s.images, ws), badges: badges(s.badges), logo: logoPath(s.logo, ws),
    },
  };
}

export function validateBrief(raw: unknown, ws: WorkspaceId): R<ThumbnailBrief> {
  const b = obj(raw);
  if (!b) return { ok: false, error: "Tell us about the video first." };
  const title = cleanText(b.title, MAX_TITLE);
  if (title.length < 3) return { ok: false, error: "Add the video title (at least 3 characters)." };
  const faceImage = uploadPath(b.faceImage, ws);
  if (faceImage === null) return { ok: false, error: "The face photo isn't one of your uploads." };
  const sources = (Array.isArray(b.sourceImages) ? b.sourceImages : []).slice(0, 8).map((u) => uploadPath(u, ws));
  if (sources.some((u) => u === null)) return { ok: false, error: "A background image isn't one of your uploads." };
  const overlays = (Array.isArray(b.overlayImages) ? b.overlayImages : []).slice(0, 2).map((o) => { const r = obj(o); const src = r ? uploadPath(r.src, ws) : null; return r && src ? { src, ar: clamp(r.ar, 0.2, 5, 1) } : null; });
  if (overlays.some((o) => o === null)) return { ok: false, error: "A picture isn't one of your uploads." };
  const background = pick(b.background, BACKGROUND_SOURCES, "designed");
  const sourceImages = sources.filter((u): u is string => !!u);
  if (background === "upload" && !sourceImages.length) return { ok: false, error: "Upload at least one background photo, or choose AI image or Designed art." };
  return {
    ok: true,
    value: {
      title, description: cleanText(b.description, 400), niche: cleanText(b.niche, 60), language: cleanText(b.language, 30) || "English",
      preset: pick(b.preset, PRESET_KEYS, "creator"), brandKit: b.brandKit === true,
      brandPrimary: color(b.brandPrimary, ""), brandSecondary: color(b.brandSecondary, ""), logo: logoPath(b.logo, ws),
      background, faceImage, sourceImages, overlayImages: overlays.filter((o): o is { src: string; ar: number } => !!o), ...(pick(b.aspect, ASPECT_KEYS, "16:9") !== "16:9" ? { aspect: pick(b.aspect, ASPECT_KEYS, "16:9") } : {}),
    },
  };
}
