// Style presets, palettes and layout geometry. Everything the renderer needs to turn a spec into a picture lives here as plain data.

import { THUMB_H, THUMB_W, type FontKey, type LayoutKey, type Palette, type PaletteKey, type PresetKey } from "./types";

export interface Preset { key: PresetKey; name: string; blurb: string; font: FontKey; upper: boolean; strokeWidth: number; shadow: boolean; palettes: PaletteKey[]; layouts: LayoutKey[]; art: ("rays" | "orbs" | "stripes" | "grid")[] }

export const PRESETS: readonly Preset[] = [
  { key: "creator", name: "Creator Bold", blurb: "Huge heavy text, thick outline, yellow highlight.", font: "poppins", upper: true, strokeWidth: 10, shadow: true, palettes: ["contrast", "warm", "brand", "cool"], layouts: ["face-left", "face-right", "big-center", "number-badge"], art: ["rays", "orbs"] },
  { key: "tutorial", name: "Clean Tutorial", blurb: "Light look, a hero object, arrow and circle callouts.", font: "jakarta", upper: false, strokeWidth: 0, shadow: false, palettes: ["light", "cool", "brand"], layouts: ["object-hero", "big-center", "number-badge", "face-right"], art: ["grid", "orbs"] },
  { key: "business", name: "Business / Finance", blurb: "Dark and premium, gold or green accent, number badge.", font: "manrope", upper: true, strokeWidth: 0, shadow: true, palettes: ["dark", "brand", "cool"], layouts: ["number-badge", "face-right", "big-center", "object-hero"], art: ["stripes", "grid"] },
  { key: "podcast", name: "Podcast / Interview", blurb: "Face first, very little text.", font: "jakarta", upper: true, strokeWidth: 6, shadow: true, palettes: ["dark", "warm", "brand"], layouts: ["face-left", "face-right", "minimal-word"], art: ["orbs", "stripes"] },
  { key: "gaming", name: "Gaming / Energy", blurb: "Saturated colour, glow and strong outline.", font: "poppins", upper: true, strokeWidth: 12, shadow: true, palettes: ["cool", "warm", "contrast"], layouts: ["big-center", "face-left", "number-badge", "object-hero"], art: ["rays", "stripes"] },
  { key: "minimal", name: "Minimal", blurb: "One or two words and lots of space.", font: "inter", upper: false, strokeWidth: 0, shadow: false, palettes: ["light", "dark", "brand"], layouts: ["minimal-word", "big-center", "object-hero"], art: ["grid", "orbs"] },
];
export const presetByKey = (k: string): Preset => PRESETS.find((p) => p.key === k) ?? PRESETS[0];

export const PALETTES: Record<Exclude<PaletteKey, "brand">, Palette> = {
  contrast: { bg1: "#111111", bg2: "#2A2A2A", text: "#FFFFFF", stroke: "#000000", accent: "#FFD400", accentText: "#111111", badge: "#FF2D2D" },
  warm: { bg1: "#7A1010", bg2: "#E8561A", text: "#FFFFFF", stroke: "#2A0707", accent: "#FFE14D", accentText: "#2A0707", badge: "#FFE14D" },
  cool: { bg1: "#0B2A66", bg2: "#10B8D8", text: "#FFFFFF", stroke: "#041533", accent: "#FFE14D", accentText: "#041533", badge: "#FF4D6D" },
  dark: { bg1: "#0B0B12", bg2: "#1D1D2B", text: "#FFFFFF", stroke: "#000000", accent: "#D4AF37", accentText: "#0B0B12", badge: "#D4AF37" },
  light: { bg1: "#F4F6FB", bg2: "#DDE6F7", text: "#0F172A", stroke: "#FFFFFF", accent: "#2563EB", accentText: "#FFFFFF", badge: "#EF4444" },
};

export interface ColourTheme { key: string; name: string; palette: Palette }
const T = (key: string, name: string, bg1: string, bg2: string, text: string, stroke: string, accent: string, accentText: string, badge: string): ColourTheme => ({ key, name, palette: { bg1, bg2, text, stroke, accent, accentText, badge } });

/** The colour variations: every theme is a complete, readable palette (white or near-black text on its darkest or lightest colour, 4.5:1 or better). */
export const COLOUR_THEMES: readonly ColourTheme[] = [
  { key: "contrast", name: "Yellow on black", palette: PALETTES.contrast },
  { key: "warm", name: "Warm", palette: PALETTES.warm },
  { key: "cool", name: "Ocean", palette: PALETTES.cool },
  { key: "dark", name: "Black and gold", palette: PALETTES.dark },
  { key: "light", name: "Clean light", palette: PALETTES.light },
  T("red", "Red", "#5B0A14", "#E11D48", "#FFFFFF", "#2A0509", "#FFE14D", "#2A0509", "#FFE14D"),
  T("orange", "Orange", "#7C2D12", "#F97316", "#FFFFFF", "#3B1204", "#FFFFFF", "#7C2D12", "#111827"),
  T("green", "Green", "#052E16", "#22C55E", "#FFFFFF", "#031A0C", "#FDE047", "#052E16", "#FDE047"),
  T("teal", "Teal", "#042F2E", "#14B8A6", "#FFFFFF", "#021615", "#FDE68A", "#042F2E", "#F472B6"),
  T("royal", "Royal blue", "#0B1B4D", "#2563EB", "#FFFFFF", "#050D26", "#FBBF24", "#0B1B4D", "#FBBF24"),
  T("purple", "Purple", "#2E1065", "#A855F7", "#FFFFFF", "#17072F", "#FDE047", "#2E1065", "#22D3EE"),
  T("pink", "Pink", "#500724", "#EC4899", "#FFFFFF", "#26030F", "#FFFFFF", "#500724", "#FDE047"),
  T("mono", "Black and white", "#0A0A0A", "#404040", "#FFFFFF", "#000000", "#FFFFFF", "#0A0A0A", "#EF4444"),
  T("cream", "Cream", "#FFF7ED", "#FED7AA", "#431407", "#FFFFFF", "#C2410C", "#FFFFFF", "#DC2626"),
  T("mint", "Mint", "#ECFDF5", "#A7F3D0", "#064E3B", "#FFFFFF", "#047857", "#FFFFFF", "#F59E0B"),
];
export const themeByKey = (k: unknown): ColourTheme | undefined => COLOUR_THEMES.find((t) => t.key === k);

const clean = (c: string, fb: string) => (/^#[0-9a-fA-F]{6}$/.test(c) ? c : fb);
const lum = (hex: string) => { const n = parseInt(hex.slice(1), 16); const f = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(n >> 16) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255); };
export const contrastRatio = (a: string, b: string): number => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

/** The palette for a key. "brand" is built from the agency colours (falls back to the high-contrast look when none are set). */
export function resolvePalette(key: PaletteKey, brand: { primary: string; secondary: string }): Palette {
  if (key !== "brand") return { ...PALETTES[key] };
  const p = clean(brand.primary, ""), s = clean(brand.secondary, "");
  if (!p) return { ...PALETTES.contrast };
  const bg1 = s || "#101018";
  const textOn = (bg: string) => (contrastRatio("#FFFFFF", bg) >= contrastRatio("#000000", bg) ? "#FFFFFF" : "#000000");
  const text = textOn(bg1);
  return { bg1, bg2: p, text, stroke: text === "#FFFFFF" ? "#000000" : "#FFFFFF", accent: p, accentText: textOn(p), badge: p };
}

// ── Layout geometry (on the 1280 x 720 canvas) ──
export interface Box { x: number; y: number; w: number; h: number }
export interface LayoutDef {
  key: LayoutKey; name: string; needsFace: boolean;
  text: Box; align: "left" | "center" | "right"; maxLines: number; maxSize: number;
  face?: Box;
  /** Where the dark scrim is strongest, as the side the text is on. */
  scrim: "left" | "right" | "center";
}

export const LAYOUTS: Record<LayoutKey, LayoutDef> = {
  "face-left": { key: "face-left", name: "Face left, text right", needsFace: true, text: { x: 600, y: 90, w: 640, h: 450 }, align: "left", maxLines: 3, maxSize: 190, face: { x: 20, y: 40, w: 600, h: 680 }, scrim: "right" },
  "face-right": { key: "face-right", name: "Text left, face right", needsFace: true, text: { x: 50, y: 90, w: 640, h: 450 }, align: "left", maxLines: 3, maxSize: 190, face: { x: 660, y: 40, w: 600, h: 680 }, scrim: "left" },
  "big-center": { key: "big-center", name: "Big centred text", needsFace: false, text: { x: 80, y: 90, w: 1120, h: 500 }, align: "center", maxLines: 3, maxSize: 230, scrim: "center" },
  "number-badge": { key: "number-badge", name: "Number badge", needsFace: false, text: { x: 470, y: 110, w: 760, h: 440 }, align: "left", maxLines: 3, maxSize: 190, scrim: "right" },
  "object-hero": { key: "object-hero", name: "Hero object with arrow", needsFace: false, text: { x: 50, y: 330, w: 640, h: 270 }, align: "left", maxLines: 2, maxSize: 150, scrim: "left" },
  "minimal-word": { key: "minimal-word", name: "One big word", needsFace: false, text: { x: 80, y: 150, w: 1120, h: 360 }, align: "center", maxLines: 2, maxSize: 280, scrim: "center" },
};

/** The part of the picture YouTube covers with the duration badge (bottom right). */
export const SAFE_ZONE: Box = { x: THUMB_W * 0.82, y: THUMB_H * 0.86, w: THUMB_W * 0.18, h: THUMB_H * 0.14 };

export const FONT_WEIGHT: Record<FontKey, number> = { poppins: 800, jakarta: 800, manrope: 800, inter: 800, grotesk: 700 };
