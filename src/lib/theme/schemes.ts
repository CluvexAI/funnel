// Dashboard colour schemes (Admin Settings → Branding). 12 launch schemes, 7 dark and 5 light, and the 10 accent presets.
// The hex values are the plan's proposals (cluvex-admin-branding-dashboard-colour-scheme-implementation-plan.md §3.2): a designer can edit
// them here. The engine (./engine.ts) checks the contrast of every scheme and accent pair, so a changed value is caught by the tests.

export type SchemeMode = "dark" | "light";

export interface Scheme {
  id: string;
  name: string;
  mode: SchemeMode;
  /** Page, panel (cards), elevated (menus, inputs), border, primary text, secondary text. */
  base: string; panel: string; elevated: string; border: string; text: string; text2: string;
  /** Draw a subtle line grid on the page (the "grid" families). */
  grid?: boolean;
}

export const SCHEMES: readonly Scheme[] = [
  { id: "midnight", name: "Midnight", mode: "dark", base: "#0A0A0F", panel: "#111114", elevated: "#18181E", border: "#26262E", text: "#F4F4F8", text2: "#A1A1AA" },
  { id: "navy-grid", name: "Navy Grid", mode: "dark", base: "#0A1020", panel: "#101A30", elevated: "#16223D", border: "#223152", text: "#F1F5FF", text2: "#A3B0CC", grid: true },
  { id: "forest-grid", name: "Forest Grid", mode: "dark", base: "#08120D", panel: "#0E1B14", elevated: "#14261C", border: "#1F3A2B", text: "#EFFAF3", text2: "#9DB8A8", grid: true },
  { id: "burgundy", name: "Burgundy", mode: "dark", base: "#14080C", panel: "#1E0E14", elevated: "#2A141C", border: "#43202D", text: "#FFF1F4", text2: "#C4A3AC" },
  { id: "charcoal-grid", name: "Charcoal Grid", mode: "dark", base: "#0E0F12", panel: "#16181C", elevated: "#1E2126", border: "#2C3037", text: "#F3F4F6", text2: "#A1A6AF", grid: true },
  { id: "violet-night", name: "Violet Night", mode: "dark", base: "#0D0A1C", panel: "#151129", elevated: "#1D1838", border: "#2E2757", text: "#F3F0FF", text2: "#ABA3CC" },
  { id: "teal-deep", name: "Teal Deep", mode: "dark", base: "#06141A", panel: "#0C1F27", elevated: "#132B35", border: "#1E4150", text: "#ECFBFF", text2: "#98B9C4" },
  { id: "pure-white", name: "Pure White", mode: "light", base: "#F7F7FB", panel: "#FFFFFF", elevated: "#F1F1F7", border: "#E3E3EC", text: "#14141A", text2: "#5B5B6B" },
  { id: "cream", name: "Cream", mode: "light", base: "#FBF6EC", panel: "#FFFDF7", elevated: "#F3EBDB", border: "#E6DAC3", text: "#241C0F", text2: "#6B5E48" },
  { id: "blush-peach", name: "Blush Peach", mode: "light", base: "#FFF1EC", panel: "#FFFAF8", elevated: "#FFE4DA", border: "#F5CDBF", text: "#2A1510", text2: "#7A5448" },
  { id: "mint", name: "Mint Fresh", mode: "light", base: "#EEFBF4", panel: "#FAFFFC", elevated: "#DDF5E8", border: "#BFE6D1", text: "#0F2218", text2: "#4A6B5A" },
  { id: "lavender", name: "Lavender Mist", mode: "light", base: "#F4F0FF", panel: "#FCFAFF", elevated: "#EAE3FF", border: "#D5C9F5", text: "#1A1233", text2: "#5E5480" },
];

export const DEFAULT_SCHEME_ID = "midnight";
export const DEFAULT_DARK_SCHEME_ID = "midnight";
export const DEFAULT_LIGHT_SCHEME_ID = "pure-white";
export const schemeById = (id: unknown): Scheme | undefined => SCHEMES.find((s) => s.id === id);

export interface AccentPreset { key: string; name: string; hex: string }
/** The 10 presets of the Lead Magnet Design tab. "neutral" is near-black: invisible on a dark page, so the engine swaps it for a light grey there. */
export const ACCENT_PRESETS: readonly AccentPreset[] = [
  { key: "purple", name: "Purple", hex: "#8B5CF6" },
  { key: "pink", name: "Pink", hex: "#EC4899" },
  { key: "red", name: "Red", hex: "#EF4444" },
  { key: "orange", name: "Orange", hex: "#F97316" },
  { key: "yellow", name: "Yellow", hex: "#EAB308" },
  { key: "green", name: "Green", hex: "#22C55E" },
  { key: "teal", name: "Teal", hex: "#14B8A6" },
  { key: "blue", name: "Blue", hex: "#3B82F6" },
  { key: "violet", name: "Violet", hex: "#A855F7" },
  { key: "neutral", name: "Near-black", hex: "#111114" },
];
/** The accent the console has always used. */
export const DEFAULT_ACCENT = "#EC4899";
