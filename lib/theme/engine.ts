// The theme engine: one scheme + one accent (+ aurora) in, a flat set of CSS variables out, with the readability rules enforced here and not left
// to the admin. Pure code: the Branding screen runs it for the live preview and the server runs it on publish, so what is previewed is what is
// published. Colour maths is plain sRGB / HSL (no OKLCH) to keep it dependency-free.
//
// Rules (plan §3.3): body text >= 4.5:1; the accent as a UI colour >= 3:1 on the page and panels (>= 4.5:1 on light pages, where the engine uses a
// darkened "strong" shade); a near-black accent is swapped for a light grey on a dark page; the label on an accent button is white when white
// reads at >= 3:1 (bold labels, WCAG large text, which keeps today's white on pink), else near-black.

import { DEFAULT_ACCENT, type Scheme } from "./schemes";

export type Aurora = "off" | "subtle" | "normal";
export const AURORA_OPACITY: Record<Aurora, number> = { off: 0, subtle: 0.1, normal: 0.18 };

// ─── colour maths ───────────────────────────────────────────────────────────

export const safeHex = (v: unknown): string => (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim().toUpperCase() : "");

export const rgbOf = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
const toHex = (r: number, g: number, b: number): string => `#${[r, g, b].map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, "0")).join("")}`.toUpperCase();

/** Mixes `a` toward `b` by `t` (0 = a, 1 = b). */
export const mixHex = (a: string, b: string, t: number): string => {
  const [r1, g1, b1] = rgbOf(a);
  const [r2, g2, b2] = rgbOf(b);
  return toHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
};

const channel = (c: number): number => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
/** WCAG relative luminance. */
export const luminance = (hex: string): number => { const [r, g, b] = rgbOf(hex); return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b); };
/** WCAG contrast ratio, 1 to 21. */
export const contrast = (a: string, b: string): number => { const la = luminance(a); const lb = luminance(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };

const toHsl = (hex: string): [number, number, number] => {
  const [r0, g0, b0] = rgbOf(hex).map((c) => c / 255);
  const max = Math.max(r0, g0, b0); const min = Math.min(r0, g0, b0); const l = (max + min) / 2; const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r0 ? (g0 - b0) / d + (g0 < b0 ? 6 : 0) : max === g0 ? (b0 - r0) / d + 2 : (r0 - g0) / d + 4;
  return [h * 60, s, l];
};
const fromHsl = (h: number, s: number, l: number): string => {
  const hh = ((h % 360) + 360) % 360 / 360;
  if (s === 0) return toHex(l * 255, l * 255, l * 255);
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s; const p = 2 * l - q;
  const f = (t: number) => { const x = t < 0 ? t + 1 : t > 1 ? t - 1 : t; return x < 1 / 6 ? p + (q - p) * 6 * x : x < 1 / 2 ? q : x < 2 / 3 ? p + (q - p) * (2 / 3 - x) * 6 : p; };
  return toHex(f(hh + 1 / 3) * 255, f(hh) * 255, f(hh - 1 / 3) * 255);
};
const withLightness = (hex: string, l: number): string => { const [h, s] = toHsl(hex); return fromHsl(h, s, Math.max(0, Math.min(1, l))); };
const rgba = (hex: string, a: number): string => { const [r, g, b] = rgbOf(hex); return `rgba(${r},${g},${b},${a})`; };

// ─── the accent, fitted to the scheme ───────────────────────────────────────

export const NEAR_BLACK = "#0A0A0F";
const LIGHT_NEUTRAL = "#E4E4EA";

export interface FittedAccent { accent: string; adjusted: boolean; reason: string; ok: boolean }

/**
 * The accent as it will be used on this scheme. Dark pages: lightened until it reads at 3:1 on the panel (a near-black accent becomes a light
 * grey). Light pages: darkened until it reads at 4.5:1 on the panel. `ok` is false only when no shade can reach the target.
 */
export function fitAccent(accentHex: string, scheme: Scheme): FittedAccent {
  const wanted = safeHex(accentHex) || DEFAULT_ACCENT;
  const panel = scheme.panel;
  if (scheme.mode === "dark") {
    if (luminance(wanted) < 0.02) return { accent: LIGHT_NEUTRAL, adjusted: true, reason: "A near-black accent can't be seen on a dark page, so a light grey is used.", ok: true };
    let a = wanted; let n = 0;
    while (contrast(a, panel) < 3 && n++ < 40) a = withLightness(a, toHsl(a)[2] + 0.03);
    const ok = contrast(a, panel) >= 3;
    return { accent: a, adjusted: a !== wanted, reason: a !== wanted ? "Lightened so it can be seen on this dark page." : "", ok };
  }
  let a = wanted; let n = 0;
  while (contrast(a, panel) < 4.5 && n++ < 60) a = withLightness(a, toHsl(a)[2] - 0.02);
  const ok = contrast(a, panel) >= 4.5;
  return { accent: a, adjusted: a !== wanted, reason: a !== wanted ? "Darkened so buttons and links read well on this light page." : "", ok };
}

/** The label colour on an accent button: white when it reads at 3:1 (bold labels), else near-black. */
export const textOnAccent = (accent: string): string => (contrast("#FFFFFF", accent) >= 3 ? "#FFFFFF" : NEAR_BLACK);

// ─── building a theme ───────────────────────────────────────────────────────

export interface BuiltTheme {
  /** The CSS variables, ready to write into a rule. */
  tokens: Record<string, string>;
  mode: "dark" | "light";
  /** What the engine changed, for the "Adjusted for readability" note. */
  adjusted: string[];
  /** Every contrast the rules check, with the result. */
  report: { name: string; ratio: number; min: number; pass: boolean }[];
  accent: string;
}

/** Eight chart colours: the accent, then fixed hue steps around it. */
const chartColours = (accent: string, mode: "dark" | "light"): string[] => {
  const [h, s, l] = toHsl(accent);
  return [0, 45, 90, 135, 180, 225, 270, 315].map((d) => fromHsl(h + d, Math.max(0.55, Math.min(0.85, s)), mode === "dark" ? Math.max(0.55, l) : Math.min(0.45, l)));
};

export function buildTheme(scheme: Scheme, accentHex: string, aurora: Aurora = "off"): BuiltTheme {
  const fit = fitAccent(accentHex, scheme);
  const accent = fit.accent;
  const dark = scheme.mode === "dark";
  const text = scheme.text;
  const muted = (() => { const m = mixHex(scheme.text2, scheme.base, 0.2); return contrast(m, scheme.panel) >= 4.5 ? m : scheme.text2; })();
  const onAccent = textOnAccent(accent);
  const hover = dark ? mixHex(accent, "#FFFFFF", 0.14) : mixHex(accent, "#000000", 0.12);

  const tokens: Record<string, string> = {
    "--bg-base": scheme.base, "--bg-panel": scheme.panel, "--bg-elevated": scheme.elevated,
    "--bg-overlay": rgba(scheme.base, 0.82), "--bg-input": scheme.elevated, "--bg-hover": mixHex(scheme.panel, text, 0.07),
    "--border": scheme.border, "--border-strong": mixHex(scheme.border, text, 0.22), "--ring": accent,
    "--text-primary": text, "--text-secondary": scheme.text2, "--text-muted": muted, "--text-label": mixHex(text, scheme.text2, 0.3),
    "--text-disabled": mixHex(scheme.text2, scheme.base, 0.55), "--text-on-accent": onAccent,
    "--accent": accent, "--accent-strong": dark ? accent : accent, "--accent-light": dark ? mixHex(accent, "#FFFFFF", 0.22) : mixHex(accent, "#FFFFFF", 0.18),
    "--accent-dark": mixHex(accent, "#000000", 0.3), "--accent-hover": hover, "--accent-soft": mixHex(scheme.panel, accent, 0.12),
    "--accent-glow": rgba(accent, 0.35), "--border-accent": rgba(accent, 0.25), "--border-focus": rgba(accent, 0.6),
    "--success": "#22C55E", "--warning": "#EAB308", "--danger": "#EF4444", "--info": "#3B82F6",
    "--success-soft": rgba("#22C55E", 0.14), "--warning-soft": rgba("#EAB308", 0.14), "--danger-soft": rgba("#EF4444", 0.14), "--info-soft": rgba("#3B82F6", 0.14),
    "--shadow-card": dark ? "0 4px 24px rgba(0,0,0,0.45)" : "0 4px 20px rgba(20,20,40,0.08)",
    "--aurora-opacity": String(AURORA_OPACITY[aurora]),
    "--grid-line": scheme.grid ? rgba(scheme.border, 0.4) : "transparent",
  };
  chartColours(accent, scheme.mode).forEach((c, i) => { tokens[`--chart-${i + 1}`] = c; });

  const report = [
    { name: "Text on the page", ratio: contrast(text, scheme.base), min: 4.5 },
    { name: "Text on panels", ratio: contrast(text, scheme.panel), min: 4.5 },
    { name: "Secondary text on panels", ratio: contrast(scheme.text2, scheme.panel), min: 4.5 },
    { name: "Hint text on panels", ratio: contrast(muted, scheme.panel), min: 4.5 },
    { name: "Accent on panels", ratio: contrast(accent, scheme.panel), min: dark ? 3 : 4.5 },
    { name: "Accent on the page", ratio: contrast(accent, scheme.base), min: 3 },
    { name: "Button label on accent", ratio: contrast(onAccent, accent), min: 3 },
  ].map((r) => ({ ...r, pass: r.ratio >= r.min }));

  return { tokens, mode: scheme.mode, adjusted: fit.adjusted ? [fit.reason] : [], report, accent };
}

/** The rule body for a token map: `--a: b;--c: d;` with the colour-scheme hint. */
export const tokensCss = (b: BuiltTheme): string => `color-scheme:${b.mode};${Object.entries(b.tokens).map(([k, v]) => `${k}:${v}`).join(";")}`;

export interface ThemeInput {
  mode: "fixed" | "system";
  /** The scheme in Fixed mode. */
  scheme: Scheme;
  /** The pair in Follow-system mode. */
  dark: Scheme;
  light: Scheme;
  accent: string;
  aurora: Aurora;
}

/**
 * The CSS a page needs. `html:root` out-ranks the app's own `[data-accent]` rules. Fixed mode: one rule. Follow-system mode: the dark scheme,
 * the light scheme under the browser's light preference, and `data-theme` overrides for a person's own Light / Dark choice.
 */
export function themeCss(i: ThemeInput): { css: string; built: BuiltTheme[] } {
  const sel = "html:root[data-console-theme]";
  if (i.mode === "fixed") {
    const b = buildTheme(i.scheme, i.accent, i.aurora);
    return { css: `${sel}{${tokensCss(b)}}`, built: [b] };
  }
  const d = buildTheme(i.dark, i.accent, i.aurora);
  const l = buildTheme(i.light, i.accent, i.aurora);
  const css = [
    `${sel}{${tokensCss(d)}}`,
    `@media (prefers-color-scheme: light){${sel}:not([data-theme="dark"]){${tokensCss(l)}}}`,
    `${sel}[data-theme="light"]{${tokensCss(l)}}`,
    `${sel}[data-theme="dark"]{${tokensCss(d)}}`,
  ].join("\n");
  return { css, built: [d, l] };
}

/** A short stable fingerprint of a string (for ETags and "did it change"). */
export function checksum(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16).padStart(8, "0");
}
