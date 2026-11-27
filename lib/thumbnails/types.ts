// YouTube Thumbnail Generator: the shapes it stores. A variant is a typed ThumbnailSpec (never a composited image and never raw SVG): the same spec
// is drawn live in the browser and rendered on the server for export (render-svg.ts), so what you edit is what you download.

/** The design space: layouts are drawn on 1280 x 720 (YouTube's 16:9) and scaled to the chosen aspect ratio. */
export const THUMB_W = 1280;
export const THUMB_H = 720;

export const ASPECT_KEYS = ["16:9", "1:1", "4:5", "9:16"] as const;
export type AspectKey = (typeof ASPECT_KEYS)[number];
export interface AspectInfo { w: number; h: number; name: string; use: string }
/** Export sizes. 16:9 is YouTube's own size; the others are the usual sizes for posts and vertical video covers. */
export const ASPECTS: Record<AspectKey, AspectInfo> = {
  "16:9": { w: 1280, h: 720, name: "YouTube 16:9", use: "YouTube video thumbnail" },
  "1:1": { w: 1080, h: 1080, name: "Square 1:1", use: "Instagram, Facebook and LinkedIn posts" },
  "4:5": { w: 1080, h: 1350, name: "Portrait 4:5", use: "Instagram and Facebook feed" },
  "9:16": { w: 1080, h: 1920, name: "Vertical 9:16", use: "YouTube Shorts, Reels and TikTok covers" },
};
export const dimsOf = (s: { aspect?: AspectKey }): AspectInfo => ASPECTS[s.aspect ?? "16:9"];
export const MAX_FILE_BYTES = 2 * 1024 * 1024; // YouTube's limit for a custom thumbnail
export const MAX_VARIANTS_KEPT = 24;
export const MAX_NAME = 60;
export const MAX_TITLE = 100;

export const HOOK_ANGLES = ["curiosity", "claim", "number", "before-after", "question", "warning", "how-to"] as const;
export type HookAngle = (typeof HOOK_ANGLES)[number];
export const ANGLE_LABEL: Record<HookAngle, string> = { curiosity: "Curiosity gap", claim: "Bold claim", number: "Number", "before-after": "Before and after", question: "Question", warning: "Warning", "how-to": "How to" };

export const LAYOUT_KEYS = ["face-left", "face-right", "big-center", "number-badge", "object-hero", "minimal-word"] as const;
export type LayoutKey = (typeof LAYOUT_KEYS)[number];

export const PALETTE_KEYS = ["brand", "contrast", "warm", "cool", "dark", "light"] as const;
export type PaletteKey = (typeof PALETTE_KEYS)[number];

export const PRESET_KEYS = ["creator", "tutorial", "business", "podcast", "gaming", "minimal"] as const;
export type PresetKey = (typeof PRESET_KEYS)[number];

export const FONT_KEYS = ["poppins", "jakarta", "manrope", "inter", "grotesk"] as const;
export type FontKey = (typeof FONT_KEYS)[number];

export const DESIGNED_ART = ["rays", "orbs", "stripes", "grid"] as const;
export type DesignedArt = (typeof DESIGNED_ART)[number];

export const BACKGROUND_SOURCES = ["upload", "ai", "designed"] as const;
export type BackgroundSource = (typeof BACKGROUND_SOURCES)[number];

/** Seven colours that make a look. All #rrggbb. */
export interface Palette { bg1: string; bg2: string; text: string; stroke: string; accent: string; accentText: string; badge: string }

export type Emphasis = "box" | "underline" | "none";
export type BadgeKind = "number" | "arrow" | "circle" | "label";
export interface Badge { kind: BadgeKind; text: string; x: number; y: number; scale: number }

export type Background =
  | { kind: "image"; src: string; x: number; y: number; zoom: number; blur: number; darken: number }
  | { kind: "designed"; art: DesignedArt; seed: number; darken: number };

/** A picture the user added (a product shot, a screenshot, a logo): placed by its centre, sized by its width, drawn above the face and below the text. */
export type ImageShape = "rect" | "rounded" | "round";
export interface ImageLayer {
  src: string;
  /** Centre, as a fraction of the canvas (0 to 1). */
  x: number; y: number;
  /** Width as a fraction of the canvas width. */
  w: number;
  /** Width divided by height of the picture, so the box keeps its shape. */
  ar: number;
  rotate: number;
  shape: ImageShape;
  border: boolean;
  /** When the box is stretched to a different shape than the picture: false crops the picture to fill it, true squeezes the whole picture into it. */
  stretch?: boolean;
}
export const MAX_IMAGES = 4;

export interface ThumbnailSpec {
  layout: LayoutKey;
  paletteKey: PaletteKey;
  palette: Palette;
  /** The colour theme last applied (a key of COLOUR_THEMES), so the editor can mark it. Empty when the colours were set by hand. */
  theme?: string;
  /** The shape of the picture. Missing (older designs) means 16:9. */
  aspect?: AspectKey;
  hook: string[];
  highlight: string;
  emphasis: Emphasis;
  font: FontKey;
  text: { upper: boolean; strokeWidth: number; shadow: boolean; align: "left" | "center" | "right"; scale: number };
  background: Background;
  face?: { src: string; scale: number; offsetY: number };
  /** Pictures the user added. Missing on older designs. */
  images?: ImageLayer[];
  badges: Badge[];
  logo: string; // "" = none, otherwise an /api/uploads/... or /api/sync/... path
}

export interface VariantScore { total: number; checks: { id: string; level: "ok" | "warn" | "fail"; tip: string }[] }

export interface ThumbnailVariant {
  id: string;
  spec: ThumbnailSpec;
  angle: HookAngle;
  origin: "model" | "rules";
  /** Why the background is what it is, e.g. "AI image was not available, so designed art was used". */
  note: string;
  reason: string;
  score: VariantScore;
  favourite: boolean;
  exportUrl?: string;
  createdAt: number;
}

export interface ThumbnailBrief {
  title: string;
  description: string;
  niche: string;
  language: string;
  preset: PresetKey;
  brandKit: boolean;
  /** #rrggbb from the agency brand, used by the "brand" palette. */
  brandPrimary: string;
  brandSecondary: string;
  logo: string;
  background: BackgroundSource;
  faceImage: string;
  sourceImages: string[];
  /** Pictures the user wants on every variant (a product, a screenshot, a logo), with their proportions. Placed beside the text; the editor moves them. */
  overlayImages?: { src: string; ar: number }[];
  /** The shape the variants are made in. Missing means 16:9. */
  aspect?: AspectKey;
}

export interface ThumbnailProject {
  id: string;
  name: string;
  brief: ThumbnailBrief;
  variants: ThumbnailVariant[];
  status: "draft" | "generating" | "ready" | "failed";
  error?: string;
  published?: { videoId: string; variantId: string; at: number };
  rev: number;
  createdAt: number;
  updatedAt: number;
}
