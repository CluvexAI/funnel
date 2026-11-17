// The logo fonts: nine open-licence families (SIL OFL), bundled as files, so a logo looks the same on every device. Their letter widths are
// built in (font-metrics.ts), which lets text be sized and placed exactly before it is drawn; their outlines (glyphs/) turn text into shapes
// on export, so an exported logo never depends on an installed font.

import { CHARSET, METRICS } from "./font-metrics";

export type StyleTag = "minimal" | "bold" | "elegant" | "organic";
export const STYLE_TAGS: readonly StyleTag[] = ["minimal", "bold", "elegant", "organic"];
export const STYLE_LABEL: Record<StyleTag, string> = { minimal: "Minimal", bold: "Bold", elegant: "Elegant", organic: "Organic" };

export interface LogoFont { key: string; name: string; family: string; stack: string; weights: readonly number[]; styles: readonly StyleTag[] }

const F = (key: string, name: string, weights: number[], styles: StyleTag[], fallback: string): LogoFont => ({ key, name, family: `Logo${name.replace(/\s+/g, "")}`, stack: `'Logo${name.replace(/\s+/g, "")}',${fallback}`, weights, styles });
const SANS = "system-ui,'Segoe UI',Arial,sans-serif";
const SERIF = "Georgia,'Times New Roman',serif";

export const LOGO_FONTS: readonly LogoFont[] = [
  F("inter", "Inter", [500, 700, 800], ["minimal"], SANS),
  F("manrope", "Manrope", [500, 700, 800], ["minimal", "bold"], SANS),
  F("poppins", "Poppins", [500, 700, 800], ["bold", "organic"], SANS),
  F("jakarta", "Plus Jakarta Sans", [500, 700, 800], ["bold", "minimal"], SANS),
  F("playfair", "Playfair Display", [400, 700], ["elegant"], SERIF),
  F("cormorant", "Cormorant Garamond", [500, 700], ["elegant"], SERIF),
  F("nunito", "Nunito", [500, 700, 800], ["organic"], SANS),
  F("quicksand", "Quicksand", [500, 700], ["organic", "minimal"], SANS),
  F("grotesk", "Space Grotesk", [500, 700], ["bold", "minimal"], SANS),
];

/** Logos made before these fonts existed keep working: each old font key maps to its nearest new one. */
const LEGACY: Record<string, string> = { helvetica: "inter", verdana: "inter", trebuchet: "nunito", georgia: "playfair", times: "playfair", didot: "playfair", palatino: "cormorant", impact: "poppins", arialblack: "poppins", rounded: "nunito", mono: "grotesk" };
export const fontByKey = (key: string): LogoFont | undefined => LOGO_FONTS.find((f) => f.key === key) ?? LOGO_FONTS.find((f) => f.key === LEGACY[key]);
export const fontKeys = (): string[] => LOGO_FONTS.map((f) => f.key);
export const nearestWeight = (font: LogoFont, weight: number): number => font.weights.reduce((best, w) => (Math.abs(w - weight) < Math.abs(best - weight) ? w : best), font.weights[0]);

/** The @font-face rules for every bundled font file, served from /fonts/logo/. */
export const logoFontFaceCss = (): string =>
  LOGO_FONTS.flatMap((f) => f.weights.map((w) => `@font-face{font-family:'${f.family}';font-weight:${w};font-style:normal;font-display:swap;src:url(/fonts/logo/${f.key}-${w}.woff2) format('woff2');}`)).join("");

/** Name + slogan pairs. The name font carries the brand; the slogan font stays quiet. */
export interface Pairing { key: string; name: string; slogan: string; style: StyleTag; nameWeight: number; sloganWeight: number; upper: boolean }
export const PAIRINGS: readonly Pairing[] = [
  { key: "min-inter", name: "inter", slogan: "inter", style: "minimal", nameWeight: 700, sloganWeight: 500, upper: false },
  { key: "min-manrope", name: "manrope", slogan: "inter", style: "minimal", nameWeight: 700, sloganWeight: 500, upper: false },
  { key: "min-caps", name: "inter", slogan: "inter", style: "minimal", nameWeight: 700, sloganWeight: 500, upper: true },
  { key: "bold-poppins", name: "poppins", slogan: "inter", style: "bold", nameWeight: 800, sloganWeight: 500, upper: false },
  { key: "bold-jakarta", name: "jakarta", slogan: "jakarta", style: "bold", nameWeight: 800, sloganWeight: 500, upper: false },
  { key: "bold-grotesk", name: "grotesk", slogan: "inter", style: "bold", nameWeight: 700, sloganWeight: 500, upper: true },
  { key: "el-playfair", name: "playfair", slogan: "inter", style: "elegant", nameWeight: 700, sloganWeight: 500, upper: false },
  { key: "el-caps", name: "playfair", slogan: "cormorant", style: "elegant", nameWeight: 400, sloganWeight: 500, upper: true },
  { key: "el-cormorant", name: "cormorant", slogan: "cormorant", style: "elegant", nameWeight: 700, sloganWeight: 500, upper: false },
  { key: "org-nunito", name: "nunito", slogan: "nunito", style: "organic", nameWeight: 800, sloganWeight: 500, upper: false },
  { key: "org-quicksand", name: "quicksand", slogan: "quicksand", style: "organic", nameWeight: 700, sloganWeight: 500, upper: false },
];
export const pairingByKey = (k: string): Pairing | undefined => PAIRINGS.find((p) => p.key === k);

/** Characters the bundled fonts can outline (and measure exactly). Anything else is measured by an average and drawn as live text. */
export const isCovered = (text: string): boolean => [...text].every((ch) => CHARSET.includes(ch));

const IDX = new Map([...CHARSET].map((c, i) => [c, i]));

/** Width of a line of text in pixels, from the real letter widths: font size, weight, letter spacing, and capitals. */
export function textWidth(text: string, fontKey: string, size: number, weight = 700, tracking = 0, upper = false): number {
  const font = fontByKey(fontKey) ?? LOGO_FONTS[0];
  const m = METRICS[`${font.key}-${nearestWeight(font, weight)}`] ?? METRICS[`${font.key}-${font.weights[0]}`];
  const shown = upper ? text.toUpperCase() : text;
  const fallback = m.adv[IDX.get("n") ?? 0] || m.upm * 0.55;
  let units = 0;
  for (const ch of shown) { const i = IDX.get(ch); const a = i === undefined ? fallback : m.adv[i]; units += a || fallback; }
  return (units / m.upm) * size + Math.max(0, [...shown].length - 1) * tracking;
}
