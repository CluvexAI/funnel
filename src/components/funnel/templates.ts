/**
 * Generated page-template catalog for the lead-magnet Design tab. Pure CSS backgrounds
 * (no images / network). Templates marked `accentAware` reference var(--accent-glow) /
 * var(--accent), which the funnel root sets from the chosen accent.
 */
import type { PageTemplate } from "./state";

interface Base {
  n: string;
  c: string;
  light?: boolean;
}

const DARK_BASES: Base[] = [
  { n: "Ink", c: "#0b0b12" },
  { n: "Midnight", c: "#0f1629" },
  { n: "Plum", c: "#170d22" },
  { n: "Forest", c: "#06160e" },
  { n: "Ocean", c: "#06161f" },
  { n: "Wine", c: "#1a0a10" },
  { n: "Slate", c: "#12141c" },
  { n: "Cocoa", c: "#1a1008" },
];

const LIGHT_BASES: Base[] = [
  { n: "Snow", c: "#ffffff", light: true },
  { n: "Cloud", c: "#f1f5f9", light: true },
  { n: "Cream", c: "#fdf6e3", light: true },
  { n: "Blush", c: "#fdf2f8", light: true },
  { n: "Mint", c: "#ecfdf5", light: true },
  { n: "Sky", c: "#e0f2fe", light: true },
];

const out: PageTemplate[] = [];
const add = (t: PageTemplate) => out.push(t);

// ─── Solids (10) ──────────────────────────────────────────────────────────────
DARK_BASES.slice(0, 5).forEach((b) => add({ key: `gen-solid-${b.n.toLowerCase()}`, name: `${b.n} solid`, category: "solid", bg: b.c }));
LIGHT_BASES.slice(1, 6).forEach((b) => add({ key: `gen-solid-${b.n.toLowerCase()}`, name: `${b.n} solid`, category: "solid", bg: b.c, light: true }));

// ─── Linear gradients (35) ────────────────────────────────────────────────────
const LIGHT_GRADIENTS: Array<[string, string, string]> = [
  ["Sunrise", "#fde68a", "#fecaca"], ["Lilac mist", "#e9d5ff", "#fbcfe8"], ["Seafoam", "#a7f3d0", "#bae6fd"], ["Peach fizz", "#fed7aa", "#fecdd3"],
  ["Lemon ice", "#fef9c3", "#d9f99d"], ["Powder", "#dbeafe", "#ede9fe"], ["Rose milk", "#ffe4e6", "#fef3c7"], ["Aqua pearl", "#cffafe", "#f0fdf4"],
  ["Orchid", "#f5d0fe", "#e0e7ff"], ["Apricot", "#ffedd5", "#fce7f3"], ["Sage", "#d1fae5", "#fef9c3"], ["Ice", "#e0f2fe", "#f1f5f9"],
  ["Candy", "#fbcfe8", "#c7d2fe"], ["Butter", "#fef3c7", "#ffe4e6"], ["Pistachio", "#ecfccb", "#cffafe"], ["Haze", "#ede9fe", "#fae8ff"],
];
LIGHT_GRADIENTS.forEach(([n, a, b], i) =>
  add({ key: `gen-grad-light-${i + 1}`, name: n, category: "gradient", bg: `linear-gradient(135deg, ${a}, ${b})`, light: true }),
);
const DARK_GRADIENTS: Array<[string, string, string]> = [
  ["Nightfall", "#0f172a", "#312e81"], ["Eclipse", "#09090b", "#3b0764"], ["Deep sea", "#042f2e", "#1e3a8a"], ["Ember", "#1c0a05", "#7c2d12"],
  ["Mulberry", "#2a0a1f", "#701a75"], ["Pine", "#052e16", "#134e4a"], ["Steel", "#0f172a", "#334155"], ["Burgundy", "#2b0a14", "#881337"],
  ["Indigo ink", "#1e1b4b", "#0c4a6e"], ["Graphite", "#18181b", "#3f3f46"], ["Dusk", "#1e1b4b", "#831843"], ["Cobalt", "#0b1b4a", "#1d4ed8"],
  ["Moss", "#0a1f12", "#365314"], ["Violet haze", "#1a1033", "#5b21b6"],
];
DARK_GRADIENTS.forEach(([n, a, b], i) =>
  add({ key: `gen-grad-dark-${i + 1}`, name: n, category: "gradient", bg: `linear-gradient(135deg, ${a}, ${b})` }),
);
const VIVID_GRADIENTS: Array<[string, string, string, boolean]> = [
  ["Sunset", "#f97316", "#ec4899", false], ["Aqua", "#06b6d4", "#3b82f6", false], ["Lime pop", "#a3e635", "#22d3ee", true],
  ["Magenta", "#d946ef", "#6366f1", false], ["Tangerine", "#fb923c", "#facc15", true],
];
VIVID_GRADIENTS.forEach(([n, a, b, l], i) =>
  add({ key: `gen-grad-vivid-${i + 1}`, name: n, category: "gradient", bg: `linear-gradient(135deg, ${a}, ${b})`, ...(l ? { light: true } : {}) }),
);

// ─── Radial / spotlight glows — accent-aware (20) ─────────────────────────────
const GLOW_SPOTS: Array<[string, string]> = [
  ["Top spot", "ellipse 80% 55% at 50% 0%"],
  ["Corner glow", "ellipse 70% 60% at 100% 0%"],
  ["Left glow", "ellipse 60% 70% at 0% 20%"],
  ["Rising glow", "ellipse 90% 50% at 50% 100%"],
];
DARK_BASES.slice(0, 5).forEach((b) => {
  GLOW_SPOTS.forEach(([n, spot]) =>
    add({
      key: `gen-glow-${b.n.toLowerCase()}-${n.toLowerCase().replace(/\s+/g, "-")}`,
      name: `${b.n} ${n.toLowerCase()}`,
      category: "radial",
      bg: `radial-gradient(${spot}, var(--accent-glow), transparent 70%), ${b.c}`,
      accentAware: true,
    }),
  );
});

// ─── Grid / graph paper (12) ──────────────────────────────────────────────────
DARK_BASES.slice(0, 8).forEach((b, i) => {
  const line = "rgba(255,255,255,0.06)";
  add({
    key: `gen-grid-dark-${i + 1}`,
    name: `${b.n} grid`,
    category: "textured",
    bg: `linear-gradient(${line} 1px, transparent 1px) 0 0 / 28px 28px, linear-gradient(90deg, ${line} 1px, transparent 1px) 0 0 / 28px 28px, ${b.c}`,
  });
});
LIGHT_BASES.slice(0, 4).forEach((b, i) => {
  const line = "rgba(15,23,42,0.07)";
  add({
    key: `gen-grid-light-${i + 1}`,
    name: `${b.n} graph paper`,
    category: "textured",
    bg: `linear-gradient(${line} 1px, transparent 1px) 0 0 / 26px 26px, linear-gradient(90deg, ${line} 1px, transparent 1px) 0 0 / 26px 26px, ${b.c}`,
    light: true,
  });
});

// ─── Dots (12) ────────────────────────────────────────────────────────────────
DARK_BASES.slice(0, 6).forEach((b, i) =>
  add({
    key: `gen-dots-dark-${i + 1}`,
    name: `${b.n} dots`,
    category: "textured",
    bg: `radial-gradient(rgba(255,255,255,0.12) 1.2px, transparent 1.4px) 0 0 / 22px 22px, ${b.c}`,
  }),
);
LIGHT_BASES.slice(0, 6).forEach((b, i) =>
  add({
    key: `gen-dots-light-${i + 1}`,
    name: `${b.n} dots`,
    category: "textured",
    bg: `radial-gradient(rgba(15,23,42,0.12) 1.2px, transparent 1.4px) 0 0 / 22px 22px, ${b.c}`,
    light: true,
  }),
);

// ─── Diagonal stripes / streaks (8) ───────────────────────────────────────────
DARK_BASES.slice(0, 5).forEach((b, i) =>
  add({
    key: `gen-stripes-dark-${i + 1}`,
    name: `${b.n} stripes`,
    category: "textured",
    bg: `repeating-linear-gradient(135deg, rgba(255,255,255,0.045) 0 2px, transparent 2px 16px), ${b.c}`,
  }),
);
LIGHT_BASES.slice(1, 4).forEach((b, i) =>
  add({
    key: `gen-stripes-light-${i + 1}`,
    name: `${b.n} stripes`,
    category: "textured",
    bg: `repeating-linear-gradient(135deg, rgba(15,23,42,0.045) 0 2px, transparent 2px 16px), ${b.c}`,
    light: true,
  }),
);

// ─── Sunburst / rays (6) ──────────────────────────────────────────────────────
const RAYS: Array<[string, string, string, boolean]> = [
  ["Ember rays", "#7c2d12", "#431407", false], ["Gold rays", "#a16207", "#422006", false], ["Crimson rays", "#9f1239", "#4c0519", false],
  ["Teal rays", "#0f766e", "#042f2e", false], ["Indigo rays", "#4338ca", "#1e1b4b", false], ["Cream rays", "#fde68a", "#fef3c7", true],
];
RAYS.forEach(([n, a, b, l], i) =>
  add({
    key: `gen-rays-${i + 1}`,
    name: n,
    category: "radial",
    bg: `repeating-conic-gradient(from 0deg at 50% 100%, ${a} 0deg 7deg, ${b} 7deg 14deg)`,
    ...(l ? { light: true } : {}),
  }),
);

// ─── Diamond / lattice (8) ────────────────────────────────────────────────────
DARK_BASES.slice(0, 5).forEach((b, i) => {
  const l = "rgba(255,255,255,0.05)";
  add({
    key: `gen-lattice-dark-${i + 1}`,
    name: `${b.n} lattice`,
    category: "textured",
    bg: `linear-gradient(45deg, ${l} 25%, transparent 25%, transparent 75%, ${l} 75%) 0 0 / 40px 40px, linear-gradient(45deg, ${l} 25%, transparent 25%, transparent 75%, ${l} 75%) 20px 20px / 40px 40px, ${b.c}`,
  });
});
LIGHT_BASES.slice(1, 4).forEach((b, i) => {
  const l = "rgba(15,23,42,0.05)";
  add({
    key: `gen-lattice-light-${i + 1}`,
    name: `${b.n} lattice`,
    category: "textured",
    bg: `linear-gradient(45deg, ${l} 25%, transparent 25%, transparent 75%, ${l} 75%) 0 0 / 40px 40px, linear-gradient(45deg, ${l} 25%, transparent 25%, transparent 75%, ${l} 75%) 20px 20px / 40px 40px, ${b.c}`,
    light: true,
  });
});

// ─── Paper / grain beige (10) ─────────────────────────────────────────────────
const PAPERS = ["#f5efe0", "#efe6d2", "#f3e9dc", "#ece3d0", "#f7f1e5", "#e8dcc4", "#f4ebd9", "#eee2cc", "#f9f3e6", "#e9dfca"];
PAPERS.forEach((c, i) =>
  add({
    key: `gen-paper-${i + 1}`,
    name: `Paper ${i + 1}`,
    category: "textured",
    bg: `radial-gradient(rgba(120,90,40,0.10) 1px, transparent 1.2px) 0 0 / 14px 14px, ${c}`,
    light: true,
  }),
);

// ─── Aurora mesh — accent-aware (14) ──────────────────────────────────────────
const MESH_BASES = DARK_BASES.slice(0, 7);
const MESH_LAYOUTS: Array<[string, string]> = [
  ["a", "radial-gradient(ellipse 60% 50% at 15% 10%, var(--accent-glow), transparent 70%), radial-gradient(ellipse 50% 50% at 85% 90%, rgba(99,102,241,0.22), transparent 70%)"],
  ["b", "radial-gradient(ellipse 55% 55% at 85% 15%, var(--accent-glow), transparent 70%), radial-gradient(ellipse 50% 45% at 10% 85%, rgba(14,165,233,0.18), transparent 70%), radial-gradient(ellipse 40% 40% at 50% 50%, rgba(168,85,247,0.12), transparent 70%)"],
];
MESH_BASES.forEach((b) =>
  MESH_LAYOUTS.forEach(([k, layers]) =>
    add({
      key: `gen-mesh-${b.n.toLowerCase()}-${k}`,
      name: `${b.n} mesh ${k.toUpperCase()}`,
      category: "radial",
      bg: `${layers}, ${b.c}`,
      accentAware: true,
    }),
  ),
);

export const GENERATED_TEMPLATES: PageTemplate[] = out;
