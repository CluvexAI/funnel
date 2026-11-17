// Colour palettes for logos. A palette is { primary, secondary, accent, ink, bg }: the brand colours plus the text colour and the background
// they are meant to sit on. Every palette is checked for contrast, and a custom colour is turned into a full palette (derived, then fitted).

import { contrast, mixHex, safeHex } from "@/lib/theme/engine";
import type { Palette } from "./types";

const P = (id: string, name: string, primary: string, secondary: string, accent: string, ink: string, bg = "#FFFFFF"): Palette => ({ id, name, primary, secondary, accent, ink, bg });

export const PALETTES: readonly Palette[] = [
  P("ocean", "Ocean", "#0E5FD8", "#0A3D8F", "#22C1DC", "#0B1F44"),
  P("royal", "Royal blue", "#2740C9", "#1B2A8A", "#7C8DFF", "#10173F"),
  P("sky", "Sky", "#0791BF", "#056A8C", "#7DD3FC", "#0C2A3A"),
  P("forest", "Forest", "#1F7A4D", "#14513A", "#8BD17C", "#0E2E22"),
  P("mint", "Fresh mint", "#10A37F", "#0B7A5F", "#7EE8C7", "#0A2E26"),
  P("lime", "Lime", "#5C9A12", "#3E6B0B", "#C6F135", "#1E3306"),
  P("sunset", "Sunset", "#E8590C", "#B83E00", "#FFB347", "#3A1A08"),
  P("amber", "Amber", "#C98A00", "#8F6200", "#FFD45E", "#3A2A00"),
  P("ember", "Ember", "#D93A2B", "#9E2217", "#FF8A5B", "#3A110D"),
  P("crimson", "Crimson", "#B0152F", "#780E20", "#FF6F85", "#2E0710"),
  P("rose", "Rose", "#D6336C", "#9E2150", "#FFA8C5", "#3A0F22"),
  P("berry", "Berry", "#8E2DA8", "#5F1B73", "#E39BF2", "#2B0F33"),
  P("violet", "Violet", "#6D3FD8", "#4727A0", "#BBA4FF", "#1E1140"),
  P("indigo", "Indigo", "#3F3FBF", "#2A2A86", "#9C9CFF", "#14143E"),
  P("slate", "Slate", "#334155", "#1E293B", "#94A3B8", "#0F172A"),
  P("charcoal", "Charcoal", "#222831", "#14181D", "#00ADB5", "#14181D"),
  P("gold-navy", "Navy and gold", "#C9A227", "#8A6F12", "#F2D675", "#0F1E3D", "#FFFFFF"),
  P("sand", "Sand and olive", "#8A7B52", "#5C5236", "#D9C9A0", "#2B2616"),
  P("terracotta", "Terracotta", "#B5573A", "#7E3A24", "#F0B79F", "#33180F"),
  P("teal-coral", "Teal and coral", "#0F7C86", "#0A5860", "#FF7A6B", "#0A2A2E"),
  P("midnight", "Midnight", "#7C9CFF", "#B6C7FF", "#FFD166", "#F4F6FF", "#0B1020"),
  P("neon", "Neon night", "#C6F135", "#86A81F", "#FF4D8D", "#F4F4F4", "#0A0A0A"),
  P("noir", "Noir", "#F2D675", "#C9A227", "#FFFFFF", "#F6F1E3", "#14110B"),
  P("mono", "Monochrome", "#111111", "#444444", "#999999", "#111111"),
];

export const paletteById = (id: string): Palette | undefined => PALETTES.find((p) => p.id === id);

const rgb = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
function hueShift(hex: string, deg: number): string {
  const [r, g, b] = rgb(hex).map((c) => c / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  let h = 0, s = 0;
  if (d) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  h = (h + deg + 360) % 360;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t: number) => { const x = t < 0 ? t + 1 : t > 1 ? t - 1 : t; return x < 1 / 6 ? p + (q - p) * 6 * x : x < 1 / 2 ? q : x < 2 / 3 ? p + (q - p) * (2 / 3 - x) * 6 : p; };
  const to = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0");
  return `#${to(f(h / 360 + 1 / 3))}${to(f(h / 360))}${to(f(h / 360 - 1 / 3))}`.toUpperCase();
}

/** Makes sure the name text reads on the background and the brand colour is visible on it. Adjusts, never rejects. */
export function fitPalette(p: Palette): Palette {
  let { primary, secondary, ink } = p;
  const dark = contrast(p.bg, "#000000") < contrast(p.bg, "#FFFFFF");
  const toward = dark ? "#FFFFFF" : "#000000";
  for (let i = 0; i < 12 && contrast(ink, p.bg) < 4.5; i++) ink = mixHex(ink, toward, 0.15);
  for (let i = 0; i < 12 && contrast(primary, p.bg) < 3; i++) primary = mixHex(primary, toward, 0.12);
  for (let i = 0; i < 12 && contrast(secondary, p.bg) < 3; i++) secondary = mixHex(secondary, toward, 0.12);
  return { ...p, primary, secondary, ink };
}

/** A full palette from one colour: a deeper secondary, a lighter shifted accent, a dark ink tinted with it, on white. */
export function paletteFromHex(hexIn: string, id = "custom", name = "Your colour"): Palette | null {
  const hex = safeHex(hexIn);
  if (!hex) return null;
  return fitPalette({ id, name, primary: hex, secondary: mixHex(hex, "#000000", 0.32), accent: mixHex(hueShift(hex, 35), "#FFFFFF", 0.25), ink: mixHex("#0B0D12", hex, 0.18), bg: "#FFFFFF" });
}

/** Readable text colour on a fill. */
export const textOn = (fill: string): string => (contrast("#FFFFFF", fill) >= contrast("#0B0D12", fill) ? "#FFFFFF" : "#0B0D12");

// ─── Preferred colour (the ten swatches) ────────────────────────────────────

export const CLUVEX_ORANGE = "#F36D2E";
export const SWATCHES: readonly { key: string; name: string; hex: string }[] = [
  { key: "red", name: "Red", hex: "#E5392B" }, { key: "orange", name: "Orange", hex: CLUVEX_ORANGE }, { key: "yellow", name: "Yellow", hex: "#F5B800" },
  { key: "purple", name: "Purple", hex: "#7C3AED" }, { key: "magenta", name: "Magenta", hex: "#D6338F" }, { key: "blue", name: "Blue", hex: "#2563EB" },
  { key: "green", name: "Green", hex: "#16A34A" }, { key: "brown", name: "Brown", hex: "#8A5A3C" }, { key: "white", name: "White", hex: "#FFFFFF" }, { key: "black", name: "Near black", hex: "#131313" },
];

/**
 * Three colour sets from one preferred colour: the colour on white, on a soft tint of itself, and reversed on a deep shade. White and near-black
 * get sets of their own (white needs a dark background; black pairs with the Cluvex orange as its accent). Every set is fitted for contrast.
 */
export function palettesForColour(hexIn: string = CLUVEX_ORANGE): Palette[] {
  const hex = safeHex(hexIn) || CLUVEX_ORANGE;
  if (hex === "#FFFFFF") {
    return [
      fitPalette({ id: "white-a", name: "White on black", primary: "#FFFFFF", secondary: "#D4D4D8", accent: CLUVEX_ORANGE, ink: "#FFFFFF", bg: "#131313" }),
      fitPalette({ id: "white-b", name: "White on navy", primary: "#FFFFFF", secondary: "#CBD5E1", accent: "#7DD3FC", ink: "#FFFFFF", bg: "#0F1B33" }),
      fitPalette({ id: "white-c", name: "White on orange", primary: "#FFFFFF", secondary: "#FFE7DB", accent: "#131313", ink: "#FFFFFF", bg: "#C2410C" }),
    ];
  }
  if (hex === "#131313") {
    return [
      fitPalette({ id: "black-a", name: "Black on white", primary: "#131313", secondary: "#444444", accent: CLUVEX_ORANGE, ink: "#131313", bg: "#FFFFFF" }),
      fitPalette({ id: "black-b", name: "Black on tint", primary: "#131313", secondary: "#444444", accent: CLUVEX_ORANGE, ink: "#131313", bg: "#FFF4EF" }),
      fitPalette({ id: "black-c", name: "Black on sand", primary: "#131313", secondary: "#4A4A4A", accent: "#8A5A3C", ink: "#131313", bg: "#EFE6D8" }),
    ];
  }
  const base = paletteFromHex(hex, "pref-a", "On white")!;
  return [
    base,
    fitPalette({ ...base, id: "pref-b", name: "On a soft tint", bg: mixHex(hex, "#FFFFFF", 0.9), ink: mixHex("#0B0D12", hex, 0.2) }),
    fitPalette({ ...base, id: "pref-c", name: "Reversed", bg: mixHex(hex, "#000000", 0.78), primary: mixHex(hex, "#FFFFFF", 0.35), secondary: mixHex(hex, "#FFFFFF", 0.6), accent: mixHex(hueShift(hex, 35), "#FFFFFF", 0.4), ink: "#FFFFFF" }),
  ];
}
