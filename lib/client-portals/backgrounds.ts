/**
 * Store background presets (Store Studio → Appearance → BACKGROUND).
 *
 * The owner picks the store canvas independently of the accent color and the
 * template. Each preset knows whether it is light or dark so callers can flip
 * the preview chrome (headings, cards, chips) to keep text readable — a light
 * canvas gets dark text (Store Studio plan §5, Image 2).
 *
 * The stored value in `settings.branding.background` is one of:
 *   - "template"       → follow the selected template's own background
 *   - a preset id      → one of STORE_BACKGROUNDS
 *   - "custom:#RRGGBB" → an arbitrary solid color picked with the color input
 */

export interface StoreBackground {
  id: string;
  name: string;
  /** CSS background value (gradient or color) applied to the store canvas. */
  css: string;
  mode: "dark" | "light";
  /**
   * Optional @keyframes source for animated canvases (Store Studio ▸ Appearance
   * ▸ Background). Callers inject it once via a <style> tag; the `css` value
   * references it with `animation:`. Honours prefers-reduced-motion at the
   * injection site (see backgroundMotionCss()).
   */
  keyframes?: string;
  /**
   * Accent-aware canvases (Appearance ▸ Background "fx" looks): the same pattern painted in the store's accent colour.
   * `css` is this painted with FX_DEFAULT_ACCENT, for callers that don't know the accent.
   */
  cssFor?: (accent: string) => string;
}

export const FX_DEFAULT_ACCENT = "#8B5CF6";
const FX_BASE = "#0A0A12";

function rgba(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return `rgba(139,92,246,${alpha})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Lighten toward white — the second glow colour of the aurora. */
function lift(hex: string, amount: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return "#C4B5FD";
  const n = parseInt(m[1], 16);
  const mix = (c: number) => Math.round(c + (255 - c) * amount).toString(16).padStart(2, "0");
  return `#${mix((n >> 16) & 255)}${mix((n >> 8) & 255)}${mix(n & 255)}`.toUpperCase();
}

function fx(id: string, name: string, make: (accent: string) => string, keyframes?: string): StoreBackground {
  return { id, name, mode: "dark", css: make(FX_DEFAULT_ACCENT), cssFor: make, ...(keyframes ? { keyframes } : {}) };
}

/** Fallback for the public shop when nothing is chosen yet. */
export const DEFAULT_SHOP_BACKGROUND = "#0A0A0F";

/** Stored value meaning "use the selected template's background". */
export const TEMPLATE_BACKGROUND = "template";

export const STORE_BACKGROUNDS: StoreBackground[] = [
  // ── Dark canvases ────────────────────────────────────────────────────────
  { id: "midnight", name: "Midnight", mode: "dark", css: "radial-gradient(ellipse at top right, #17181F 0%, #0D0E14 45%, #0B0B0E 100%)" },
  { id: "warm", name: "Warm Charcoal", mode: "dark", css: "radial-gradient(ellipse at top right, #2A170F 0%, #160D08 40%, #0B0B0E 100%)" },
  { id: "navy", name: "Deep Navy", mode: "dark", css: "radial-gradient(ellipse at top right, #0F1C36 0%, #080F1D 40%, #0B0B0E 100%)" },
  { id: "royal", name: "Royal Purple", mode: "dark", css: "radial-gradient(ellipse at top right, #1F103A 0%, #100B1E 40%, #0B0B0E 100%)" },
  { id: "forest", name: "Forest", mode: "dark", css: "radial-gradient(ellipse at top right, #0F2A1E 0%, #081610 40%, #0B0B0E 100%)" },
  { id: "crimson", name: "Crimson Night", mode: "dark", css: "radial-gradient(ellipse at top right, #2A0F17 0%, #16080D 40%, #0B0B0E 100%)" },

  // ── Light canvases (text flips to dark — Image 2) ───────────────────────
  {
    id: "blush",
    name: "Blush Plaid",
    mode: "light",
    css: [
      "repeating-linear-gradient(0deg, rgba(219,39,119,0.08) 0 1px, transparent 1px 26px)",
      "repeating-linear-gradient(90deg, rgba(219,39,119,0.08) 0 1px, transparent 1px 26px)",
      "linear-gradient(160deg, #FDF2F8 0%, #FBCFE8 100%)",
    ].join(", "),
  },
  { id: "sky", name: "Sky", mode: "light", css: "linear-gradient(165deg, #E0F2FE 0%, #BAE6FD 100%)" },
  { id: "mint", name: "Mint", mode: "light", css: "linear-gradient(165deg, #D1FAE5 0%, #A7F3D0 100%)" },
  { id: "cream", name: "Cream", mode: "light", css: "linear-gradient(165deg, #FFFBEB 0%, #FDE68A 100%)" },
  { id: "lilac", name: "Lilac", mode: "light", css: "linear-gradient(165deg, #F5F3FF 0%, #E9D5FF 100%)" },
  { id: "paper", name: "Paper", mode: "light", css: "linear-gradient(180deg, #FFFFFF 0%, #F8FAFC 100%)" },

  // ── Pattern & animated canvases (Appearance ▸ Background) ─────────────────
  {
    id: "aurora-drift",
    name: "Aurora Drift",
    mode: "dark",
    css: "radial-gradient(ellipse at 15% 20%, rgba(99,102,241,0.35) 0%, transparent 55%) 0 0/160% 160%, radial-gradient(ellipse at 85% 15%, rgba(56,189,248,0.28) 0%, transparent 55%) 0 0/160% 160%, radial-gradient(ellipse at 50% 90%, rgba(236,72,153,0.25) 0%, transparent 60%) 0 0/160% 160%, #0A0B14",
    keyframes:
      "@keyframes auroraDrift { 0%,100% { background-position: 0% 0%, 100% 0%, 50% 100%; } 50% { background-position: 12% 8%, 88% 14%, 42% 88%; } }",
  },
  {
    id: "mesh",
    name: "Mesh",
    mode: "dark",
    css: "radial-gradient(at 20% 30%, rgba(139,92,246,0.30) 0%, transparent 50%) 0 0/150% 150%, radial-gradient(at 80% 20%, rgba(14,165,233,0.25) 0%, transparent 50%) 0 0/150% 150%, radial-gradient(at 55% 85%, rgba(244,114,182,0.22) 0%, transparent 55%) 0 0/150% 150%, #0B0C15",
    keyframes:
      "@keyframes meshFloat { 0%,100% { background-position: 0% 0%, 100% 0%, 50% 100%; } 50% { background-position: 8% 12%, 92% 8%, 55% 85%; } }",
  },
  {
    id: "dots",
    name: "Dots",
    mode: "dark",
    css: "radial-gradient(rgba(255,255,255,0.10) 1px, transparent 1.5px) 0 0/22px 22px, linear-gradient(180deg, #12131D 0%, #0A0B12 100%)",
  },
  {
    id: "stars",
    name: "Stars",
    mode: "dark",
    css: "radial-gradient(rgba(255,255,255,0.35) 1px, transparent 1.2px) 12px 18px/64px 64px, radial-gradient(rgba(255,255,255,0.18) 1px, transparent 1.2px) 40px 8px/48px 48px, linear-gradient(180deg, #0B1020 0%, #070A14 100%)",
    keyframes:
      "@keyframes starsTwinkle { 0%,100% { background-position: 12px 18px, 40px 8px, 0 0; } 50% { background-position: 18px 12px, 34px 14px, 0 0; } }",
  },
  {
    id: "waves",
    name: "Waves",
    mode: "dark",
    css: "repeating-linear-gradient(115deg, rgba(56,189,248,0.10) 0 14px, transparent 14px 34px), linear-gradient(180deg, #0C1222 0%, #080C16 100%)",
    keyframes:
      "@keyframes wavesSlide { 0% { background-position: 0 0, 0 0; } 100% { background-position: 140px 0, 0 0; } }",
  },
  {
    id: "sunset",
    name: "Sunset Glow",
    mode: "dark",
    css: "radial-gradient(ellipse at 50% 110%, rgba(249,115,22,0.35) 0%, transparent 60%), radial-gradient(ellipse at 20% -10%, rgba(236,72,153,0.25) 0%, transparent 55%), #0D0B12",
  },
  {
    id: "neon-grid",
    name: "Neon Grid",
    mode: "dark",
    css: "repeating-linear-gradient(0deg, rgba(34,211,238,0.12) 0 1px, transparent 1px 30px), repeating-linear-gradient(90deg, rgba(34,211,238,0.12) 0 1px, transparent 1px 30px), linear-gradient(180deg, #0A0F1A 0%, #070A12 100%)",
    keyframes:
      "@keyframes neonPulse { 0%,100% { opacity: 1; } 50% { opacity: 0.82; } }",
  },
  // ── Accent-aware animated looks (the Background grid in Appearance) ───────
  fx(
    "fx-aurora",
    "Aurora",
    (a) => `radial-gradient(ellipse at 20% 10%, ${rgba(a, 0.38)} 0%, transparent 55%) 0 0/170% 170%, radial-gradient(ellipse at 85% 20%, ${rgba(lift(a, 0.35), 0.28)} 0%, transparent 55%) 0 0/170% 170%, ${FX_BASE}`,
    "@keyframes fxAurora { 0%,100% { background-position: 0% 0%; } 50% { background-position: 14% 10%; } }",
  ),
  fx(
    "fx-glow",
    "Glow",
    (a) => `radial-gradient(circle at 50% 0%, ${rgba(a, 0.34)} 0%, transparent 58%) 0 0/140% 140%, ${FX_BASE}`,
    "@keyframes fxGlow { 0%,100% { background-position: 0% 0%; } 50% { background-position: 0% 12%; } }",
  ),
  fx(
    "fx-rays",
    "Rays",
    (a) => `repeating-conic-gradient(from 160deg at 50% -8%, ${rgba(a, 0.16)} 0deg 3deg, transparent 3deg 11deg), radial-gradient(ellipse at 50% -10%, ${rgba(a, 0.35)} 0%, transparent 60%), ${FX_BASE}`,
  ),
  fx(
    "fx-grid",
    "Grid",
    (a) => `repeating-linear-gradient(0deg, ${rgba(a, 0.16)} 0 1px, transparent 1px 28px), repeating-linear-gradient(90deg, ${rgba(a, 0.16)} 0 1px, transparent 1px 28px), ${FX_BASE}`,
    "@keyframes fxGrid { 0% { background-position: 0 0, 0 0; } 100% { background-position: 0 28px, 28px 0; } }",
  ),
  fx(
    "fx-beams",
    "Beams",
    (a) => `repeating-linear-gradient(115deg, ${rgba(a, 0.14)} 0 2px, transparent 2px 40px), ${FX_BASE}`,
    "@keyframes fxBeams { 0% { background-position: 0 0; } 100% { background-position: 160px 0; } }",
  ),
  fx(
    "fx-stripes",
    "Stripes",
    (a) => `repeating-linear-gradient(135deg, ${rgba(a, 0.16)} 0 46px, transparent 46px 120px), ${FX_BASE}`,
    "@keyframes fxStripes { 0% { background-position: 0 0; } 100% { background-position: 340px 0; } }",
  ),
  fx(
    "fx-spotlight",
    "Spotlight",
    (a) => `radial-gradient(ellipse at 50% 18%, ${rgba(a, 0.4)} 0%, transparent 52%) 0 0/130% 130%, ${FX_BASE}`,
    "@keyframes fxSpot { 0%,100% { background-position: 0% 0%; } 50% { background-position: 10% 6%; } }",
  ),
  fx(
    "fx-orbit",
    "Orbit",
    (a) => `radial-gradient(circle at 50% 50%, ${rgba(a, 0.16)} 0%, transparent 38%), repeating-radial-gradient(circle at 50% 50%, transparent 0 46px, ${rgba(a, 0.14)} 46px 47px), ${FX_BASE}`,
  ),
  fx(
    "fx-mandala",
    "Mandala",
    (a) => `repeating-conic-gradient(from 0deg at 50% 50%, ${rgba(a, 0.2)} 0deg 5deg, transparent 5deg 15deg), radial-gradient(circle at 50% 50%, transparent 0 22%, ${FX_BASE} 72%), ${FX_BASE}`,
  ),
  fx(
    "fx-blockprint",
    "Block Print",
    (a) => `linear-gradient(45deg, ${rgba(a, 0.14)} 25%, transparent 25%) 0 0/30px 30px, linear-gradient(-45deg, ${rgba(a, 0.14)} 25%, transparent 25%) 0 0/30px 30px, radial-gradient(${rgba(a, 0.2)} 2px, transparent 2.5px) 15px 15px/30px 30px, ${FX_BASE}`,
  ),
  fx(
    "fx-vintage",
    "Vintage",
    (a) => `radial-gradient(${rgba(a, 0.2)} 0.9px, transparent 1.3px) 0 0/7px 7px, radial-gradient(ellipse at 50% 40%, ${rgba(a, 0.14)} 0%, transparent 62%), ${FX_BASE}`,
  ),
  fx(
    "fx-weave",
    "Weave",
    (a) => `repeating-linear-gradient(0deg, ${rgba(a, 0.2)} 0 2px, transparent 2px 9px), repeating-linear-gradient(90deg, ${rgba(a, 0.2)} 0 2px, transparent 2px 9px), ${FX_BASE}`,
  ),
  {
    id: "silk",
    name: "Silk",
    mode: "dark",
    css: "linear-gradient(125deg, rgba(99,102,241,0.18) 0%, transparent 35%) 0 0/160% 160%, linear-gradient(235deg, rgba(236,72,153,0.16) 0%, transparent 40%) 0 0/160% 160%, linear-gradient(180deg, #10111C 0%, #0A0B13 100%)",
    keyframes:
      "@keyframes silkSheen { 0%,100% { background-position: 0% 0%, 100% 0%, 0 0; } 50% { background-position: 18% 12%, 82% 8%, 0 0; } }",
  },
];

/**
 * All @keyframes used by animated backgrounds, wrapped in a reduced-motion
 * guard. Inject once inside the store surface (preview or public shop).
 */
export function backgroundMotionCss(): string {
  const defs = STORE_BACKGROUNDS.filter((b) => b.keyframes)
    .map((b) => b.keyframes)
    .join("\n");
  return `${defs}\n@media (prefers-reduced-motion: reduce) { [data-store-bg] { animation: none !important; } }`;
}

/** Animation shorthand for animated canvases (set alongside `background: css`). */
const BACKGROUND_ANIMATIONS: Record<string, string> = {
  "aurora-drift": "auroraDrift 22s ease-in-out infinite",
  mesh: "meshFloat 26s ease-in-out infinite",
  stars: "starsTwinkle 6s ease-in-out infinite",
  waves: "wavesSlide 18s linear infinite",
  "neon-grid": "neonPulse 5s ease-in-out infinite",
  silk: "silkSheen 20s ease-in-out infinite",
  "fx-aurora": "fxAurora 24s ease-in-out infinite",
  "fx-glow": "fxGlow 9s ease-in-out infinite",
  "fx-grid": "fxGrid 14s linear infinite",
  "fx-beams": "fxBeams 26s linear infinite",
  "fx-stripes": "fxStripes 40s linear infinite",
  "fx-spotlight": "fxSpot 14s ease-in-out infinite",
};

export function backgroundAnimation(id: string): string | undefined {
  return BACKGROUND_ANIMATIONS[id];
}

/** Relative-luminance check (sRGB) — above 0.45 a solid color reads as light. */
export function isLightColor(hex: string): boolean {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const luminance =
    0.2126 * lin((n >> 16) & 0xff) +
    0.7152 * lin((n >> 8) & 0xff) +
    0.0722 * lin(n & 0xff);
  return luminance > 0.45;
}

/** Prefix used for owner-picked solid colors: `custom:#RRGGBB`. */
export const CUSTOM_BACKGROUND_PREFIX = "custom:";

export function makeCustomBackground(hex: string): string {
  const normalized = hex.trim().startsWith("#") ? hex.trim() : `#${hex.trim()}`;
  return `${CUSTOM_BACKGROUND_PREFIX}${normalized}`;
}

/**
 * Resolve a stored background value to the CSS to paint and its light/dark mode.
 * Unknown or missing values fall back to `fallbackCss` (dark).
 */
export function resolveStoreBackground(
  value: string | null | undefined,
  fallbackCss: string = DEFAULT_SHOP_BACKGROUND,
  /** The store's accent: accent-aware looks (Aurora, Rays, Grid…) are painted in it. */
  accent?: string,
): { css: string; mode: "dark" | "light" } {
  if (!value || value === TEMPLATE_BACKGROUND) {
    return { css: fallbackCss, mode: "dark" };
  }
  const preset = STORE_BACKGROUNDS.find((b) => b.id === value);
  if (preset) return { css: preset.cssFor ? preset.cssFor(accent ?? FX_DEFAULT_ACCENT) : preset.css, mode: preset.mode };

  if (value.startsWith(CUSTOM_BACKGROUND_PREFIX)) {
    const hex = value.slice(CUSTOM_BACKGROUND_PREFIX.length);
    return { css: hex, mode: isLightColor(hex) ? "light" : "dark" };
  }
  // Legacy/unknown id — never paint garbage.
  return { css: fallbackCss, mode: "dark" };
}
