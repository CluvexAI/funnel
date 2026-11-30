/**
 * Store template gallery (Store Studio → Appearance → TEMPLATE).
 *
 * A template is a complete store look: canvas gradient, default accent colour
 * and heading font family (Store Studio appearance plan §5.3). The gallery is
 * generated deterministically from curated colour families so each look stays
 * consistent between the studio preview and the public shop; the stored value
 * in `settings.branding.templateKey` is a template id.
 *
 * Layout contract: templates are pure data (css + hex + font key) — never free
 * user input — so they cannot inject CSS into the renderers.
 */

export interface StoreTemplate {
  id: string;
  name: string;
  /** Niche the look targets (used for filters + niche-aware Surprise me). */
  category:
    | "restaurant"
    | "cafe"
    | "boutique"
    | "grocery"
    | "salon"
    | "electronics"
    | "services";
  /** Canvas tone — drives the light/dark chrome flip of the preview. */
  tone: "light" | "dark";
  /** Default accent colour used when the owner has no custom accent. */
  primary: string;
  /** CSS background painted on the store canvas. */
  bg: string;
  /** Heading font family of the template (body always reads Inter). */
  font: "serif" | "sans";
  /** Short style badge shown under the template name. */
  badge: string;
}

/** Curated colour families: hue, accent, dark depths and pastel pair. */
interface TemplateFamily {
  key: string;
  label: string;
  accent: string;
  /** [faint, deep, abyss] depths for dark canvases. */
  dark: [string, string, string];
  /** [soft, mid] pastel pair for light canvases. */
  light: [string, string];
  category: StoreTemplate["category"];
  font: StoreTemplate["font"];
  badge: string;
}

const FAMILIES: TemplateFamily[] = [
  { key: "ember", label: "Ember", accent: "#F97316", dark: ["#3B1A0A", "#1F0F06", "#0B0B0E"], light: ["#FFF7ED", "#FFEDD5"], category: "restaurant", font: "serif", badge: "Wood-fired warmth" },
  { key: "gold", label: "Gold", accent: "#F59E0B", dark: ["#3A2508", "#1C1406", "#0C0C0F"], light: ["#FFFBEB", "#FDE68A"], category: "cafe", font: "serif", badge: "Golden patisserie" },
  { key: "lime", label: "Lime Grove", accent: "#84CC16", dark: ["#23300A", "#121A05", "#0A0C0A"], light: ["#F7FEE7", "#D9F99D"], category: "grocery", font: "sans", badge: "Fresh & zesty" },
  { key: "emerald", label: "Emerald", accent: "#10B981", dark: ["#0A2A1E", "#071711", "#0A0E0C"], light: ["#ECFDF5", "#A7F3D0"], category: "grocery", font: "serif", badge: "Garden organic" },
  { key: "teal", label: "Teal", accent: "#14B8A6", dark: ["#08282A", "#061618", "#0A0E10"], light: ["#F0FDFA", "#99F6E4"], category: "salon", font: "sans", badge: "Calm & clean" },
  { key: "ice", label: "Ice", accent: "#06B6D4", dark: ["#0A2836", "#06161F", "#0A0D10"], light: ["#ECFEFF", "#A5F3FC"], category: "electronics", font: "sans", badge: "Cool tech" },
  { key: "azure", label: "Azure", accent: "#3B82F6", dark: ["#0D1B33", "#08101F", "#0A0C12"], light: ["#EFF6FF", "#BFDBFE"], category: "services", font: "sans", badge: "Trust blue" },
  { key: "indigo", label: "Indigo", accent: "#6366F1", dark: ["#181A45", "#0D0F26", "#0B0A14"], light: ["#EEF2FF", "#C7D2FE"], category: "boutique", font: "sans", badge: "Indigo luxe" },
  { key: "iris", label: "Iris", accent: "#A855F7", dark: ["#24123F", "#140B22", "#0C0A14"], light: ["#FAF5FF", "#E9D5FF"], category: "salon", font: "sans", badge: "Violet beauty" },
  { key: "plum", label: "Plum", accent: "#C026D3", dark: ["#2A0E33", "#150A1B", "#0C0A12"], light: ["#FDF4FF", "#F5D0FE"], category: "boutique", font: "serif", badge: "Plum elegance" },
  { key: "rose", label: "Rose", accent: "#EC4899", dark: ["#3B0F22", "#1D0913", "#0D0B10"], light: ["#FDF2F8", "#FBCFE8"], category: "cafe", font: "serif", badge: "Rosé café" },
  { key: "coral", label: "Coral", accent: "#FB7185", dark: ["#38141B", "#1C0A10", "#0E0A0E"], light: ["#FFF1F5", "#FECDD3"], category: "restaurant", font: "sans", badge: "Coral bistro" },
  { key: "crimson", label: "Crimson", accent: "#E11D48", dark: ["#3A0E16", "#1C080D", "#0E0A10"], light: ["#FFF1F2", "#FECDD3"], category: "restaurant", font: "serif", badge: "Fine dining" },
  { key: "cocoa", label: "Cocoa", accent: "#B45309", dark: ["#2E1D0E", "#170E07", "#0C0B0E"], light: ["#FEF3C7", "#FCD9A8"], category: "cafe", font: "serif", badge: "Cocoa roast" },
  { key: "steel", label: "Steel", accent: "#94A3B8", dark: ["#232A38", "#111623", "#0A0C10"], light: ["#F8FAFC", "#E2E8F0"], category: "electronics", font: "sans", badge: "Steel minimal" },
];

/**
 * Dark canvas variants — three radial/linear recipes plus an accent-tinted
 * glow, so each family yields four distinct deep looks.
 */
const DARK_VARIANTS: {
  suffix: string;
  noun: string;
  make: (f: TemplateFamily) => string;
}[] = [
  {
    suffix: "aurora",
    noun: "Aurora",
    make: (f) =>
      `radial-gradient(ellipse at top right, ${f.dark[0]} 0%, ${f.dark[1]} 45%, ${f.dark[2]} 100%)`,
  },
  {
    suffix: "glow",
    noun: "Glow",
    make: (f) =>
      `radial-gradient(circle at 50% 0%, ${hexToRgba(f.accent, 0.28)} 0%, ${f.dark[1]} 52%, ${f.dark[2]} 100%)`,
  },
  {
    suffix: "duo",
    noun: "Duo",
    make: (f) =>
      `linear-gradient(150deg, ${f.dark[0]} 0%, ${f.dark[1]} 55%, ${f.dark[2]} 100%)`,
  },
  {
    suffix: "night",
    noun: "Night",
    make: (f) =>
      `radial-gradient(ellipse at top, ${f.dark[1]} 0%, transparent 55%), linear-gradient(180deg, ${f.dark[2]} 0%, #0A0A0F 100%)`,
  },
  {
    suffix: "grid",
    noun: "Grid",
    make: (f) =>
      [
        `repeating-linear-gradient(0deg, ${hexToRgba(f.accent, 0.12)} 0 1px, transparent 1px 22px)`,
        `repeating-linear-gradient(90deg, ${hexToRgba(f.accent, 0.12)} 0 1px, transparent 1px 22px)`,
        `linear-gradient(180deg, ${f.dark[1]} 0%, ${f.dark[2]} 100%)`,
      ].join(", "),
  },
  {
    suffix: "beams",
    noun: "Beams",
    make: (f) =>
      [
        `repeating-linear-gradient(115deg, ${hexToRgba(f.accent, 0.1)} 0 2px, transparent 2px 38px)`,
        `linear-gradient(150deg, ${f.dark[0]} 0%, ${f.dark[2]} 100%)`,
      ].join(", "),
  },
];

/** Light canvas variants — two flat pastel recipes plus a plaid texture. */
const LIGHT_VARIANTS: {
  suffix: string;
  noun: string;
  make: (f: TemplateFamily) => string;
}[] = [
  {
    suffix: "pastel",
    noun: "Pastel",
    make: (f) => `linear-gradient(165deg, ${f.light[0]} 0%, ${f.light[1]} 100%)`,
  },
  {
    suffix: "plaid",
    noun: "Plaid",
    make: (f) =>
      [
        `repeating-linear-gradient(0deg, ${hexToRgba(f.accent, 0.08)} 0 1px, transparent 1px 26px)`,
        `repeating-linear-gradient(90deg, ${hexToRgba(f.accent, 0.08)} 0 1px, transparent 1px 26px)`,
        `linear-gradient(160deg, ${f.light[0]} 0%, ${f.light[1]} 100%)`,
      ].join(", "),
  },
  {
    suffix: "halo",
    noun: "Halo",
    make: (f) =>
      `radial-gradient(circle at 50% 0%, #FFFFFF 0%, ${f.light[0]} 45%, ${f.light[1]} 100%)`,
  },
  {
    suffix: "dots",
    noun: "Dots",
    make: (f) =>
      [
        `radial-gradient(${hexToRgba(f.accent, 0.22)} 1.2px, transparent 1.7px) 0 0/16px 16px`,
        `linear-gradient(165deg, ${f.light[0]} 0%, ${f.light[1]} 100%)`,
      ].join(", "),
  },
];

function hexToRgba(hex: string, alpha: number): string {
  const n = parseInt(hex.replace("#", ""), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function buildTemplates(): StoreTemplate[] {
  const out: StoreTemplate[] = [];
  for (const f of FAMILIES) {
    for (const v of DARK_VARIANTS) {
      out.push({
        id: `${f.key}-${v.suffix}`,
        name: `${f.label} ${v.noun}`,
        category: f.category,
        tone: "dark",
        primary: f.accent,
        bg: v.make(f),
        font: f.font,
        badge: f.badge,
      });
    }
    for (const v of LIGHT_VARIANTS) {
      out.push({
        id: `${f.key}-${v.suffix}`,
        name: `${f.label} ${v.noun}`,
        category: f.category,
        tone: "light",
        primary: f.accent,
        bg: v.make(f),
        font: f.font,
        badge: `${f.badge} · light`,
      });
    }
  }
  return out;
}

/** The full gallery, in stable family order (dark variants then light ones). */
export const STORE_TEMPLATES: StoreTemplate[] = buildTemplates();

/** Resolve a stored template key; unknown keys fall back to Ember Aurora. */
export function storeTemplateById(key: string | null | undefined): StoreTemplate {
  return STORE_TEMPLATES.find((t) => t.id === key) ?? STORE_TEMPLATES[0];
}

export const STORE_TEMPLATE_CATEGORIES: {
  id: StoreTemplate["category"] | "all";
  label: string;
}[] = [
  { id: "all", label: "All" },
  { id: "restaurant", label: "Restaurant" },
  { id: "cafe", label: "Café" },
  { id: "boutique", label: "Boutique" },
  { id: "grocery", label: "Grocery" },
  { id: "salon", label: "Salon" },
  { id: "electronics", label: "Electronics" },
  { id: "services", label: "Services" },
];

/** Heading font stack matching app/layout.tsx's next/font tokens. */
export function storeHeadingFontStack(font: StoreTemplate["font"]): string {
  return font === "sans"
    ? 'var(--font-inter), "Inter", system-ui, sans-serif'
    : 'var(--font-playfair), "Playfair Display", Georgia, "Times New Roman", serif';
}
