// A logo is data, not a picture: a LogoSpec (layers with colours, fonts, sizes and positions). The SVG is always rendered from the spec
// (render-svg.ts), which is what makes a logo editable. Nothing in a spec is markup.

export type LayoutKey = "horizontal" | "stacked" | "badge" | "monogram" | "wordmark" | "emblem" | "frame" | "stamp";
export const LAYOUT_KEYS: readonly LayoutKey[] = ["horizontal", "stacked", "badge", "monogram", "wordmark", "emblem", "frame", "stamp"];
export const LAYOUT_LABEL: Record<LayoutKey, string> = { horizontal: "Icon + name", stacked: "Stacked", badge: "Icon in a badge", monogram: "Monogram", wordmark: "Wordmark", emblem: "Round emblem", frame: "Monogram frame", stamp: "Stamp" };

export type ShapeKind = "circle" | "rounded" | "shield" | "hex" | "ring";
export const SHAPE_KINDS: readonly ShapeKind[] = ["circle", "rounded", "shield", "hex", "ring"];

export interface Palette { id: string; name: string; primary: string; secondary: string; accent: string; ink: string; bg: string }

export interface IconLayer { id: string; kind: "icon"; iconKey: string; fill: string; /** Second colour of a two-tone icon. Same as fill = a soft shade of it. */ tone?: string; x: number; y: number; size: number; strokeW: number; rotate: number; flip: boolean }
export interface ShapeLayer { id: string; kind: "shape"; shape: ShapeKind; fill: string; stroke: string; strokeW: number; x: number; y: number; w: number; h: number; radius: number }
export interface TextLayer { id: string; kind: "text"; role: "name" | "slogan" | "free" | "initials"; text: string; font: string; weight: number; size: number; tracking: number; fill: string; x: number; y: number; anchor: "start" | "middle" | "end"; textCase: "none" | "upper";
  /** Text bent round a circle centred on (x, y): `r` is the baseline radius. "top" reads over the top, "bottom" under the bottom, both left to right. */
  arc?: { r: number; side: "top" | "bottom" } }
export type LogoLayer = IconLayer | ShapeLayer | TextLayer;

export interface LogoBg { kind: "none" | "solid" | "gradient"; a: string; b: string }

export interface LogoSpec {
  v: 1;
  canvas: { w: 1000; h: number };
  bg: LogoBg;
  layers: LogoLayer[];
  palette: Palette;
  seed: number;
  layout: LayoutKey;
  pairing: string;
}

export interface LogoBrief { name: string; industry: string; keywords: string[]; slogans: string[]; iconKeys: string[]; paletteIds: string[]; tone: string }

export interface LogoRecord {
  id: string;
  name: string;
  brief: LogoBrief;
  spec: LogoSpec;
  shortlist: LogoSpec[];
  /** Bumped on every save, so a stale tab can't overwrite newer work. */
  rev: number;
  createdAt: number;
  updatedAt: number;
}

export const MAX_LAYERS = 12;
export const MAX_SHORTLIST = 12;
export const MAX_NAME = 40;
export const MAX_SLOGAN = 60;
