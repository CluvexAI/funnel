/**
 * Accent registry for the lead-magnet Design tab. Accents are stored as hex so contrast
 * (text on accent) and the lighter / darker / glow variants can be computed.
 */

export interface AccentDef {
  key: string;
  label: string;
  /** Page accent (what buttons, badges and glows use). */
  hex: string;
  /** Colour of the picker swatch. */
  swatch: string;
  /** Text colour on accent-filled surfaces. */
  onAccent: string;
}

export const ACCENTS: AccentDef[] = [
  { key: "purple", label: "Purple", hex: "#8B5CF6", swatch: "#8B5CF6", onAccent: "#FFFFFF" },
  { key: "pink", label: "Pink", hex: "#EC4899", swatch: "#EC4899", onAccent: "#FFFFFF" },
  { key: "red", label: "Red", hex: "#F43F5E", swatch: "#F43F5E", onAccent: "#FFFFFF" },
  { key: "orange", label: "Orange", hex: "#F97316", swatch: "#F97316", onAccent: "#FFFFFF" },
  { key: "yellow", label: "Yellow", hex: "#EAB308", swatch: "#EAB308", onAccent: "#1A1033" },
  { key: "green", label: "Green", hex: "#10B981", swatch: "#10B981", onAccent: "#FFFFFF" },
  { key: "cyan", label: "Cyan", hex: "#06B6D4", swatch: "#06B6D4", onAccent: "#FFFFFF" },
  { key: "blue", label: "Blue", hex: "#3B82F6", swatch: "#3B82F6", onAccent: "#FFFFFF" },
  { key: "violet", label: "Violet", hex: "#A855F7", swatch: "#A855F7", onAccent: "#FFFFFF" },
  // Neutral is drawn dark; its page accent depends on the template brightness (see resolveAccent).
  { key: "neutral", label: "Neutral", hex: "#E4E4E7", swatch: "#111827", onAccent: "#18181B" },
];

/** Values saved by older versions of the Design tab. */
const LEGACY_KEYS: Record<string, string> = {
  "": "pink",
  "var(--accent)": "pink",
  "var(--violet-500)": "purple",
  "var(--red-500)": "red",
  "var(--orange-500)": "orange",
  "var(--yellow-500)": "yellow",
  "var(--green-500)": "green",
  "var(--teal-500)": "cyan",
  "var(--blue-500)": "blue",
  "var(--purple-500)": "violet",
  "var(--bg-panel)": "neutral",
};

function parseHex(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function toHex(rgb: [number, number, number]): string {
  return "#" + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("").toUpperCase();
}

function mixHex(a: string, b: string, pctOfB: number): string {
  const ra = parseHex(a);
  const rb = parseHex(b);
  if (!ra || !rb) return a;
  const t = pctOfB / 100;
  return toHex([ra[0] + (rb[0] - ra[0]) * t, ra[1] + (rb[1] - ra[1]) * t, ra[2] + (rb[2] - ra[2]) * t]);
}

/** WCAG relative luminance (0..1). */
export function luminance(hex: string): number {
  const rgb = parseHex(hex);
  if (!rgb) return 0;
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Key of the registry entry a saved value maps to ("custom" when it is none of them). */
export function accentKeyOf(value: string | undefined | null): string {
  const v = (value ?? "").trim();
  if (v === "neutral") return "neutral";
  if (v in LEGACY_KEYS) return LEGACY_KEYS[v];
  const hit = ACCENTS.find((a) => a.key !== "neutral" && a.hex.toLowerCase() === v.toLowerCase());
  return hit ? hit.key : "custom";
}

export interface ResolvedAccent {
  hex: string;
  onAccent: string;
  light: string;
  dark: string;
  glow: string;
}

/** Resolve a saved accent value to concrete colours. `lightTemplate` only matters for Neutral. */
export function resolveAccent(value: string | undefined | null, lightTemplate = false): ResolvedAccent {
  const key = accentKeyOf(value);
  let hex: string;
  let onAccent: string;
  if (key === "neutral") {
    hex = lightTemplate ? "#18181B" : "#E4E4E7";
    onAccent = lightTemplate ? "#FFFFFF" : "#18181B";
  } else if (key === "custom") {
    hex = parseHex((value ?? "").trim()) ? (value as string).trim() : "#EC4899";
    onAccent = luminance(hex) > 0.45 ? "#1A1033" : "#FFFFFF";
  } else {
    const def = ACCENTS.find((a) => a.key === key)!;
    hex = def.hex;
    onAccent = def.onAccent;
  }
  const rgb = parseHex(hex) ?? [236, 72, 153];
  return {
    hex,
    onAccent,
    light: mixHex(hex, "#FFFFFF", 18),
    dark: mixHex(hex, "#000000", 32),
    glow: `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.35)`,
  };
}

/** CSS variables set on the funnel root so everything (incl. the aurora overlay) follows the accent. */
export function accentVarsFor(value: string | undefined | null, lightTemplate = false): Record<string, string> {
  const a = resolveAccent(value, lightTemplate);
  const rgb = parseHex(a.hex) ?? [236, 72, 153];
  const isNeutral = accentKeyOf(value) === "neutral";
  // Variables that reference other variables resolve where they are DEFINED (:root), so the derived
  // ones must be re-declared here or glows, hover borders and focus rings stay the default pink.
  const rgba = (alpha: number) => `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
  const borderAccent = isNeutral ? (lightTemplate ? "rgba(15, 23, 42, 0.12)" : "rgba(255, 255, 255, 0.08)") : rgba(0.25);
  const borderFocus = isNeutral ? (lightTemplate ? "rgba(15, 23, 42, 0.35)" : "rgba(255, 255, 255, 0.2)") : rgba(0.6);
  return {
    "--accent": a.hex,
    "--accent-light": a.light,
    "--accent-dark": a.dark,
    "--accent-glow": a.glow,
    "--on-accent": a.onAccent,
    "--shadow-glow": `0 0 32px ${a.glow}`,
    "--shadow-button": `0 4px 20px ${a.glow}`,
    "--border-accent": borderAccent,
    "--border-focus": borderFocus,
  };
}
