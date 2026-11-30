// The 150 Link in Bio templates. A template is DATA (a background, an overlay, an accent, a button style, an avatar shape, a font), and ONE
// renderer (components/link-in-bio/bio-renderer.tsx) draws the live page, the editor preview and the panel thumbnails from it, so a
// thumbnail can never differ from the real page. Pure: no Node and no browser APIs, so the server, the editor and the tests all import it.
//
// Safety: everything that reaches CSS is built here from validated hex colours and our own patterns (inline SVG data URIs written below).
// A user's text never goes into a style; the only user-chosen values are an accent that must pass safeAccent() and a clamped logo size.

export type TemplateFamily = "classic" | "dark" | "light" | "gradient" | "tech" | "indian-craft" | "vintage" | "nature";
export type ButtonStyle = "fill" | "outline" | "glass" | "soft";
export type Overlay = "dots" | "grid" | "rays" | "mandala" | "weave" | "diamonds" | "stripes" | "waves" | "stars" | "rings" | "checks" | "lines" | "";
export type AvatarShape = "circle" | "squircle";
export type FontKey = "sans" | "serif" | "mono";

export interface BioPalette {
  /** Page text (name, bio, headings). Readable on EVERY colour of the background. */
  text: string;
  /** Secondary text. */
  muted: string;
  /** Button / card surface, as a solid colour. */
  card: string;
  /** Text on that surface. */
  cardText: string;
  /** Default accent (the page may override it). */
  accent: string;
  /** Soft line colour (borders, outlines). */
  border: string;
}

export interface BioTemplate {
  key: string;
  name: string;
  family: TemplateFamily;
  mode: "dark" | "light";
  /** The complete CSS `background` value (our own gradients only). */
  bg: string;
  /** The solid colours the background is made of (used to check contrast and to blend glass). */
  bgColors: string[];
  overlay: Overlay;
  palette: BioPalette;
  button: { style: ButtonStyle; radius: number };
  avatar: AvatarShape;
  font: FontKey;
}

export const FONT_STACK: Record<FontKey, string> = {
  sans: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  serif: 'Georgia, "Iowan Old Style", "Times New Roman", serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
};

// ─── Colour maths ────────────────────────────────────────────────────────────

const HEX = /^#[0-9a-fA-F]{6}$/;
export const isHex = (v: unknown): v is string => typeof v === "string" && HEX.test(v);

const rgb = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
const toHex = (c: [number, number, number]): string => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`;

/** `t` of the way from a to b. */
export const mix = (a: string, b: string, t: number): string => {
  const x = rgb(a), y = rgb(b);
  return toHex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
};

/** WCAG relative luminance. */
export function luminance(hex: string): number {
  const f = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
  const [r, g, b] = rgb(hex);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// Near-black, dark enough that black-or-white always reaches 4.5:1 on any colour (a lighter ink drops to about 4.4:1 on mid-greys).
const INK = "#040406";
const PAPER = "#ffffff";

/** Black or white, whichever reads better on `bg`. Always at least 4.5:1, whatever the colour. */
export const readableOn = (bg: string): string => (contrast(bg, INK) >= contrast(bg, PAPER) ? INK : PAPER);

/** Whichever of dark / light text reads best on the WORST of these colours. */
function readableOnAll(colors: string[]): string {
  const worst = (t: string) => Math.min(...colors.map((c) => contrast(c, t)));
  return worst(INK) >= worst(PAPER) ? INK : PAPER;
}

// ─── Accent, logo size ───────────────────────────────────────────────────────

/** An accent colour: `#rrggbb` only, or "" for none. Anything else is dropped. */
export const safeAccent = (v: unknown): string => (isHex(v) ? v.toLowerCase() : "");

export const LOGO_MIN = 64;
export const LOGO_MAX = 160;
export const LOGO_DEFAULT = 112;
/** A logo size in pixels, clamped to 64–160 (default 112). */
export function clampLogoSize(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(LOGO_MAX, Math.max(LOGO_MIN, Math.round(n))) : LOGO_DEFAULT;
}

// ─── Backgrounds ─────────────────────────────────────────────────────────────
// A tiny language so each template is one line:  s:#c  solid · l:deg:#a:#b[:#c]  linear · r:#centre:#edge  radial · a:#base:#glow1:#glow2  aurora

interface ParsedBg { css: string; colors: string[] }

function parseBg(spec: string): ParsedBg {
  const [kind, ...rest] = spec.split(":");
  if (kind === "s") return { css: rest[0], colors: [rest[0]] };
  if (kind === "l") { const [deg, ...cs] = rest; return { css: `linear-gradient(${Number(deg)}deg, ${cs.join(", ")})`, colors: cs }; }
  if (kind === "r") return { css: `radial-gradient(120% 90% at 50% 0%, ${rest[0]} 0%, ${rest[1]} 70%)`, colors: [rest[0], rest[1]] };
  // aurora: a base colour with two soft glows (the glows only tint the base, so contrast is judged on the base and a 55% mix of each glow)
  const [base, g1, g2] = rest;
  return {
    css: `radial-gradient(70% 45% at 18% 8%, ${mix(base, g1, 0.55)} 0%, transparent 70%), radial-gradient(60% 40% at 90% 30%, ${mix(base, g2, 0.45)} 0%, transparent 70%), ${base}`,
    colors: [base, mix(base, g1, 0.55), mix(base, g2, 0.45)],
  };
}

// ─── Overlays: our own patterns, as inline SVG data URIs ─────────────────────

const uri = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
const svg = (w: number, h: number, body: string) => `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'>${body}</svg>`;

/** The overlay layer for a template: CSS `background-image` and `background-size`. `c` is the pattern colour, `a` its opacity. */
export function overlayLayer(o: Overlay, c: string, a: number): { image: string; size: string } | null {
  const fo = a.toFixed(2);
  switch (o) {
    case "dots": return { image: uri(svg(20, 20, `<circle cx='10' cy='10' r='1.5' fill='${c}' fill-opacity='${fo}'/>`)), size: "20px 20px" };
    case "grid": return { image: uri(svg(28, 28, `<path d='M28 0H0V28' fill='none' stroke='${c}' stroke-opacity='${fo}' stroke-width='1'/>`)), size: "28px 28px" };
    case "diamonds": return { image: uri(svg(30, 30, `<path d='M15 2L28 15L15 28L2 15Z' fill='none' stroke='${c}' stroke-opacity='${fo}' stroke-width='1'/>`)), size: "30px 30px" };
    case "stars": return { image: uri(svg(44, 44, `<path d='M10 6v8M6 10h8M32 28v6M29 31h6' stroke='${c}' stroke-opacity='${fo}' stroke-width='1.4' stroke-linecap='round'/>`)), size: "44px 44px" };
    case "weave": return { image: uri(svg(24, 24, `<path d='M0 12L12 0M12 24L24 12M0 24L24 0' stroke='${c}' stroke-opacity='${fo}' stroke-width='1' fill='none'/>`)), size: "24px 24px" };
    case "checks": return { image: uri(svg(40, 40, `<rect width='20' height='20' fill='${c}' fill-opacity='${(a * 0.55).toFixed(2)}'/><rect x='20' y='20' width='20' height='20' fill='${c}' fill-opacity='${(a * 0.55).toFixed(2)}'/>`)), size: "40px 40px" };
    case "waves": return { image: uri(svg(80, 24, `<path d='M0 14C13 4 27 4 40 14S67 24 80 14' fill='none' stroke='${c}' stroke-opacity='${fo}' stroke-width='1.4'/>`)), size: "80px 24px" };
    case "mandala": return { image: uri(svg(180, 180, `<g fill='none' stroke='${c}' stroke-opacity='${fo}' stroke-width='1'><circle cx='90' cy='90' r='80'/><circle cx='90' cy='90' r='58'/><circle cx='90' cy='90' r='34'/><circle cx='90' cy='90' r='12'/><path d='M90 10V170M10 90H170M33 33L147 147M147 33L33 147'/><path d='M90 10C112 38 112 62 90 90C68 62 68 38 90 10ZM90 170C112 142 112 118 90 90C68 118 68 142 90 170ZM10 90C38 68 62 68 90 90C62 112 38 112 10 90ZM170 90C142 68 118 68 90 90C118 112 142 112 170 90Z'/></g>`)), size: "180px 180px" };
    case "rings": return { image: `repeating-radial-gradient(circle at 50% 22%, transparent 0 22px, ${c}${alphaHex(a)} 22px 23px)`, size: "auto" };
    case "rays": return { image: `repeating-conic-gradient(from 0deg at 50% 18%, ${c}${alphaHex(a * 0.8)} 0deg 3deg, transparent 3deg 14deg)`, size: "auto" };
    case "stripes": return { image: `repeating-linear-gradient(135deg, ${c}${alphaHex(a * 0.9)} 0 2px, transparent 2px 14px)`, size: "auto" };
    case "lines": return { image: `repeating-linear-gradient(0deg, ${c}${alphaHex(a * 0.8)} 0 1px, transparent 1px 22px)`, size: "auto" };
    default: return null;
  }
}
const alphaHex = (a: number): string => Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, "0");

// ─── Building a template from one line ───────────────────────────────────────

interface Opts { o?: Overlay; b?: ButtonStyle; s?: AvatarShape; f?: FontKey; r?: number }

function make(name: string, family: TemplateFamily, bgSpec: string, accent: string, opts: Opts = {}): BioTemplate {
  const { css, colors } = parseBg(bgSpec);
  const text = readableOnAll(colors);
  const dark = text === PAPER;
  const base = colors[0];
  const mid = colors.length > 1 ? mix(colors[0], colors[colors.length - 1], 0.5) : base;
  const card = dark ? mix(mid, PAPER, 0.12) : mix(mid, PAPER, 0.62);
  const style = opts.b ?? "soft";
  return {
    key: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""),
    name, family, mode: dark ? "dark" : "light", bg: css, bgColors: colors, overlay: opts.o ?? "",
    palette: { text, muted: mix(text, mid, 0.34), card, cardText: readableOn(card), accent, border: mix(text, mid, 0.72) },
    button: { style, radius: opts.r ?? (style === "outline" || style === "glass" ? 14 : 12) },
    avatar: opts.s ?? "circle",
    font: opts.f ?? "sans",
  };
}

// name · family · background · accent · {overlay, button, avatar, font, radius}
const SPECS: [string, TemplateFamily, string, string, Opts?][] = [
  // Classic / default set
  ["Electric", "classic", "l:180:#4facff:#2f8cf0", "#facc15", { b: "fill" }],
  ["Clean", "classic", "s:#ffffff", "#111827", { b: "fill", s: "squircle" }],
  ["Forest", "classic", "l:180:#0b2e1a:#14532d", "#22c55e", { b: "fill" }],
  ["Candy", "classic", "l:180:#ff4fa3:#ff7ac0", "#ffffff", { o: "dots", b: "fill" }],
  ["Paper", "classic", "s:#f3ecdd", "#3f3a33", { b: "outline", f: "serif" }],
  ["Rainbow", "classic", "l:180:#4f8bff:#ec4899:#f59e0b", "#ffffff", { b: "fill" }],
  ["Kraft", "classic", "s:#c9ab7c", "#fffaf0", { o: "dots", b: "soft", f: "serif" }],
  ["Aurora", "classic", "a:#0d0620:#7c3aed:#06b6d4", "#a78bfa", { b: "glass" }],
  ["Midnight", "classic", "l:180:#0b0b12:#1a1a2e", "#ec4899", { b: "fill" }],
  ["Onyx", "classic", "s:#0a0a0a", "#e5e5e5", { o: "grid", b: "outline", s: "squircle" }],
  ["Carbon", "classic", "l:180:#111418:#1c2128", "#22d3ee", { o: "grid", b: "outline", s: "squircle" }],
  ["Emerald", "classic", "l:180:#052e24:#064e3b", "#10b981", { b: "fill" }],
  ["Sunset", "classic", "l:160:#7f1d1d:#c2410c", "#fed7aa", { b: "glass" }],
  ["Peach", "classic", "l:180:#ffe4d6:#fdba9b", "#c2410c", { b: "fill" }],
  ["Linen", "classic", "s:#f5f1ea", "#1f2937", { b: "outline", s: "squircle" }],
  ["Snow", "classic", "l:180:#ffffff:#eef2ff", "#6366f1", { b: "soft" }],
  ["Sky", "classic", "l:180:#e0f2fe:#7dd3fc", "#0369a1", { o: "waves", b: "fill" }],
  ["Mint", "classic", "l:180:#d1fae5:#6ee7b7", "#047857", { b: "soft" }],
  ["Bubblegum", "classic", "l:180:#ffd1e8:#ff9ccc", "#831843", { o: "dots", b: "fill" }],
  ["Grape", "classic", "l:180:#4c1d95:#2e1065", "#c084fc", { b: "glass" }],
  ["Neon", "classic", "s:#090912", "#22d3ee", { o: "grid", b: "outline", s: "squircle" }],
  ["Retro", "classic", "l:160:#581c87:#be185d", "#fde047", { o: "stripes", b: "fill", f: "mono" }],

  // Colour and mood
  ["Lime", "gradient", "l:150:#0f2a0a:#365314", "#a3e635", { o: "rays", b: "glass" }],
  ["Mono", "light", "s:#fafafa", "#111111", { b: "outline", s: "squircle" }],
  ["Cosmic", "dark", "a:#14052e:#9333ea:#3b82f6", "#c084fc", { o: "stars", b: "glass" }],
  ["Festive", "gradient", "l:180:#064e3b:#065f46", "#22c55e", { b: "fill" }],
  ["Rainy Night", "dark", "l:160:#0b1c2c:#13324a", "#38bdf8", { o: "lines", b: "glass" }],
  ["Black Gold", "dark", "r:#1c1a12:#050505", "#eab308", { b: "outline" }],
  ["Pastel Sky", "light", "l:180:#fde4f2:#e0e7ff", "#ec4899", { b: "soft" }],
  ["Warm Cream", "light", "s:#f7efe0", "#a16207", { b: "soft", f: "serif" }],
  ["Y2K", "gradient", "l:160:#6b21a8:#c026d3", "#f9a8d4", { b: "glass" }],
  ["Tropical Sunset", "gradient", "l:170:#9a3412:#c2410c:#7c2d12", "#fdba74", { b: "glass" }],
  ["Cyber Street", "tech", "l:180:#0f0720:#1b0b3a", "#f0abfc", { o: "grid", b: "outline" }],
  ["Botanical", "light", "s:#f4f1e8", "#4d7c0f", { b: "outline", s: "squircle", f: "serif" }],
  ["Emerald Ink", "dark", "r:#10281e:#050e0a", "#d4b941", { b: "glass" }],
  ["Sunrise", "gradient", "l:170:#ff9a8b:#ffd1a6", "#ffffff", { b: "soft" }],
  ["Tangerine", "classic", "l:180:#fb923c:#f97316", "#ffffff", { b: "fill" }],
  ["Matcha", "nature", "l:180:#d9e4c0:#b9ce8c", "#3f6212", { b: "soft" }],
  ["Lavender", "light", "l:180:#ede9fe:#ddd6fe", "#7c3aed", { b: "soft" }],
  ["Crimson", "dark", "r:#5b0f1b:#1a0408", "#fb7185", { o: "rings", b: "glass" }],
  ["Honey", "light", "l:180:#fff3c4:#ffe08a", "#92400e", { b: "fill" }],
  ["Glacier", "light", "l:180:#e6fbff:#9fe3f2", "#0e7490", { o: "waves", b: "glass" }],
  ["Wine", "dark", "l:170:#4a0d2b:#220614", "#f472b6", { b: "glass" }],
  ["Citrus", "nature", "l:160:#d9f99d:#a3e635", "#365314", { o: "rays", b: "fill" }],

  // Dark and glow
  ["Abyss", "dark", "r:#0a2a3a:#030a10", "#2dd4bf", { o: "rings", b: "glass" }],
  ["Graphite", "dark", "l:180:#1f2328:#2a2f36", "#fb923c", { o: "grid", b: "outline", s: "squircle" }],
  ["Sapphire", "dark", "l:170:#0b1f5c:#0a1440", "#60a5fa", { b: "glass" }],
  ["Plum", "dark", "l:170:#3b0d4a:#1c0624", "#d946ef", { b: "glass" }],
  ["Espresso", "dark", "l:180:#2a1a10:#170d07", "#d6a46a", { b: "glass" }],
  ["Cobalt", "classic", "l:180:#1d4ed8:#1e40af", "#fde047", { b: "fill" }],
  ["Magenta", "gradient", "l:160:#be185d:#9d174d", "#fbcfe8", { b: "glass", s: "squircle" }],
  ["Lagoon", "gradient", "l:180:#0f766e:#115e59", "#fef08a", { o: "waves", b: "glass" }],
  ["Obsidian", "dark", "r:#0c1a24:#020608", "#22d3ee", { o: "rings", b: "glass", s: "squircle" }],
  ["Nebula", "dark", "a:#12041f:#a21caf:#4f46e5", "#e879f9", { o: "stars", b: "glass" }],
  ["Ember", "dark", "r:#4a1a08:#120603", "#fb923c", { b: "glass" }],
  ["Arctic", "light", "l:180:#f0fbff:#c7ecf7", "#0369a1", { o: "waves", b: "fill" }],
  ["Jade", "dark", "l:170:#064e3b:#022c22", "#34d399", { b: "glass" }],
  ["Ruby", "dark", "r:#7f0f2c:#1d0309", "#f43f5e", { b: "glass" }],
  ["Velvet", "dark", "a:#16072a:#7c3aed:#db2777", "#c4b5fd", { b: "glass" }],
  ["Noir", "dark", "r:#262626:#000000", "#f5f5f5", { b: "outline", s: "squircle" }],
  ["Moss", "dark", "l:180:#1b2f12:#101c0a", "#84cc16", { b: "soft" }],
  ["Cocoa", "dark", "l:180:#3a2417:#1f120a", "#f0b27a", { b: "glass" }],
  ["Magma", "dark", "r:#5a1007:#150302", "#fb7185", { b: "glass" }],
  ["Starlight", "dark", "l:180:#10143a:#070a24", "#a5b4fc", { o: "dots", b: "glass" }],
  ["Pulse", "dark", "r:#07253b:#02080e", "#38bdf8", { o: "rings", b: "outline" }],
  ["Royal", "dark", "l:170:#2e1065:#1e0a46", "#facc15", { o: "diamonds", b: "outline" }],
  ["Steel", "dark", "l:180:#1e293b:#0f172a", "#60a5fa", { o: "grid", b: "glass", s: "squircle" }],
  ["Indigo", "dark", "l:170:#1e1b4b:#14123a", "#818cf8", { b: "glass" }],

  // Light and soft
  ["Blush", "light", "l:180:#ffe0e8:#ffc7d5", "#be123c", { b: "fill" }],
  ["Sage", "light", "l:180:#e3ecd9:#cddcbc", "#3f6212", { b: "soft" }],
  ["Cloud", "light", "l:180:#f8fafc:#e2e8f0", "#6366f1", { b: "soft" }],
  ["Butter", "light", "l:180:#fff9d6:#fff0a3", "#a16207", { b: "fill" }],
  ["Platinum", "light", "l:180:#f4f4f5:#d4d4d8", "#3f3f46", { b: "soft", s: "squircle" }],
  ["Chrome", "light", "l:160:#f5f5fa:#d9dbe6", "#7c3aed", { b: "fill" }],
  ["Horizon", "gradient", "l:180:#4d1a4a:#7a2f66:#a8467a", "#fff1f2", { b: "glass" }],
  ["Tide", "gradient", "l:180:#0e5f6b:#0a4350", "#67e8f9", { o: "waves", b: "glass" }],
  ["Dusk", "gradient", "l:170:#4c2a6b:#2b1747", "#d8b4fe", { b: "glass" }],
  ["Dawn", "light", "l:180:#ffe3e3:#ffd1d1", "#e11d48", { b: "fill" }],
  ["Quartz", "light", "l:180:#f3e8ff:#e4d4fb", "#7c3aed", { b: "soft" }],
  ["Ivory", "light", "s:#f8f3e6", "#78561a", { b: "outline", s: "squircle", f: "serif" }],
  ["Marble", "light", "l:160:#fafafa:#ececec", "#8a6d3b", { o: "lines", b: "outline", f: "serif" }],
  ["Terra", "light", "s:#f5e1d3", "#b8501f", { o: "dots", b: "fill" }],
  ["Blossom", "light", "l:180:#ffe3ec:#ffcfdd", "#db2777", { b: "soft" }],
  ["Lilac", "light", "l:180:#f1e6ff:#e1ccff", "#7e22ce", { b: "soft" }],
  ["Aqua", "light", "l:180:#d8fbfb:#a5f0f0", "#0f766e", { o: "waves", b: "soft" }],
  ["Sunbeam", "light", "l:180:#fff0c9:#ffd98a", "#b45309", { b: "fill" }],
  ["Neon Pink", "tech", "s:#12040f", "#f472b6", { o: "grid", b: "outline" }],
  ["Mint Cream", "light", "l:180:#e6fff3:#c8f7de", "#047857", { b: "soft" }],
  ["Peachy", "light", "l:180:#ffe9dc:#ffd2b8", "#c2410c", { b: "soft" }],

  // Tech and futuristic
  ["Flux", "tech", "l:160:#0a0f2c:#101a4a", "#a5b4fc", { o: "stripes", b: "outline" }],
  ["Circuit", "tech", "s:#06140d", "#4ade80", { o: "grid", b: "outline", f: "mono" }],
  ["Hologram", "tech", "a:#08122e:#06b6d4:#8b5cf6", "#67e8f9", { o: "grid", b: "glass" }],
  ["Vaporwave", "tech", "l:160:#4c1d95:#0e7490", "#f0abfc", { o: "stripes", b: "glass" }],
  ["Prism", "tech", "a:#0b0b14:#7c3aed:#f97316", "#c4b5fd", { b: "outline" }],
  ["Obsidian Flux", "tech", "s:#05080f", "#38bdf8", { o: "grid", b: "outline", s: "squircle" }],
  ["Iridescent", "tech", "a:#1a1038:#38bdf8:#f472b6", "#bae6fd", { b: "glass" }],
  ["Laser", "tech", "l:180:#2a0a3a:#150524", "#22d3ee", { o: "grid", b: "glass" }],
  ["Solarpunk", "nature", "l:170:#dff5c8:#bde68a", "#166534", { o: "rays", b: "fill" }],
  ["Arctic Aurora", "tech", "a:#06131d:#14b8a6:#6366f1", "#5eead4", { b: "glass" }],
  ["Starfield", "tech", "r:#1a1148:#04030f", "#a78bfa", { o: "stars", b: "glass" }],

  // Indian craft and pattern
  ["Jaipur", "indian-craft", "r:#7a1330:#2a0610", "#fbbf24", { o: "mandala", b: "outline", f: "serif" }],
  ["Marigold", "indian-craft", "l:170:#f59e0b:#ea7a0c", "#fff3c4", { o: "mandala", b: "fill", f: "serif" }],
  ["Peacock", "indian-craft", "r:#0b4f4a:#04201e", "#facc15", { o: "mandala", b: "outline", f: "serif" }],
  ["Rangoli", "indian-craft", "l:180:#ffd6e7:#ffb7d5", "#9d174d", { o: "mandala", b: "fill", f: "serif" }],
  ["Bagru", "indian-craft", "l:180:#1e3a5f:#14284a", "#f3e2bf", { o: "diamonds", b: "glass", f: "serif" }],
  ["Terracotta", "indian-craft", "l:180:#f1d3bd:#e6b99a", "#9a3412", { o: "diamonds", b: "outline", f: "serif" }],
  ["Henna", "indian-craft", "l:180:#1c3a1c:#0f240f", "#b7e08a", { o: "weave", b: "glass", f: "serif" }],
  ["Khadi", "indian-craft", "s:#f4ecd8", "#6b4f1d", { o: "weave", b: "outline", f: "serif" }],
  ["Jute", "indian-craft", "s:#cdb687", "#fff8e6", { o: "weave", b: "soft", f: "serif" }],
  ["Indigo Loom", "indian-craft", "l:180:#1c2f6b:#16255a", "#cfe0ff", { o: "weave", b: "glass" }],
  ["Sepia", "indian-craft", "l:180:#f1e1c6:#e2c99c", "#6b4a1c", { o: "dots", b: "outline", f: "serif", s: "squircle" }],
  ["Heirloom", "indian-craft", "l:180:#3a2113:#1f110a", "#e6b673", { o: "diamonds", b: "outline", f: "serif" }],
  ["Postcard", "indian-craft", "s:#f2e8d2", "#2f6f62", { o: "dots", b: "fill", f: "serif", s: "squircle" }],
  ["Udaipur", "indian-craft", "r:#0f3a5a:#06182a", "#fbbf24", { o: "mandala", b: "glass", f: "serif" }],
  ["Jodhpur", "indian-craft", "r:#1f3fa8:#0b1a52", "#fde68a", { o: "mandala", b: "glass", f: "serif" }],
  ["Bandhani", "indian-craft", "l:170:#b3123a:#8a0d2c", "#ffe3a8", { o: "dots", b: "glass", f: "serif" }],
  ["Saffron", "indian-craft", "l:170:#f59e0b:#d97706", "#3b1d00", { o: "mandala", b: "fill", f: "serif" }],
  ["Kalamkari", "indian-craft", "l:180:#f3dcc4:#e8c4a0", "#7c2d12", { o: "mandala", b: "outline", f: "serif" }],
  ["Ikat", "indian-craft", "l:180:#7a2615:#521408", "#ffd9a6", { o: "diamonds", b: "glass" }],
  ["Pashmina", "indian-craft", "l:180:#efe2cf:#dcc7a8", "#6b4a1c", { o: "weave", b: "soft", f: "serif" }],

  // Vintage and paper
  ["Brass", "vintage", "r:#3a2e10:#120d03", "#e0b94a", { o: "mandala", b: "outline", f: "serif" }],
  ["Parchment", "vintage", "s:#f1e6cc", "#6b4a1c", { o: "dots", b: "outline", f: "serif" }],
  ["Typewriter", "vintage", "s:#efe9dc", "#3b2f23", { o: "lines", b: "outline", f: "mono", s: "squircle" }],
  ["Gramophone", "vintage", "r:#2a2110:#0b0804", "#d9a441", { o: "rings", b: "outline", f: "serif" }],
  ["Botanical Print", "vintage", "s:#e4ecd4", "#4a6b2a", { o: "diamonds", b: "outline", f: "serif" }],
  ["Denim", "vintage", "l:180:#1e3a5f:#17304f", "#f5c26b", { o: "checks", b: "glass" }],
  ["Oat", "vintage", "s:#f1e8d8", "#7a5a2a", { b: "soft", f: "serif" }],
  ["Clay", "vintage", "l:180:#e8c2a8:#d9a68a", "#7a2e12", { b: "soft", s: "squircle" }],

  // Nature and fresh
  ["Fern", "nature", "l:180:#10321d:#0a2013", "#4ade80", { b: "glass" }],
  ["Flamingo", "gradient", "l:170:#ff8fa3:#ffb199", "#ffffff", { b: "glass" }],
  ["Seafoam", "nature", "l:180:#dffbf0:#b8f0dc", "#0f766e", { o: "waves", b: "soft" }],
  ["Amethyst", "dark", "r:#3a1062:#12041f", "#c084fc", { o: "rings", b: "glass" }],
  ["Topaz", "dark", "l:170:#4a2c08:#241403", "#fbbf24", { b: "glass" }],
  ["Turquoise", "nature", "l:180:#22b8cf:#0f9bb0", "#fef08a", { b: "fill" }],
  ["Mono Soft", "light", "l:180:#f1f1f1:#e0e0e0", "#262626", { b: "soft", s: "squircle" }],
  ["Inkwell", "dark", "l:180:#10131c:#080a10", "#cbd5e1", { b: "outline", f: "serif" }],
  ["Champagne", "light", "l:180:#f9efd9:#ecd9ae", "#7a5a18", { b: "outline", f: "serif" }],
  ["Velvet Noir", "dark", "r:#3a0a12:#0b0204", "#f87171", { b: "glass" }],
  ["Coral Reef", "nature", "l:180:#ffb3a7:#ff8f9a", "#ffffff", { o: "waves", b: "glass" }],
  ["Meadow", "nature", "l:180:#d6f5b8:#b4e58b", "#2f6b12", { b: "fill" }],
  ["Twilight", "gradient", "l:170:#3a2f82:#1d1850", "#a5b4fc", { b: "glass" }],
  ["Marmalade", "gradient", "l:170:#ffcf9e:#ffb16b", "#7c2d12", { b: "fill" }],
  ["Mocha", "dark", "l:180:#4a3326:#2a1b12", "#e0b48a", { b: "glass" }],
  ["Porcelain", "light", "l:180:#fbfcff:#e8eefc", "#2563eb", { o: "diamonds", b: "fill" }],

  // Six more to round the set to 150
  ["Coral", "classic", "l:180:#ff7a6b:#f4524a", "#ffffff", { b: "fill" }],
  ["Mulberry", "dark", "l:170:#4a1347:#26082a", "#f0abfc", { b: "glass" }],
  ["Slate", "dark", "l:180:#2b3441:#1b2230", "#7dd3fc", { b: "outline", s: "squircle" }],
  ["Pine", "nature", "l:180:#143d2d:#0b251b", "#fcd34d", { b: "soft" }],
  ["Lemon", "light", "l:180:#fffbd1:#fff48a", "#854d0e", { b: "fill" }],
  ["Orchid", "gradient", "l:170:#8e3a9d:#6a2078", "#fbcfe8", { b: "glass" }],
];

export const TEMPLATES: BioTemplate[] = SPECS.map(([n, f, bg, a, o]) => make(n, f, bg, a, o));
export const TEMPLATE_COUNT = TEMPLATES.length;

const BY_KEY = new Map(TEMPLATES.map((t) => [t.key, t]));
export const DEFAULT_TEMPLATE = "kraft";
export const hasTemplate = (key: unknown): key is string => typeof key === "string" && BY_KEY.has(key);
export const templateByKey = (key: unknown): BioTemplate => (hasTemplate(key) ? BY_KEY.get(key)! : BY_KEY.get(DEFAULT_TEMPLATE)!);

/** The old four themes, mapped to the closest new template (pages saved before the redesign keep their look). */
export const LEGACY_THEME_TEMPLATE: Record<string, string> = { midnight: "midnight", light: "clean", ocean: "sky", sunset: "sunset" };

// ─── What a page looks like in a template (the renderer's one input) ─────────

export interface ResolvedStyle {
  tpl: BioTemplate;
  accent: string;
  /** Text on an accent-coloured surface. */
  onAccent: string;
  overlay: { image: string; size: string } | null;
  /** Fully resolved button look. */
  button: { background: string; color: string; border: string; blur: boolean; radius: number };
}

/** Everything the renderer needs, from a template and an optional accent override. Pure and deterministic. */
export function resolveStyle(tpl: BioTemplate, accentOverride = ""): ResolvedStyle {
  const accent = safeAccent(accentOverride) || tpl.palette.accent;
  const onAccent = readableOn(accent);
  const p = tpl.palette;
  const dark = tpl.mode === "dark";
  const overlayColor = dark ? "#ffffff" : "#000000";
  const overlay = tpl.overlay ? overlayLayer(tpl.overlay, tpl.overlay === "mandala" ? accent : overlayColor, tpl.overlay === "mandala" ? 0.22 : dark ? 0.12 : 0.1) : null;
  const radius = tpl.button.radius;
  const button = (() => {
    switch (tpl.button.style) {
      case "fill": return { background: accent, color: onAccent, border: "1px solid transparent", blur: false, radius };
      case "outline": return { background: "transparent", color: p.text, border: `1.5px solid ${mix(accent, p.text, 0.18)}`, blur: false, radius };
      case "glass": return { background: `${effectiveGlass(tpl)}b3`, color: glassText(tpl), border: `1px solid ${mix(p.text, p.card, 0.7)}66`, blur: true, radius };
      default: return { background: p.card, color: p.cardText, border: "1px solid transparent", blur: false, radius };
    }
  })();
  return { tpl, accent, onAccent, overlay, button };
}

/** The solid colour a glass button sits on: the card tint over the (worst) background colour. */
export function effectiveGlass(tpl: BioTemplate): string {
  const mid = tpl.bgColors.length > 1 ? mix(tpl.bgColors[0], tpl.bgColors[tpl.bgColors.length - 1], 0.5) : tpl.bgColors[0];
  return mix(mid, tpl.palette.card, 0.7);
}
/** Text on a glass button. */
export const glassText = (tpl: BioTemplate): string => readableOn(effectiveGlass(tpl));

/** The (text colour, surface colour) pairs a template's buttons use: every one must stay readable (see the tests). */
export function buttonPairs(tpl: BioTemplate, accentOverride = ""): [string, string][] {
  const s = resolveStyle(tpl, accentOverride);
  switch (tpl.button.style) {
    case "fill": return [[s.onAccent, s.accent]];
    case "outline": return tpl.bgColors.map((c) => [tpl.palette.text, c]);
    case "glass": return [[glassText(tpl), effectiveGlass(tpl)]];
    default: return [[tpl.palette.cardText, tpl.palette.card]];
  }
}
