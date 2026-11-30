// Dashboard colour (Settings -> Branding): the accent colour the console uses for buttons, highlights and focus rings.
// A fixed set of presets, or "My brand colour" (any #rrggbb). Presets use the app's own [data-accent] palettes (app/globals.css); a brand
// colour sets the same CSS variables inline. Pure code: used by the Settings page, the console layout and tests.

export const DASHBOARD_COLOURS = [
  { key: "purple", label: "Purple", hex: "#8B5CF6", attr: "purple" },
  { key: "blue", label: "Blue", hex: "#3B82F6", attr: "blue" },
  { key: "teal", label: "Teal", hex: "#06B6D4", attr: "teal" },
  { key: "green", label: "Green", hex: "#10B981", attr: "green" },
  { key: "amber", label: "Amber", hex: "#D97706", attr: "amber" },
  { key: "red", label: "Red", hex: "#F43F5E", attr: "red" },
  { key: "pink", label: "Pink", hex: "#EC4899", attr: "pink" },
  { key: "dark", label: "Dark", hex: "#64748B", attr: "slate" },
] as const;

export type DashboardColourKey = "brand" | (typeof DASHBOARD_COLOURS)[number]["key"];
/** The colour the console has always used: it is what "My brand colour" is until the brand colour is changed. */
export const DEFAULT_BRAND_COLOUR = "#EC4899";
export const DEFAULT_DASHBOARD_COLOUR: DashboardColourKey = "brand";

export const isDashboardColour = (v: unknown): v is DashboardColourKey => v === "brand" || DASHBOARD_COLOURS.some((c) => c.key === v);
/** A #RRGGBB colour (upper case), or "" when it isn't one. */
export const safeHex = (v: unknown): string => (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim().toUpperCase() : "");

const VARS = ["--accent", "--accent-light", "--accent-dark", "--accent-glow", "--border-accent", "--border-focus"] as const;

const rgb = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
const mix = (hex: string, to: number, t: number): string => {
  const [r, g, b] = rgb(hex);
  const m = (c: number) => Math.round(c + (to - c) * t).toString(16).padStart(2, "0");
  return `#${m(r)}${m(g)}${m(b)}`.toUpperCase();
};

/** The CSS variables a custom accent sets: the same six the [data-accent] palettes define. */
export function accentVars(hex: string): Record<(typeof VARS)[number], string> {
  const [r, g, b] = rgb(hex);
  return {
    "--accent": hex,
    "--accent-light": mix(hex, 255, 0.28),
    "--accent-dark": mix(hex, 0, 0.3),
    "--accent-glow": `rgba(${r},${g},${b},0.35)`,
    "--border-accent": `rgba(${r},${g},${b},0.25)`,
    "--border-focus": `rgba(${r},${g},${b},0.6)`,
  };
}

/**
 * Sets the dashboard colour on the page's root element. A preset picks its palette; "My brand colour" uses the matching preset when the brand
 * colour is one of them (and the original pink by default), else sets the variables itself. Anything unknown falls back to the default.
 */
export function applyDashboardColour(root: HTMLElement, choice: DashboardColourKey, brandColour: string): void {
  for (const v of VARS) root.style.removeProperty(v);
  if (choice !== "brand") {
    root.setAttribute("data-accent", DASHBOARD_COLOURS.find((c) => c.key === choice)?.attr ?? "pink");
    return;
  }
  const hex = safeHex(brandColour) || DEFAULT_BRAND_COLOUR;
  const preset = DASHBOARD_COLOURS.find((c) => c.hex === hex);
  root.setAttribute("data-accent", preset?.attr ?? "pink");
  if (!preset) for (const [k, val] of Object.entries(accentVars(hex))) root.style.setProperty(k, val);
}
