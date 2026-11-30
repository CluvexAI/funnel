// The design kit for the website templates: colour tokens derived from one brand colour (with contrast checks), the four section tones
// (light, surface, dark, brand), and the small building blocks every section is made of. Sections never hard-code a colour: they take it
// from a tone, so a template can be rebranded by changing one colour.

import { createColumn, createSection, uid, type AnyNode, type ContainerNode, type NodeStyle } from "@/components/builder/model";
import { templateElement as el } from "@/components/builder/prebuilt";
import { contrast, mixHex, safeHex } from "@/lib/theme/engine";

export type Tone = "light" | "surface" | "dark" | "brand";
export type Pattern = "grid" | "dots" | "diag" | "glow";

export interface Theme {
  brand: string;
  /** Text and button label on the brand colour. */
  brandContrast: string;
  /** The brand colour as text on a light page (at least 4.5:1). */
  brandOnLight: string;
  /** The brand colour as text on the dark tone (at least 4.5:1). */
  brandOnDark: string;
  bg: string; surface: string; text: string; muted: string; line: string;
  dark: string; darkText: string; darkMuted: string; darkLine: string;
  headingFont: string; bodyFont: string;
  pattern: Pattern;
}

export interface ToneSet {
  tone: Tone;
  bg: string; text: string; muted: string; card: string; line: string;
  /** Accent used for text (eyebrows, numbers) on this tone. */
  accent: string;
  /** Primary button on this tone. */
  btnBg: string; btnText: string;
}

const WHITE = "#FFFFFF";
const NEAR_BLACK = "#0B0D12";

/** Moves `hex` toward black (on a light background) or white (on a dark one) until it reads at `min`:1. */
export function readableOn(bg: string, hex: string, min = 4.5): string {
  // A light background needs the colour darkened; a dark one needs it lightened.
  const toward = contrast(bg, "#000000") > contrast(bg, WHITE) ? "#000000" : "#FFFFFF";
  let c = hex;
  for (let i = 0; i < 20 && contrast(bg, c) < min; i++) c = mixHex(c, toward, 0.12);
  return c;
}

export function makeTheme(brandIn: string, opts: { headingFont: string; bodyFont: string; pattern: Pattern }): Theme {
  const brand = safeHex(brandIn) || "#2563EB";
  const dark = mixHex(NEAR_BLACK, brand, 0.14);
  return {
    brand,
    brandContrast: contrast(WHITE, brand) >= 3.2 ? WHITE : NEAR_BLACK,
    brandOnLight: readableOn(WHITE, brand),
    brandOnDark: readableOn(dark, brand),
    bg: WHITE, surface: mixHex("#F6F7F9", brand, 0.03), text: "#12151B", muted: "#566070", line: "#E3E6EB",
    dark, darkText: "#F4F5F7", darkMuted: "#A9B0BC", darkLine: mixHex(dark, WHITE, 0.12),
    headingFont: opts.headingFont, bodyFont: opts.bodyFont, pattern: opts.pattern,
  };
}

export function toneOf(t: Theme, tone: Tone): ToneSet {
  switch (tone) {
    case "dark":
      return { tone, bg: t.dark, text: t.darkText, muted: t.darkMuted, card: mixHex(t.dark, WHITE, 0.06), line: t.darkLine, accent: t.brandOnDark, btnBg: t.brand, btnText: t.brandContrast };
    case "brand":
      return { tone, bg: t.brand, text: t.brandContrast, muted: mixHex(t.brandContrast, t.brand, 0.25), card: mixHex(t.brand, t.brandContrast, 0.12), line: mixHex(t.brand, t.brandContrast, 0.25), accent: t.brandContrast, btnBg: t.brandContrast === WHITE ? NEAR_BLACK : WHITE, btnText: t.brandContrast === WHITE ? WHITE : NEAR_BLACK };
    case "surface":
      return { tone, bg: t.surface, text: t.text, muted: t.muted, card: WHITE, line: t.line, accent: t.brandOnLight, btnBg: t.brand, btnText: t.brandContrast };
    default:
      return { tone, bg: t.bg, text: t.text, muted: t.muted, card: t.surface, line: t.line, accent: t.brandOnLight, btnBg: t.brand, btnText: t.brandContrast };
  }
}

// ─── Text and buttons ───────────────────────────────────────────────────────

export interface Fonts { heading: string; body: string }

export const eyebrow = (t: Theme, s: ToneSet, text: string): AnyNode =>
  el("paragraph", { text }, { fontFamily: t.bodyFont, fontSize: "0.74rem", letterSpacing: "0.18em", fontWeight: "800", color: s.accent, textTransform: "uppercase" });

export const h1 = (t: Theme, s: ToneSet, text: string, color?: string): AnyNode =>
  el("headline", { text }, { fontFamily: t.headingFont, fontSize: "clamp(2.4rem, 6.4vw, 4.4rem)", fontWeight: "800", lineHeight: "1.04", letterSpacing: "-0.02em", color: color ?? s.text });

export const h2 = (t: Theme, s: ToneSet, text: string): AnyNode =>
  el("headline", { text }, { fontFamily: t.headingFont, fontSize: "clamp(1.8rem, 4.2vw, 2.8rem)", fontWeight: "800", lineHeight: "1.1", letterSpacing: "-0.015em", color: s.text });

export const h3 = (t: Theme, s: ToneSet, text: string): AnyNode =>
  el("headline", { text }, { fontFamily: t.headingFont, fontSize: "1.15rem", fontWeight: "700", lineHeight: "1.25", color: s.text });

export const body = (t: Theme, s: ToneSet, text: string, extra: NodeStyle = {}): AnyNode =>
  el("paragraph", { text }, { fontFamily: t.bodyFont, fontSize: "1rem", lineHeight: "1.7", color: s.muted, ...extra });

export const note = (t: Theme, s: ToneSet, text: string, extra: NodeStyle = {}): AnyNode =>
  el("paragraph", { text }, { fontFamily: t.bodyFont, fontSize: "0.82rem", lineHeight: "1.55", color: s.muted, ...extra });

export type ButtonKind = "solid" | "ghost";
export function button(t: Theme, s: ToneSet, label: string, pageId: string, kind: ButtonKind = "solid"): AnyNode {
  const style: NodeStyle = kind === "solid"
    ? { background: s.btnBg, color: s.btnText, borderRadius: "10px", padding: "14px 28px", fontFamily: t.bodyFont, fontWeight: "700", fontSize: "0.95rem" }
    : { background: "transparent", color: s.text, border: `1.5px solid ${s.tone === "light" || s.tone === "surface" ? s.text : s.line}`, borderRadius: "10px", padding: "13px 28px", fontFamily: t.bodyFont, fontWeight: "700", fontSize: "0.95rem" };
  return el("button", { label, linkType: "page", url: "/", pageId }, style);
}

/** A tinted tile standing in for a photo, with the brand colour in it. Swap it for a real image in the builder. */
export function photo(t: Theme, s: ToneSet, label: string, height = 280): AnyNode {
  const a = mixHex(s.bg, t.brand, s.tone === "dark" ? 0.32 : 0.22), b = mixHex(s.bg, t.brand, s.tone === "dark" ? 0.1 : 0.08);
  return el("paragraph", { text: label }, {
    minHeight: `${height}px`, display: "flex", alignItems: "flex-end", justifyContent: "flex-start", padding: "16px", boxSizing: "border-box",
    fontFamily: t.bodyFont, fontSize: "0.74rem", fontWeight: "600", letterSpacing: "0.04em", color: s.tone === "dark" ? "#C9CFD9" : t.muted,
    background: `radial-gradient(60% 60% at 80% 15%, ${mixHex(s.bg, t.brand, 0.45)} 0%, transparent 70%), linear-gradient(135deg, ${a}, ${b})`, borderRadius: "16px",
  });
}

// ─── Layout ─────────────────────────────────────────────────────────────────

export function cell(children: AnyNode[], width: number, style: NodeStyle = {}): ContainerNode {
  const c = createColumn(width);
  c.children = children;
  c.styles = { desktop: style };
  return c;
}

export const single = (children: AnyNode[], style: NodeStyle = {}): ContainerNode[] => [cell(children, 100, style)];

export function band(width: "full" | "wide" | "medium", rows: ContainerNode[][], bg: string, style: NodeStyle = {}): AnyNode {
  const s = createSection(1, width);
  const base = (s.children[0] as ContainerNode).styles;
  s.children = rows.map((cells) => ({ id: uid("row"), type: "row" as const, name: `Row · ${cells.length} col`, styles: base, children: cells }));
  s.styles = { desktop: { background: bg, margin: "0", padding: "88px 24px", ...style } };
  return s;
}

/** Cards in rows of `n`. Each card is a column; columns have their own gutters, so cards get space between them. */
export function cards(n: number, items: AnyNode[][], style: NodeStyle | ((i: number) => NodeStyle) = {}): ContainerNode[][] {
  const rows: ContainerNode[][] = [];
  for (let i = 0; i < items.length; i += n) {
    const chunk = items.slice(i, i + n).map((c, j) => cell(c, 100 / n, typeof style === "function" ? style(i + j) : style));
    while (chunk.length < n) chunk.push(cell([], 100 / n, {}));
    rows.push(chunk);
  }
  return rows;
}

export const cardStyle = (s: ToneSet): NodeStyle => ({ background: s.card, border: `1px solid ${s.line}`, borderRadius: "16px", padding: "24px", gap: "10px" });

/** Background layers for a hero: a brand glow, a dark overlay, and a pattern. Returns both the image list and the matching sizes. */
export function heroBackground(t: Theme): { backgroundColor: string; backgroundImage: string; backgroundSize: string } {
  const glow = `radial-gradient(70% 90% at 85% 5%, ${mixHex(t.dark, t.brand, 0.55)} 0%, transparent 62%)`;
  const shade = `linear-gradient(180deg, ${t.dark}00 0%, ${t.dark}CC 100%)`;
  switch (t.pattern) {
    case "grid": return { backgroundColor: t.dark, backgroundImage: `${glow}, ${shade}, linear-gradient(rgba(255,255,255,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.05) 1px, transparent 1px)`, backgroundSize: "auto, auto, 48px 48px, 48px 48px" };
    case "dots": return { backgroundColor: t.dark, backgroundImage: `${glow}, ${shade}, radial-gradient(rgba(255,255,255,0.12) 1px, transparent 1.6px)`, backgroundSize: "auto, auto, 24px 24px" };
    case "diag": return { backgroundColor: t.dark, backgroundImage: `${glow}, ${shade}, repeating-linear-gradient(45deg, rgba(255,255,255,0.045) 0 2px, transparent 2px 16px)`, backgroundSize: "auto, auto, auto" };
    default: return { backgroundColor: t.dark, backgroundImage: `${glow}, ${shade}, radial-gradient(40% 50% at 10% 90%, ${mixHex(t.dark, t.brand, 0.3)} 0%, transparent 70%)`, backgroundSize: "auto, auto, auto" };
  }
}
