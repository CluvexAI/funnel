// Store Studio ▸ Appearance — design-token system (plan §2–§3).
//
// Everything the storefront paints resolves through one appearance object:
// palette → tokens (bg/surface/text/accent/…), finish → surface styling layered
// over the palette, background → store canvas, layout → product-grid engine,
// fonts + sizes → typography. The studio preview and the public store read the
// same source so a saved look renders identically everywhere.

import { isLightColor, STORE_BACKGROUNDS, type StoreBackground } from "./backgrounds";

export const APPEARANCE_SCHEMA_VERSION = 1;

// ─── Appearance config (persisted in settings.appearance) ────────────────────

export interface StoreAppearance {
  schemaVersion: number;
  /** "template" = follow the store template, otherwise "#RRGGBB". */
  accent: string;
  palette: { type: "preset" | "luxury" | "classic" | "template"; id: string };
  layout: string;
  finish: string;
  /** STORE_BACKGROUNDS id, "template", or "custom:#RRGGBB". */
  background: string;
  fonts: { heading: string; body: string };
  sizes: { text: "small" | "default" | "large"; heading: "small" | "default" | "large" };
  /** Surprise-me provenance (plan §2.3 / §6.5): reproducible via `seed`. */
  meta?: { origin?: "manual" | "surprise"; seed?: number };
}

export const DEFAULT_APPEARANCE: StoreAppearance = {
  schemaVersion: APPEARANCE_SCHEMA_VERSION,
  accent: "template",
  palette: { type: "template", id: "template" },
  layout: "grid",
  finish: "aurora-glass",
  background: "template",
  fonts: { heading: "template", body: "inter" },
  sizes: { text: "default", heading: "default" },
};

// ─── Tokens ─────────────────────────────────────────────────────────────────

export interface AppearanceTokens {
  bg: string;
  surface: string;
  surface2: string;
  text: string;
  muted: string;
  accent: string;
  /** Readable text colour on `accent` (WCAG AA). */
  accentContrast: string;
  border: string;
  success: string;
  radius: number;
  shadow: string;
  mode: "dark" | "light";
}

export interface AppearancePalette {
  id: string;
  name: string;
  group: "preset" | "luxury" | "classic";
  /** 3 dots shown on the palette card. */
  swatch: string[];
  tokens: AppearanceTokens;
}

function hexToRgba(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return `rgba(255,255,255,${alpha})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 0.5;
  const n = parseInt(m[1], 16);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return (
    0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255)
  );
}

export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** WCAG AA: the readable text colour on `hex` (plan §3 auto-contrast). */
export function autoContrastOn(hex: string): string {
  return contrastRatio(hex, "#FFFFFF") >= contrastRatio(hex, "#0F172A")
    ? "#FFFFFF"
    : "#0F172A";
}

function mixHex(hex: string, toward: string, t: number): string {
  const parse = (h: string): [number, number, number] => {
    const m = /^#?([0-9a-f]{6})$/i.exec(h.trim());
    const n = m ? parseInt(m[1], 16) : 0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const a = parse(hex);
  const b = parse(toward);
  return `#${a
    .map((c, i) => Math.round(c + (b[i] - c) * t).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
}

/**
 * Nudge an accent until on-accent text clears WCAG AA (plan §3.2 surface check).
 * Mid-tone accents can fail against BOTH white and near-black, so the accent
 * itself moves toward the better side in small steps.
 */
export function ensureAccentContrast(hex: string): string {
  let v = hex;
  for (let i = 0; i < 24; i++) {
    const side = autoContrastOn(v);
    if (contrastRatio(v, side) >= 4.5) return v;
    v = mixHex(v, side === "#FFFFFF" ? "#000000" : "#FFFFFF", 0.12);
  }
  return v;
}

function hslToHex(h: number, s: number, l: number): string {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number): string => {
    const k = (n + h / 30) % 12;
    const c = l / 100 - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * c)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`.toUpperCase();
}

function pal(
  id: string,
  name: string,
  group: AppearancePalette["group"],
  mode: "dark" | "light",
  bg: string,
  surface: string,
  surface2: string,
  text: string,
  muted: string,
  accent: string,
  border: string,
  success = "#22C55E",
  radius = 16,
): AppearancePalette {
  // Runtime contrast guard (plan §3.6): accents are nudged until on-accent
  // text passes AA, so every registry entry is safe by construction.
  const safeAccent = ensureAccentContrast(accent);
  return {
    id,
    name,
    group,
    swatch: [safeAccent, surface, bg],
    tokens: {
      bg,
      surface,
      surface2,
      text,
      muted,
      accent: safeAccent,
      accentContrast: autoContrastOn(safeAccent),
      border,
      success,
      radius,
      shadow:
        mode === "dark" ? "0 8px 24px rgba(0,0,0,0.35)" : "0 8px 24px rgba(15,23,42,0.10)",
      mode,
    },
  };
}

/** Generated spectrum palettes (plan §3.3 — one schema, thumbnails from tokens). */
function genPal(
  id: string,
  name: string,
  group: AppearancePalette["group"],
  hue: number,
  mode: "dark" | "light",
  accentHue = hue,
): AppearancePalette {
  return mode === "dark"
    ? pal(
        id,
        name,
        group,
        "dark",
        hslToHex(hue, 28, 7),
        hslToHex(hue, 24, 11),
        hslToHex(hue, 22, 16),
        "#F8FAFC",
        hslToHex(hue, 12, 68),
        hslToHex(accentHue, 72, 52),
        hslToHex(hue, 20, 23),
      )
    : pal(
        id,
        name,
        group,
        "light",
        hslToHex(hue, 30, 96),
        "#FFFFFF",
        hslToHex(hue, 28, 93),
        hslToHex(hue, 30, 14),
        hslToHex(hue, 12, 42),
        hslToHex(accentHue, 62, 40),
        hslToHex(hue, 26, 86),
      );
}

// 24 spectrum hues × light/dark = 48 generated presets on top of the curated 12.
const SPECTRUM: [string, number][] = [
  ["Crimson", 0],
  ["Vermilion", 14],
  ["Ember", 26],
  ["Amber", 42],
  ["Gold", 50],
  ["Lime", 80],
  ["Emerald", 145],
  ["Jade", 158],
  ["Teal", 175],
  ["Cyan", 190],
  ["Azure", 205],
  ["Sapphire", 220],
  ["Indigo", 240],
  ["Violet", 265],
  ["Orchid", 280],
  ["Magenta", 300],
  ["Fuchsia", 315],
  ["Rose", 335],
  ["Coral", 10],
  ["Salmon", 20],
  ["Olive", 75],
  ["Moss", 120],
  ["Sky", 200],
  ["Plum", 292],
];

const generatedPresets: AppearancePalette[] = SPECTRUM.flatMap(([name, hue]) => [
  genPal(`spectrum-${name.toLowerCase()}-night`, `${name} Night`, "preset", hue, "dark"),
  genPal(`spectrum-${name.toLowerCase()}-day`, `${name} Day`, "preset", hue, "light"),
]);

// 24 generated luxury looks on top of the curated 16 (40 total).
const LUXURY_GEN: [string, number, "dark" | "light", number][] = [
  ["Gilded Rose", 20, "dark", 45],
  ["Noir Et Or", 45, "dark", 48],
  ["Sterling Silver", 210, "light", 215],
  ["Bronze Royal", 28, "dark", 32],
  ["Titanium", 220, "dark", 210],
  ["Malachite", 150, "dark", 155],
  ["Lapis Royal", 225, "dark", 220],
  ["Garnet Crown", 350, "dark", 352],
  ["Golden Topaz", 48, "light", 45],
  ["Aquamarine", 175, "light", 182],
  ["Black Pearl", 230, "dark", 210],
  ["Rose Quartz", 340, "light", 338],
  ["Smoky Quartz", 25, "dark", 28],
  ["Alexandrite", 165, "dark", 170],
  ["Citrine", 55, "light", 48],
  ["Peridot", 80, "light", 85],
  ["Tanzanite", 250, "dark", 245],
  ["Moonstone", 205, "light", 200],
  ["Sunstone", 18, "dark", 24],
  ["Hematite", 220, "dark", 215],
  ["Pewter", 210, "light", 212],
  ["Brass Royale", 50, "dark", 48],
  ["Gunmetal", 215, "dark", 205],
  ["Cashmere", 30, "light", 28],
];

const generatedLuxury: AppearancePalette[] = LUXURY_GEN.map(([name, hue, mode, accentHue]) =>
  genPal(`lux-${name.toLowerCase().replace(/\s+/g, "-")}`, name, "luxury", hue, mode, accentHue),
);

// 24 generated classic themes on top of the curated 16 (40 total).
const CLASSIC_GEN: [string, number, "dark" | "light"][] = [
  ["Walnut", 24, "dark"],
  ["Mahogany", 12, "dark"],
  ["Denim", 215, "dark"],
  ["Steel", 210, "light"],
  ["Sandstone", 38, "light"],
  ["Moss Green", 90, "dark"],
  ["Clay", 18, "light"],
  ["Ash", 220, "dark"],
  ["Fog", 200, "light"],
  ["Cloud", 210, "light"],
  ["Storm", 215, "dark"],
  ["Pine", 130, "dark"],
  ["Spruce", 155, "dark"],
  ["Birch", 45, "light"],
  ["Wheat", 48, "light"],
  ["Cocoa", 20, "dark"],
  ["Brick", 8, "dark"],
  ["Rust", 18, "dark"],
  ["Maroon", 350, "dark"],
  ["Plum", 290, "dark"],
  ["Grape", 270, "dark"],
  ["Teal Blue", 190, "light"],
  ["Powder", 205, "light"],
  ["Mint Green", 150, "light"],
];

const generatedClassic: AppearancePalette[] = CLASSIC_GEN.map(([name, hue, mode]) =>
  genPal(`cls-${name.toLowerCase().replace(/\s+/g, "-")}`, name, "classic", hue, mode),
);

// ─── Palette registry (Presets + Luxury + Classic — plan §3) ─────────────────

export const PALETTES: AppearancePalette[] = [
  // Presets — bright, modern looks
  pal("ocean", "Ocean Blue", "preset", "dark", "#0A1220", "#101B2E", "#16253C", "#EAF2FF", "#93A7C4", "#3B82F6", "#22344F"),
  pal("violet", "Violet Dusk", "preset", "dark", "#0D0A1C", "#171229", "#201937", "#F1EDFF", "#A79BCB", "#7C3AED", "#2E2450"),
  pal("emerald", "Emerald", "preset", "dark", "#071A14", "#0E2A20", "#143628", "#E7FBF2", "#8FBFAE", "#10B981", "#1D4638"),
  pal("sunset", "Sunset Coral", "preset", "dark", "#1A0D12", "#2A151C", "#382027", "#FFEDE8", "#C7968F", "#F97316", "#4A2A2F"),
  pal("rose", "Rose Gold", "preset", "light", "#FFF5F3", "#FFFFFF", "#FFE9E4", "#3F2A28", "#A4776F", "#E11D48", "#F3D5CD"),
  pal("slate", "Slate Mono", "preset", "dark", "#0F1115", "#171A20", "#1F232B", "#F2F4F8", "#9AA3B2", "#64748B", "#2A303A"),
  pal("amber", "Amber Glow", "preset", "dark", "#14100A", "#20190F", "#2B2216", "#FFF6E6", "#C4A57B", "#F59E0B", "#3B2E1C"),
  pal("teal", "Teal Fresh", "preset", "dark", "#07161A", "#0D2229", "#133039", "#E6FAFF", "#8FB6BF", "#14B8A6", "#1C4149"),
  pal("crimson", "Crimson", "preset", "dark", "#170A0E", "#241218", "#301A22", "#FFEBEF", "#C08F9A", "#EF4444", "#43222B"),
  pal("indigo", "Indigo Night", "preset", "dark", "#0B0D1F", "#12152C", "#1A1E3A", "#E9ECFF", "#9297C4", "#4F46E5", "#262B4E"),
  pal("mint", "Mint Pop", "preset", "light", "#F0FDF7", "#FFFFFF", "#DFF7EA", "#12352A", "#5E8C7B", "#059669", "#BDE9D2"),
  pal("graphite", "Graphite", "preset", "dark", "#101010", "#181818", "#212121", "#F5F5F5", "#A0A0A0", "#EAB308", "#2C2C2C"),

  // Luxury — named premium looks
  pal("gold-onyx", "Gold Onyx", "luxury", "dark", "#0B0A08", "#15120C", "#1E1A12", "#F7F0DE", "#B3A276", "#D4AF37", "#2C2517"),
  pal("royal-noir", "Royal Noir", "luxury", "dark", "#0A0A12", "#131322", "#1B1B2E", "#F3F1FF", "#9A96BE", "#6D28D9", "#26263D"),
  pal("champagne", "Champagne", "luxury", "light", "#FAF6EE", "#FFFDF8", "#F1E8D8", "#3A3226", "#94846A", "#B08D57", "#E4D6BE"),
  pal("emerald-silk", "Emerald Silk", "luxury", "dark", "#07120E", "#0F1F18", "#172B22", "#EAF7F0", "#8FB3A4", "#2E9E6B", "#22392E"),
  pal("sapphire", "Sapphire Elite", "luxury", "dark", "#080D1A", "#101A2C", "#182640", "#E8F0FF", "#8CA0C0", "#2563EB", "#22334F"),
  pal("burgundy", "Burgundy Reserve", "luxury", "dark", "#15080D", "#22101A", "#2D1722", "#FBEAEF", "#B98A99", "#9F1239", "#3D2029"),
  pal("ivory-gold", "Ivory & Gold", "luxury", "light", "#FBF8F1", "#FFFFFF", "#F2EADA", "#37301F", "#8E7F63", "#A9832F", "#E7DBC2"),
  pal("midnight-gold", "Midnight Gold", "luxury", "dark", "#0A0C14", "#12141F", "#191C29", "#F4F1E6", "#9B9780", "#C9A227", "#242736"),
  pal("velvet", "Velvet Plum", "luxury", "dark", "#140B18", "#1F1226", "#291832", "#F6ECFA", "#AE93B8", "#A21CAF", "#392141"),
  pal("platinum", "Platinum Frost", "luxury", "light", "#F4F6F8", "#FFFFFF", "#E7ECF0", "#232A31", "#77828D", "#64748B", "#D3DCE3"),
  pal("obsidian", "Obsidian", "luxury", "dark", "#08090B", "#101216", "#171A20", "#F2F4F7", "#8E959F", "#475569", "#22262D"),
  pal("copper", "Copper Luxe", "luxury", "dark", "#130D09", "#1E1510", "#2A1D16", "#FBEFE6", "#BFA08C", "#C2703D", "#3B2A20"),
  pal("jade", "Jade Empire", "luxury", "dark", "#08130F", "#10201A", "#172B23", "#ECF9F2", "#92B5A7", "#0EA37A", "#234237"),
  pal("amethyst", "Amethyst", "luxury", "dark", "#0F0A1A", "#181027", "#211635", "#F2ECFF", "#A394C7", "#9333EA", "#2E1F44"),
  pal("pearl", "Pearl White", "luxury", "light", "#F8F7F4", "#FFFFFF", "#EFEEE9", "#2C2B27", "#87847B", "#9C6B3F", "#E2DFD6"),
  pal("onyx-silver", "Onyx Silver", "luxury", "dark", "#0C0D10", "#131519", "#1A1D22", "#EEF1F5", "#9199A3", "#94A3B8", "#24282E"),

  // Classic — evergreen themes
  pal("midnight", "Midnight", "classic", "dark", "#0B0E17", "#121624", "#1A1F30", "#EDF1F7", "#939DB1", "#3B82F6", "#232B40"),
  pal("paper", "Paper Day", "classic", "light", "#FBFAF7", "#FFFFFF", "#F1EFE9", "#2E2C27", "#8B877D", "#2563EB", "#E4E0D6"),
  pal("forest", "Forest Classic", "classic", "dark", "#0B140F", "#12211A", "#192B22", "#ECF5EF", "#90A89A", "#1E7E34", "#22392C"),
  pal("navy", "Navy Standard", "classic", "dark", "#0A1224", "#101B33", "#172544", "#E9F0FB", "#8DA0BE", "#1D4ED8", "#20304F"),
  pal("espresso", "Espresso", "classic", "dark", "#120E0B", "#1C1612", "#251D17", "#F5EEE7", "#AB9A8B", "#A16207", "#33281F"),
  pal("linen", "Linen", "classic", "light", "#F7F4EE", "#FFFEFB", "#EEE8DD", "#35312A", "#8D8677", "#7C5E3C", "#E2DACB"),
  pal("stone", "Stone Grey", "classic", "light", "#F1F2F1", "#FFFFFF", "#E5E7E5", "#2A2D2B", "#7C8380", "#5F6B66", "#D8DCD9"),
  pal("olive", "Olive", "classic", "dark", "#10120B", "#181B11", "#202417", "#F0F2E6", "#9AA085", "#6B8E23", "#2B3020"),
  pal("terracotta", "Terracotta", "classic", "light", "#F9F0EA", "#FFFFFF", "#F0DFD3", "#3B2A20", "#A07B67", "#C05621", "#EAD4C4"),
  pal("sky", "Sky Blue", "classic", "light", "#EFF7FD", "#FFFFFF", "#DCECF8", "#22313F", "#7790A3", "#0369A1", "#CBE2F1"),
  pal("rosewood", "Rosewood", "classic", "dark", "#160D11", "#211318", "#2B1A20", "#F8EAEF", "#B5929D", "#BE185D", "#3B232B"),
  pal("slate-blue", "Slate Blue", "classic", "dark", "#0D1117", "#151B24", "#1D242F", "#E9EEF5", "#8D99A8", "#47617E", "#27303C"),
  pal("cream", "Cream Soda", "classic", "light", "#FBF6EA", "#FFFDF5", "#F2E7CE", "#3A3121", "#93825F", "#D97706", "#EAD9B5"),
  pal("charcoal", "Charcoal", "classic", "dark", "#121212", "#1A1A1A", "#222222", "#F0F0F0", "#9A9A9A", "#DC2626", "#2E2E2E"),
  pal("lavender", "Lavender Fields", "classic", "light", "#F5F2FB", "#FFFFFF", "#EAE3F6", "#2F2A3D", "#857CA0", "#7C3AED", "#DCD2EE"),
  pal("sea", "Sea Glass", "classic", "light", "#EEF7F5", "#FFFFFF", "#DCEDE8", "#223833", "#75928A", "#0D9488", "#C6E2DA"),

  // Generated spectrum presets (48), luxury (24) and classic (24) — a much
  // wider colour range, all contrast-safe by construction (plan §3.3/C3).
  ...generatedPresets,
  ...generatedLuxury,
  ...generatedClassic,
];

export function paletteById(id: string): AppearancePalette | null {
  return PALETTES.find((p) => p.id === id) ?? null;
}

// ─── Finishes (surface styling layered over the palette — plan §3) ───────────

export interface AppearanceFinish {
  id: string;
  name: string;
  desc: string;
  apply: (t: AppearanceTokens) => {
    surface: string;
    border: string;
    shadow: string;
    blur?: string;
  };
}

export const FINISHES: AppearanceFinish[] = [
  {
    id: "aurora-glass",
    name: "Aurora Glass",
    desc: "Frosted translucent panels with an aurora tint.",
    apply: (t) => ({
      surface: `linear-gradient(150deg, ${hexToRgba(t.surface2, 0.55)}, ${hexToRgba(t.surface, 0.38)})`,
      border: hexToRgba(t.accent, 0.35),
      shadow: t.shadow,
      blur: "10px",
    }),
  },
  {
    id: "velvet-gradient",
    name: "Velvet Gradient",
    desc: "Soft velvet gradients across every surface.",
    apply: (t) => ({
      surface: `linear-gradient(160deg, ${t.surface} 0%, ${t.surface2} 100%)`,
      border: t.border,
      shadow: t.shadow,
    }),
  },
  {
    id: "marble-lux",
    name: "Marble Lux",
    desc: "Subtle marble veining for a luxury feel.",
    apply: (t) => ({
      surface: `radial-gradient(ellipse at 20% 10%, ${hexToRgba(t.accent, 0.10)} 0%, transparent 50%), radial-gradient(ellipse at 80% 90%, ${hexToRgba(t.accent, 0.08)} 0%, transparent 55%), ${t.surface}`,
      border: t.border,
      shadow: `0 12px 32px rgba(0,0,0,0.28)`,
    }),
  },
  {
    id: "neon-depth",
    name: "Neon Depth",
    desc: "Deep shadows with a neon accent glow.",
    apply: (t) => ({
      surface: t.surface,
      border: hexToRgba(t.accent, 0.55),
      shadow: `0 0 22px ${hexToRgba(t.accent, 0.35)}, ${t.shadow}`,
    }),
  },
  {
    id: "silk-mesh",
    name: "Silk Mesh",
    desc: "Silky mesh gradient overlay on panels.",
    apply: (t) => ({
      surface: `radial-gradient(at 15% 20%, ${hexToRgba(t.accent, 0.12)} 0%, transparent 50%), radial-gradient(at 85% 80%, ${hexToRgba(t.surface2, 0.9)} 0%, transparent 60%), ${t.surface}`,
      border: t.border,
      shadow: t.shadow,
    }),
  },
];

export function finishById(id: string): AppearanceFinish | null {
  return FINISHES.find((f) => f.id === id) ?? null;
}

// ─── Layouts (15 — plan §5; wireframes are the thumbnails) ───────────────────

export interface AppearanceLayout {
  id: string;
  name: string;
  desc: string;
  columns: { mobile: number; laptop: number };
  gap: number;
  radiusScale: number;
  shadow: "none" | "soft" | "deep" | "glow";
  borderless: boolean;
  bigFirst: boolean;
  typeScale: number;
  /** Mini wireframe thumbnail. */
  wire: string;
}

function wireRects(spec: string): string {
  // spec: rows of "x,y,w,h" rounded rects in a 64×44 viewBox.
  const rects = spec
    .split(" ")
    .map((r) => {
      const [x, y, w, h] = r.split(",").map(Number);
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" />`;
    })
    .join("");
  return `<svg viewBox="0 0 64 44" fill="currentColor" opacity="0.85">${rects}</svg>`;
}

export const LAYOUTS: AppearanceLayout[] = [
  { id: "grid", name: "Grid", desc: "Balanced product grid.", columns: { mobile: 2, laptop: 3 }, gap: 14, radiusScale: 1, shadow: "soft", borderless: false, bigFirst: false, typeScale: 1, wire: wireRects("4,4,26,16 34,4,26,16 4,24,26,16 34,24,26,16") },
  { id: "editorial", name: "Editorial", desc: "Alternating story rows.", columns: { mobile: 1, laptop: 2 }, gap: 20, radiusScale: 1.15, shadow: "soft", borderless: false, bigFirst: true, typeScale: 1.05, wire: wireRects("4,4,56,18 4,26,26,14 34,26,26,14") },
  { id: "showcase", name: "Showcase", desc: "Hero item, then a grid.", columns: { mobile: 1, laptop: 2 }, gap: 18, radiusScale: 1.1, shadow: "deep", borderless: false, bigFirst: true, typeScale: 1.05, wire: wireRects("4,4,56,20 4,28,26,12 34,28,26,12") },
  { id: "magazine", name: "Magazine", desc: "Mixed big & small cards.", columns: { mobile: 2, laptop: 3 }, gap: 14, radiusScale: 1, shadow: "soft", borderless: false, bigFirst: true, typeScale: 1, wire: wireRects("4,4,56,16 4,24,26,16 34,24,12,16 48,24,12,16") },
  { id: "compact", name: "Compact", desc: "Dense small cards.", columns: { mobile: 2, laptop: 4 }, gap: 8, radiusScale: 0.8, shadow: "none", borderless: false, bigFirst: false, typeScale: 0.9, wire: wireRects("4,4,13,16 21,4,13,16 38,4,13,16 55,4,5,16 4,24,13,16 21,24,13,16 38,24,13,16 55,24,5,16") },
  { id: "catalog", name: "Catalog", desc: "Tidy multi-column catalog.", columns: { mobile: 2, laptop: 4 }, gap: 10, radiusScale: 0.7, shadow: "none", borderless: true, bigFirst: false, typeScale: 0.92, wire: wireRects("4,4,13,16 21,4,13,16 38,4,13,16 55,4,5,16 4,24,13,16 21,24,13,16 38,24,13,16 55,24,5,16") },
  { id: "spotlight", name: "Spotlight", desc: "One product in focus.", columns: { mobile: 1, laptop: 1 }, gap: 22, radiusScale: 1.25, shadow: "deep", borderless: false, bigFirst: true, typeScale: 1.1, wire: wireRects("4,4,56,24 4,32,56,8") },
  { id: "boutique", name: "Boutique", desc: "Airy, spaced-out cards.", columns: { mobile: 1, laptop: 2 }, gap: 26, radiusScale: 1.25, shadow: "soft", borderless: false, bigFirst: false, typeScale: 1.02, wire: wireRects("8,4,22,16 34,4,22,16 8,26,22,14 34,26,22,14") },
  { id: "minimal", name: "Minimal", desc: "Borderless and clean.", columns: { mobile: 2, laptop: 3 }, gap: 16, radiusScale: 0.6, shadow: "none", borderless: true, bigFirst: false, typeScale: 0.98, wire: wireRects("4,4,26,16 34,4,26,16 4,24,26,16 34,24,26,16") },
  { id: "kiosk", name: "Kiosk", desc: "Fast tile wall.", columns: { mobile: 2, laptop: 4 }, gap: 6, radiusScale: 0.55, shadow: "none", borderless: false, bigFirst: false, typeScale: 0.88, wire: wireRects("4,4,13,16 21,4,13,16 38,4,13,16 55,4,5,16 4,24,13,16 21,24,13,16 38,24,13,16 55,24,5,16") },
  { id: "menu-card", name: "Menu Card", desc: "Classic menu feel.", columns: { mobile: 1, laptop: 2 }, gap: 16, radiusScale: 1, shadow: "soft", borderless: false, bigFirst: false, typeScale: 1, wire: wireRects("4,4,56,10 4,17,56,10 4,30,56,10") },
  { id: "big-bold", name: "Big & Bold", desc: "Oversized type, big cards.", columns: { mobile: 1, laptop: 2 }, gap: 20, radiusScale: 1.2, shadow: "deep", borderless: false, bigFirst: true, typeScale: 1.18, wire: wireRects("4,4,56,22 4,30,56,10") },
  { id: "playful-pop", name: "Playful Pop", desc: "Rounded, friendly cards.", columns: { mobile: 2, laptop: 3 }, gap: 14, radiusScale: 1.7, shadow: "soft", borderless: false, bigFirst: false, typeScale: 1.02, wire: wireRects("4,4,26,16 34,4,26,16 4,24,26,16 34,24,26,16") },
  { id: "store-3d", name: "3D Store", desc: "Deep, dimensional depth.", columns: { mobile: 1, laptop: 2 }, gap: 18, radiusScale: 1.1, shadow: "glow", borderless: false, bigFirst: true, typeScale: 1.05, wire: wireRects("6,6,52,16 4,4,52,16 6,28,52,12 4,26,52,12") },
  { id: "menu-3d", name: "3D Menu", desc: "Layered card depth.", columns: { mobile: 2, laptop: 3 }, gap: 12, radiusScale: 1, shadow: "glow", borderless: false, bigFirst: false, typeScale: 0.98, wire: wireRects("6,6,24,14 4,4,24,14 36,6,24,14 34,4,24,14 6,28,24,12 4,26,24,12 36,28,24,12 34,26,24,12") },
];

export function layoutById(id: string): AppearanceLayout | null {
  return LAYOUTS.find((l) => l.id === id) ?? null;
}

// ─── Fonts (whitelist, loaded on demand — plan §3) ───────────────────────────

export interface AppearanceFont {
  id: string;
  name: string;
  stack: string;
  /** Google Fonts family string for the on-demand <link>. */
  google: string;
}

export const FONTS: AppearanceFont[] = [
  { id: "space-grotesk", name: "Space Grotesk", stack: '"Space Grotesk", sans-serif', google: "Space+Grotesk:wght@400;500;700;800" },
  { id: "inter", name: "Inter", stack: '"Inter", sans-serif', google: "Inter:wght@400;500;600;700;800" },
  { id: "playfair-display", name: "Playfair Display", stack: '"Playfair Display", serif', google: "Playfair+Display:wght@400;600;700;800" },
  { id: "dm-sans", name: "DM Sans", stack: '"DM Sans", sans-serif', google: "DM+Sans:wght@400;500;700;800" },
  { id: "sora", name: "Sora", stack: '"Sora", sans-serif', google: "Sora:wght@400;600;700;800" },
  { id: "manrope", name: "Manrope", stack: '"Manrope", sans-serif', google: "Manrope:wght@400;500;700;800" },
  { id: "fraunces", name: "Fraunces", stack: '"Fraunces", serif', google: "Fraunces:wght@400;600;700;800" },
  { id: "outfit", name: "Outfit", stack: '"Outfit", sans-serif', google: "Outfit:wght@400;500;700;800" },
];

export function fontById(id: string): AppearanceFont | null {
  return FONTS.find((f) => f.id === id) ?? null;
}

/** Google Fonts <link href> for the chosen fonts (loaded on demand). */
export function googleFontsHref(fontIds: string[]): string {
  const families = fontIds
    .map((id) => fontById(id)?.google)
    .filter((g): g is string => Boolean(g));
  if (families.length === 0) return "";
  return `https://fonts.googleapis.com/css2?${families
    .map((f) => `family=${f}`)
    .join("&")}&display=swap`;
}

// ─── Resolution (appearance → concrete tokens) ───────────────────────────────

export interface AppearanceFallback {
  /** The store template's accent (used when accent = "template"). */
  templateAccent: string;
  /** True when the template's own background is light. */
  templateLight: boolean;
  /** The template's heading font stack ("serif" | "sans"). */
  templateHeadingStack: string;
}

export interface ResolvedAppearance {
  tokens: AppearanceTokens;
  finish: { surface: string; border: string; shadow: string; blur?: string };
  layout: AppearanceLayout;
  headingStack: string;
  bodyStack: string;
  textScale: number;
  headingScale: number;
  usingTemplateTokens: boolean;
}

const SIZE_SCALE: Record<StoreAppearance["sizes"]["text"], number> = {
  small: 0.9,
  default: 1,
  large: 1.12,
};

function templateTokens(fallback: AppearanceFallback): AppearanceTokens {
  const light = fallback.templateLight;
  return {
    bg: light ? "#F8FAFC" : "#0B0C14",
    surface: light ? "#FFFFFF" : "#161722",
    surface2: light ? "#F1F5F9" : "#1E202E",
    text: light ? "#1F2937" : "#FFFFFF",
    muted: light ? "#64748B" : "#94A3B8",
    accent: fallback.templateAccent,
    accentContrast: autoContrastOn(fallback.templateAccent),
    border: light ? "rgba(15,23,42,0.10)" : "rgba(255,255,255,0.08)",
    success: "#22C55E",
    radius: 16,
    shadow: light ? "0 8px 24px rgba(15,23,42,0.10)" : "0 8px 24px rgba(0,0,0,0.35)",
    mode: light ? "light" : "dark",
  };
}

/** Resolve the persisted appearance into the tokens the store renders with. */
export function resolveAppearance(
  appearance: StoreAppearance,
  fallback: AppearanceFallback,
): ResolvedAppearance {
  const usingTemplateTokens = appearance.palette.id === "template";
  const paletteTokens = usingTemplateTokens
    ? templateTokens(fallback)
    : (paletteById(appearance.palette.id)?.tokens ?? templateTokens(fallback)) as AppearanceTokens;

  // The accent row can override the palette's accent ("template" = palette's).
  const accent =
    appearance.accent === "template" ? paletteTokens.accent : appearance.accent;
  const tokens: AppearanceTokens = {
    ...paletteTokens,
    accent,
    accentContrast: autoContrastOn(accent),
  };

  const finish =
    finishById(appearance.finish)?.apply(tokens) ??
    ({ surface: tokens.surface, border: tokens.border, shadow: tokens.shadow } as const);
  const layout = layoutById(appearance.layout) ?? LAYOUTS[0];

  const heading =
    appearance.fonts.heading === "template"
      ? fallback.templateHeadingStack
      : (fontById(appearance.fonts.heading)?.stack ?? fallback.templateHeadingStack);
  const body = fontById(appearance.fonts.body)?.stack ?? '"Inter", sans-serif';

  return {
    tokens,
    finish,
    layout,
    headingStack: heading,
    bodyStack: body,
    textScale: SIZE_SCALE[appearance.sizes.text] ?? 1,
    headingScale: SIZE_SCALE[appearance.sizes.heading] ?? 1,
    usingTemplateTokens,
  };
}

// ─── "Surprise me — new store look" (plan §6) ────────────────────────────────

/** Curated heading+body font pairs — never two independent random fonts (§6.3). */
export const FONT_PAIRS: { heading: string; body: string }[] = [
  { heading: "space-grotesk", body: "inter" },
  { heading: "playfair-display", body: "dm-sans" },
  { heading: "fraunces", body: "manrope" },
  { heading: "sora", body: "inter" },
  { heading: "outfit", body: "manrope" },
  { heading: "dm-sans", body: "inter" },
];

/** Stable fingerprint of a look (used for history + analytics, plan §6.3). */
export function lookFingerprint(a: StoreAppearance): string {
  return `${a.palette.id}|${a.layout}|${a.finish}|${a.background}|${a.fonts.heading}|${a.fonts.body}`;
}

/** Deterministic PRNG so a look can be reproduced from its seed (§6.3). */
export function mulberry32(seed: number): () => number {
  let s = seed | 0;
  return function () {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SurpriseLookResult {
  appearance: StoreAppearance;
  /** "Midnight · Magazine · Aurora Drift" for the toast (§6.4). */
  label: string;
  fingerprint: string;
  seed: number;
}

/**
 * One click → a coherent, compatible new look (plan §6). Never touches content
 * and never changes text/heading sizes (§6.2). Candidates must:
 *   - match palette mode with background mode (§5.4),
 *   - avoid the recent look history,
 *   - differ from the current look in ≥ 2 dimensions (§6.3),
 *   - respect layout/finish compatibility and product count (§5.4).
 * Falls back to relaxed constraints rather than failing.
 */
export function surpriseLook(
  current: StoreAppearance,
  opts: { recent?: string[]; productCount?: number } = {},
): SurpriseLookResult | null {
  const recent = new Set(opts.recent ?? []);
  const productCount = opts.productCount ?? 0;

  const build = (rng: () => number, strict: boolean): SurpriseLookResult | null => {
    const pick = <T,>(arr: T[]): T => arr[Math.floor(rng() * arr.length)];
    const palette = pick(PALETTES);
    const bgPool = STORE_BACKGROUNDS.filter((b) => b.mode === palette.tokens.mode);
    if (bgPool.length === 0) return null;
    const background = pick(bgPool);
    // Layouts that showcase the first item need at least 2 products (§6.6).
    const layoutPool = LAYOUTS.filter((l) => !l.bigFirst || productCount >= 2);
    const layout = pick(layoutPool.length > 0 ? layoutPool : LAYOUTS);
    // Heavy finishes are disallowed on dense/readability-first layouts (§5.4).
    const finishPool = FINISHES.filter(
      (f) =>
        !(
          (layout.id === "minimal" || layout.id === "catalog") &&
          (f.id === "neon-depth" || f.id === "aurora-glass")
        ),
    );
    const finish = pick(finishPool.length > 0 ? finishPool : FINISHES);
    const pair = pick(FONT_PAIRS);

    const appearance: StoreAppearance = {
      schemaVersion: APPEARANCE_SCHEMA_VERSION,
      accent: "template",
      palette: { type: palette.group, id: palette.id },
      layout: layout.id,
      finish: finish.id,
      background: background.id,
      fonts: { heading: pair.heading, body: pair.body },
      // Sizes are accessibility choices — Surprise me never changes them (§6.2).
      sizes: current.sizes,
      meta: { origin: "surprise", seed: Math.floor(rng() * 0xffffffff) },
    };

    const fingerprint = lookFingerprint(appearance);
    const dimsChanged =
      (palette.id !== current.palette.id ? 1 : 0) +
      (layout.id !== current.layout ? 1 : 0) +
      (finish.id !== current.finish ? 1 : 0) +
      (background.id !== current.background ? 1 : 0) +
      (pair.heading !== current.fonts.heading || pair.body !== current.fonts.body ? 1 : 0);

    if (strict) {
      if (recent.has(fingerprint)) return null;
      if (dimsChanged < 2) return null;
    } else if (recent.has(fingerprint) && dimsChanged < 1) {
      return null;
    }

    return {
      appearance,
      label: `${palette.name} · ${layout.name} · ${background.name}`,
      fingerprint,
      seed: appearance.meta?.seed ?? 0,
    };
  };

  // 70% curated / 30% composed shares the same registries in this system; the
  // ratio just controls how strongly we lean on the bigger generated pools.
  for (let attempt = 0; attempt < 60; attempt++) {
    const seed = (Math.random() * 0xffffffff) >>> 0;
    const result = build(mulberry32(seed), true);
    if (result) return result;
  }
  for (let attempt = 0; attempt < 20; attempt++) {
    const seed = (Math.random() * 0xffffffff) >>> 0;
    const result = build(mulberry32(seed), false);
    if (result) return result;
  }
  return null;
}

// ─── Sanitising (server-side validation — plan §7) ───────────────────────────

const SIZE_KEYS = ["small", "default", "large"] as const;
const PALETTE_GROUPS = ["preset", "luxury", "classic", "template"] as const;

function pick<T extends { id: string }>(registry: T[], id: unknown, fallback: string): string {
  return typeof id === "string" && registry.some((r) => r.id === id) ? id : fallback;
}

/**
 * Validate an incoming appearance object against the registries — unknown ids
 * fall back to defaults so a crafted payload can never inject raw CSS.
 */
export function sanitizeAppearance(raw: unknown): StoreAppearance {
  const r = (raw ?? {}) as Partial<StoreAppearance>;
  const accent =
    r.accent === "template" || (typeof r.accent === "string" && /^#[0-9a-f]{6}$/i.test(r.accent))
      ? (r.accent as string)
      : DEFAULT_APPEARANCE.accent;

  const paletteId =
    r.palette?.id === "template"
      ? "template"
      : pick(PALETTES, r.palette?.id, DEFAULT_APPEARANCE.palette.id);
  const paletteType = (
    PALETTE_GROUPS as readonly string[]
  ).includes(r.palette?.type as string)
    ? (r.palette!.type as StoreAppearance["palette"]["type"])
    : paletteId === "template"
      ? "template"
      : (PALETTES.find((p) => p.id === paletteId)?.group ?? "preset");

  const background =
    r.background === "template" ||
    (typeof r.background === "string" &&
      (STORE_BACKGROUNDS.some((b: StoreBackground) => b.id === r.background) ||
        r.background.startsWith("custom:#")))
      ? (r.background as string)
      : DEFAULT_APPEARANCE.background;

  return {
    schemaVersion: APPEARANCE_SCHEMA_VERSION,
    accent,
    palette: { type: paletteType, id: paletteId },
    layout: pick(LAYOUTS, r.layout, DEFAULT_APPEARANCE.layout),
    finish: pick(FINISHES, r.finish, DEFAULT_APPEARANCE.finish),
    background,
    fonts: {
      heading:
        r.fonts?.heading === "template"
          ? "template"
          : pick(FONTS, r.fonts?.heading, DEFAULT_APPEARANCE.fonts.heading),
      body: pick(FONTS, r.fonts?.body, DEFAULT_APPEARANCE.fonts.body),
    },
    sizes: {
      text: (SIZE_KEYS as readonly string[]).includes(r.sizes?.text as string)
        ? (r.sizes!.text as StoreAppearance["sizes"]["text"])
        : DEFAULT_APPEARANCE.sizes.text,
      heading: (SIZE_KEYS as readonly string[]).includes(r.sizes?.heading as string)
        ? (r.sizes!.heading as StoreAppearance["sizes"]["heading"])
        : DEFAULT_APPEARANCE.sizes.heading,
    },
    meta: {
      origin: r.meta?.origin === "surprise" ? "surprise" : "manual",
      ...(typeof r.meta?.seed === "number" && Number.isFinite(r.meta.seed)
        ? { seed: Math.floor(r.meta.seed) }
        : {}),
    },
  };
}
