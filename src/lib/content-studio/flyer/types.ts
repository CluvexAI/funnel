// Flyer Studio: the shapes it stores. A flyer variant is a typed FlyerSpec (a list of layers, never a composited image and never raw SVG): the browser draws it
// live and the server renders the same SVG for export (render-svg.ts), so what you edit is what you download. Text is always drawn by us, never by an image model.

export const CAMPAIGN_TYPES = ["offer", "product", "service", "event", "seasonal", "launch"] as const;
export type CampaignType = (typeof CAMPAIGN_TYPES)[number];
export const CAMPAIGN_LABEL: Record<CampaignType, string> = {
  offer: "Special offer or discount", product: "Product promotion", service: "Service promotion", event: "Event or announcement", seasonal: "Seasonal promotion", launch: "New launch",
};

export const ASPECT_KEYS = ["landscape", "square", "portrait"] as const;
export type FlyerAspect = (typeof ASPECT_KEYS)[number];
export const ASPECTS: Record<FlyerAspect, { w: number; h: number; name: string }> = {
  landscape: { w: 1200, h: 900, name: "Landscape 4:3 (Google Business)" },
  square: { w: 1200, h: 1200, name: "Square 1:1" },
  portrait: { w: 1080, h: 1350, name: "Portrait 4:5" },
};

export type ExportFormat = "png" | "jpg" | "webp";
export interface ExportPreset { id: "landscape" | "square" | "portrait" | "master"; aspect: FlyerAspect; w: number; h: number; name: string }
export const EXPORT_PRESETS: readonly ExportPreset[] = [
  { id: "landscape", aspect: "landscape", w: 1200, h: 900, name: "Landscape 1200×900 (Google Business)" },
  { id: "square", aspect: "square", w: 1200, h: 1200, name: "Square 1200×1200" },
  { id: "portrait", aspect: "portrait", w: 1080, h: 1350, name: "Portrait 1080×1350" },
  { id: "master", aspect: "landscape", w: 1600, h: 1200, name: "High-res master 1600×1200" },
];

export const STYLE_KEYS = ["bold", "premium", "clean", "playful"] as const;
export type FlyerStyle = (typeof STYLE_KEYS)[number];
export const SCHEME_KEYS = ["brand", "contrast", "warm", "cool", "dark", "light"] as const;
export type FlyerScheme = (typeof SCHEME_KEYS)[number];
export const FONT_KEYS = ["poppins", "jakarta", "manrope", "inter", "grotesk"] as const;
export type FlyerFont = (typeof FONT_KEYS)[number];

export const MAX_VARIATIONS = 5;
export const MIN_VARIATIONS = 3;
export const MAX_VARIANTS_KEPT = 30;
export const MAX_FLYERS_PER_PORTAL = 60;

/** The business details a flyer carries. Pre-filled from the portal; every field can be edited and saved as the portal's flyer profile. */
export interface FlyerProfile {
  businessName: string; category: string; description: string; website: string; phone: string; address: string;
  logo: string; primary: string; secondary: string; tagline: string;
}

export interface FlyerCampaign {
  type: CampaignType; title: string; mainOffer: string; price: string; discount: string; description: string; audience: string;
  startDate: string; endDate: string; cta: string; terms: string;
}

export interface FlyerDesign {
  style: FlyerStyle; scheme: FlyerScheme; font: FlyerFont; mood: string; variations: number;
  /** promotional: made art (labelled as an illustration). photo: the owner's own picture from the media library fills the picture slot. */
  mode: "promotional" | "photo";
  photoUrl: string;
}

export type TextRole = "headline" | "subheadline" | "offer" | "price" | "cta" | "business" | "terms" | "dates" | "contact" | "badge" | "label";
interface LayerBase { id: string; x: number; y: number; w: number; h: number; rotate: number; z: number; locked: boolean }
export interface TextLayer extends LayerBase {
  kind: "text"; role: TextRole; text: string; colour: string; align: "left" | "center" | "right"; weight: number; upper: boolean;
  /** Largest size in px at the design size; the renderer shrinks it until the text fits the box. */
  size: number; maxLines: number; stroke: number; strokeColour: string;
}
export interface ShapeLayer extends LayerBase { kind: "shape"; shape: "rect" | "round" | "circle" | "pill"; fill: string; opacity: number; radius: number }
export interface ImageLayer extends LayerBase {
  kind: "image"; src: string; fit: "cover" | "contain";
  /** illustration = AI or designed art; photo = the owner's real picture. AI art can never be a "photo". */
  origin: "photo" | "illustration";
}
export interface LogoLayer extends LayerBase { kind: "logo"; src: string }
export interface BackgroundLayer extends LayerBase {
  kind: "background"; art: "rays" | "orbs" | "stripes" | "grid" | "solid"; seed: number; darken: number;
  /** An image behind everything (AI art or a photo). Empty = designed art. */
  src: string; origin: "illustration" | "photo" | "designed";
}
export type Layer = TextLayer | ShapeLayer | ImageLayer | LogoLayer | BackgroundLayer;

export interface FlyerPalette { bg1: string; bg2: string; text: string; accent: string; accentText: string; muted: string }
export interface FlyerSpec { aspect: FlyerAspect; templateId: string; palette: FlyerPalette; schemeKey: FlyerScheme; font: FlyerFont; layers: Layer[]; safe: number }

export const QUALITY_CATEGORIES = ["visual", "marketing", "text", "branding", "offer", "image", "technical"] as const;
export type FlyerCategory = (typeof QUALITY_CATEGORIES)[number];
export const CATEGORY_MAX: Record<FlyerCategory, number> = { visual: 20, marketing: 20, text: 15, branding: 15, offer: 10, image: 10, technical: 10 };
export const CATEGORY_LABEL: Record<FlyerCategory, string> = { visual: "Visual design", marketing: "Marketing effectiveness", text: "Text and typography", branding: "Business branding", offer: "Offer and CTA clarity", image: "Image quality", technical: "Technical compliance" };
export type FlyerGrade = "excellent" | "good" | "average" | "poor";
export type FlyerDecision = "approve" | "approve_with_suggestions" | "improve" | "regenerate" | "rejected";
export interface FlyerCheck { id: string; category: FlyerCategory; label: string; max: number; score: number | null; source: "measured" | "estimated" | "model"; note?: string }
/** A problem that overrides the score: a flyer with one of these is never approved. */
export interface FlyerRejection { id: string; label: string; detail: string }
export interface FlyerQuality {
  total: number; grade: FlyerGrade; decision: FlyerDecision;
  categories: Record<FlyerCategory, { score: number; max: number }>;
  checks: FlyerCheck[]; rejections: FlyerRejection[]; suggestions: string[];
  measured: boolean; reviewedBy: "model" | "rules"; autoFixes: string[]; history: number[]; checkedAt: number;
}

export interface FlyerExport { id: string; preset: ExportPreset["id"]; format: ExportFormat; url: string; mediaId: string; bytes: number; width: number; height: number; at: number }
export interface FlyerVariant {
  id: string; spec: FlyerSpec; quality?: FlyerQuality; favourite: boolean; exports: FlyerExport[];
  /** Why the background is what it is ("AI image was not available, so designed art was used"). */
  note: string;
  /** Idempotency key of the job that made it. */
  jobKey: string;
  attachedTo?: { postVariantId: string; mediaId: string; at: number };
  createdAt: number;
}
export type FlyerStatus = "draft" | "generating" | "ready" | "failed";
export interface FlyerProject {
  id: string; portalId: string; name: string; profile: FlyerProfile; campaign: FlyerCampaign; design: FlyerDesign;
  status: FlyerStatus; error?: string; variants: FlyerVariant[];
  /** Job keys already charged, so a retry never charges twice. */
  charged: string[];
  /** The key and time of the run in progress (a stale one can be started again). */
  job?: { key: string; at: number };
  rev: number; createdAt: number; updatedAt: number;
}

export interface SavedOffer {
  id: string; portalId: string; headline: string; subheadline: string; offerLine: string; discount: string; cta: string; terms: string; validDays: number; createdAt: number;
}

export const CTR_NOTE = "Marketing effectiveness is an estimate of creative quality, not a prediction of results.";
