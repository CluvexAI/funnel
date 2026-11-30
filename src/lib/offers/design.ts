// Reseller offer page look: the default design, the six Offer templates, cleaning of saved design, and the CSS variables the page sections read.
// No colour is written inside a section: the page root sets these variables, so the Design tab changes the whole page. Client-safe.

import { ACCENTS, accentVarsFor, luminance, resolveAccent } from "@/components/funnel/accents";
import { PAGE_TEMPLATES } from "@/components/funnel/state";
import type { OfferBand, OfferCard, OfferDesign, OfferTint } from "./types";

export interface OfferTemplate { key: string; name: string; category: string; bg: string; light?: boolean }

/** Backgrounds made for the offer page. The default is the navy with a faint grid. */
export const OFFER_TEMPLATES: OfferTemplate[] = [
  { key: "offer-midnight", name: "Midnight", category: "Offer", bg: "#070B16" },
  { key: "offer-ink", name: "Ink", category: "Offer", bg: "#09090D" },
  { key: "offer-royal", name: "Royal", category: "Offer", bg: "linear-gradient(160deg, #0B1030 0%, #12163F 55%, #0A0D26 100%)" },
  { key: "offer-maroon", name: "Maroon", category: "Offer", bg: "linear-gradient(160deg, #1C0509 0%, #2A0A12 60%, #14040A 100%)" },
  { key: "offer-forest", name: "Forest", category: "Offer", bg: "linear-gradient(160deg, #04140C 0%, #072317 60%, #031009 100%)" },
  { key: "offer-light", name: "Light", category: "Offer", bg: "#F6F7FB", light: true },
];

export const DEFAULT_TEMPLATE_KEY = "offer-midnight";

export const OFFER_BANDS: { key: OfferBand; label: string }[] = [
  { key: "hero", label: "Top section" }, { key: "pricing", label: "Price section" }, { key: "founder", label: "Founder section" },
  { key: "calculator", label: "Calculator section" }, { key: "closing", label: "Closing section" }, { key: "final", label: "Payment section" },
];
export const OFFER_CARDS: { key: OfferCard; label: string }[] = [
  { key: "priceCard", label: "Price card" }, { key: "founderCard", label: "Founder card" }, { key: "calcCard", label: "Calculator card" },
  { key: "closingCard", label: "Closing card" }, { key: "finalCard", label: "Payment card" },
];

export const FONT_PRESETS: Record<OfferDesign["fontPreset"], { label: string; display: string; heading: string; mono: string }> = {
  "bold-condensed": { label: "Bold condensed", display: `var(--font-bebas, "Bebas Neue"), "Oswald", Impact, "Arial Narrow", sans-serif`, heading: `var(--font-grotesk, "Space Grotesk"), "Poppins", var(--font-sans, system-ui), sans-serif`, mono: `var(--font-jbmono, "JetBrains Mono"), ui-monospace, Menlo, Consolas, monospace` },
  modern: { label: "Modern", display: `var(--font-sans, system-ui), -apple-system, "Segoe UI", sans-serif`, heading: `var(--font-sans, system-ui), -apple-system, "Segoe UI", sans-serif`, mono: `ui-monospace, Menlo, Consolas, monospace` },
  classic: { label: "Classic", display: `var(--font-serif, Georgia), "Times New Roman", serif`, heading: `var(--font-serif, Georgia), "Times New Roman", serif`, mono: `ui-monospace, Menlo, Consolas, monospace` },
};

export function defaultDesign(): OfferDesign {
  return {
    templateKey: DEFAULT_TEMPLATE_KEY, accentColor: "#C6F432", secondAccent: "#FF6B35", thirdAccent: "#5EEAD4",
    headlineGradient: true, aurora: true, grid: true, stamps: true, marquee: true, bandBg: {}, cardBg: {}, fontPreset: "bold-condensed",
  };
}

/** A template by key: an Offer one, a Lead Magnet one, or the default when the key no longer exists. */
export function resolveOfferTemplate(key: string): OfferTemplate {
  const own = OFFER_TEMPLATES.find((t) => t.key === key);
  if (own) return own;
  const lm = PAGE_TEMPLATES.find((t) => t.key === key);
  return lm ? { key: lm.key, name: lm.name, category: lm.category, bg: lm.bg, light: lm.light } : OFFER_TEMPLATES[0];
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const accentOk = (v: unknown, fallback: string): string => {
  const s = typeof v === "string" ? v.trim() : "";
  if (HEX.test(s)) return s.toUpperCase();
  return ACCENTS.some((a) => a.key === s) ? s : fallback;
};
const tintOk = (v: unknown): OfferTint | null => {
  if (!v || typeof v !== "object") return null;
  const t = v as Record<string, unknown>;
  const color = typeof t.color === "string" && HEX.test(t.color.trim()) ? t.color.trim().toUpperCase() : "";
  const alpha = Number(t.alpha);
  return color && Number.isFinite(alpha) ? { color, alpha: Math.max(0, Math.min(1, alpha)) } : null;
};

/** Design from untrusted input: colours must be hex or a known accent, the template must exist, switches are booleans. */
export function cleanOfferDesign(raw: unknown): OfferDesign {
  const d = defaultDesign();
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const bool = (v: unknown, f: boolean) => (typeof v === "boolean" ? v : f);
  const bands: OfferDesign["bandBg"] = {};
  for (const { key } of OFFER_BANDS) { const t = tintOk((r.bandBg as Record<string, unknown> | undefined)?.[key]); if (t) bands[key] = t; }
  const cards: OfferDesign["cardBg"] = {};
  for (const { key } of OFFER_CARDS) { const t = tintOk((r.cardBg as Record<string, unknown> | undefined)?.[key]); if (t) cards[key] = t; }
  const tk = typeof r.templateKey === "string" ? r.templateKey : d.templateKey;
  return {
    templateKey: resolveOfferTemplate(tk).key,
    accentColor: accentOk(r.accentColor, d.accentColor), secondAccent: accentOk(r.secondAccent, d.secondAccent), thirdAccent: accentOk(r.thirdAccent, d.thirdAccent),
    headlineGradient: bool(r.headlineGradient, d.headlineGradient), aurora: bool(r.aurora, d.aurora), grid: bool(r.grid, d.grid), stamps: bool(r.stamps, d.stamps), marquee: bool(r.marquee, d.marquee),
    bandBg: bands, cardBg: cards,
    fontPreset: r.fontPreset === "modern" || r.fontPreset === "classic" || r.fontPreset === "bold-condensed" ? r.fontPreset : d.fontPreset,
  };
}

export const tintCss = (t: OfferTint): string => {
  const h = t.color.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${t.alpha})`;
};

/** The text colour that stays readable on an accent: a light accent gets dark text, a dark one gets white. */
export const onColor = (hex: string): string => (luminance(hex) > 0.45 ? "#0B1020" : "#FFFFFF");

/** The variables the page root sets. Sections read only these. */
export function offerCssVars(design: OfferDesign): Record<string, string> {
  const tpl = resolveOfferTemplate(design.templateKey);
  const light = tpl.light === true;
  const a1 = accentVarsFor(design.accentColor, light);
  const second = resolveAccent(design.secondAccent, light);
  const third = resolveAccent(design.thirdAccent, light);
  const fonts = FONT_PRESETS[design.fontPreset];
  return {
    ...a1,
    "--accent-2": second.hex, "--accent-2-light": second.light, "--on-accent-2": onColor(second.hex), "--accent-2-glow": second.glow,
    "--accent-3": third.hex, "--accent-3-light": third.light, "--on-accent-3": onColor(third.hex), "--accent-3-glow": third.glow,
    "--page-bg": tpl.bg,
    "--offer-text": light ? "#0F172A" : "#F8FAFC",
    "--offer-muted": light ? "#475569" : "#94A3B8",
    "--offer-faint": light ? "#64748B" : "#64748B",
    "--offer-card": light ? "rgba(255, 255, 255, 0.92)" : "rgba(15, 23, 42, 0.72)",
    "--offer-line": light ? "rgba(15, 23, 42, 0.12)" : "rgba(255, 255, 255, 0.10)",
    "--offer-grid": light ? "rgba(15, 23, 42, 0.05)" : "rgba(255, 255, 255, 0.035)",
    "--font-display": fonts.display, "--font-heading": fonts.heading, "--font-mono": fonts.mono,
  };
}

/** The background style of a band or card when the admin set a colour for it, else undefined (the page default shows). */
export function bandStyle(design: OfferDesign, band: OfferBand): { background: string } | undefined {
  const t = design.bandBg[band];
  return t ? { background: tintCss(t) } : undefined;
}
export function cardStyle(design: OfferDesign, card: OfferCard): { background: string } | undefined {
  const t = design.cardBg[card];
  return t ? { background: tintCss(t) } : undefined;
}
