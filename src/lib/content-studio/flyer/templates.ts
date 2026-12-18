// The eight flyer templates. A template decides WHERE things go (as fractions of the canvas, per shape) and how the page is decorated; compose.ts fills it with the
// brief's words. Landscape uses a side-by-side arrangement, square and portrait stack the same parts, so every template works in all three shapes.

import type { CampaignType, FlyerAspect } from "./types";

export interface Box { x: number; y: number; w: number; h: number }
export interface Arrangement {
  align: "left" | "center";
  headline: Box; sub: Box; offer: Box; price: Box; cta: Box; business: Box; dates: Box; contact: Box; terms: Box; logo: Box; badge: Box;
  /** The picture slot (the owner's photo, or the illustration's focus). */
  hero: Box;
  /** A card behind the words, so they stay readable on any picture. */
  panel: Box | null;
  /** A band across the bottom or top that holds the call to action. */
  band: Box | null;
}
export interface Template {
  id: string; name: string; blurb: string; kinds: readonly CampaignType[];
  art: "rays" | "orbs" | "stripes" | "grid" | "solid";
  /** The palette keys it looks best in, first = preferred. */
  schemes: readonly string[];
  /** 1 = normal; bigger headline for the bold templates. */
  headlineScale: number; upper: boolean; heroShape: "rect" | "round" | "circle";
  arrange: (a: FlyerAspect) => Arrangement;
}

const B = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h });

/** Words on the left, picture on the right (landscape). */
const splitLeft = (): Arrangement => ({
  align: "left", logo: B(0.05, 0.05, 0.18, 0.1), headline: B(0.05, 0.2, 0.52, 0.27), sub: B(0.05, 0.48, 0.5, 0.1), offer: B(0.05, 0.6, 0.5, 0.08), price: B(0.05, 0.69, 0.3, 0.08),
  cta: B(0.05, 0.79, 0.26, 0.09), business: B(0.05, 0.9, 0.4, 0.05), dates: B(0.34, 0.8, 0.32, 0.07), contact: B(0.5, 0.89, 0.45, 0.045), terms: B(0.5, 0.945, 0.45, 0.03),
  hero: B(0.6, 0.12, 0.35, 0.62), badge: B(0.84, 0.1, 0.14, 0.19), panel: B(0.03, 0.17, 0.57, 0.74), band: null,
});
const splitRight = (): Arrangement => ({ ...splitLeft(), hero: B(0.05, 0.12, 0.35, 0.62), headline: B(0.45, 0.2, 0.5, 0.27), sub: B(0.45, 0.48, 0.5, 0.1), offer: B(0.45, 0.6, 0.5, 0.08), price: B(0.45, 0.69, 0.3, 0.08), cta: B(0.45, 0.79, 0.26, 0.09), dates: B(0.73, 0.8, 0.23, 0.07), business: B(0.45, 0.9, 0.3, 0.05), contact: B(0.05, 0.9, 0.38, 0.05), terms: B(0.05, 0.945, 0.9, 0.03), badge: B(0.04, 0.1, 0.14, 0.19), logo: B(0.8, 0.05, 0.15, 0.1), panel: B(0.42, 0.17, 0.55, 0.74), band: null });
/** Everything stacked and centred (square, portrait, and the centred landscape templates). */
const stack = (tall: boolean): Arrangement => ({
  align: "center", logo: B(0.38, 0.04, 0.24, 0.07), headline: B(0.08, tall ? 0.38 : 0.34, 0.84, tall ? 0.16 : 0.2), sub: B(0.1, tall ? 0.55 : 0.55, 0.8, 0.06), offer: B(0.1, tall ? 0.62 : 0.62, 0.8, 0.05),
  price: B(0.3, tall ? 0.68 : 0.68, 0.4, 0.06), cta: B(0.3, tall ? 0.77 : 0.77, 0.4, 0.07), business: B(0.1, 0.89, 0.8, 0.04), dates: B(0.1, tall ? 0.84 : 0.84, 0.8, 0.04), contact: B(0.1, 0.925, 0.8, 0.03), terms: B(0.1, 0.955, 0.8, 0.025),
  hero: B(0.22, 0.12, 0.56, tall ? 0.22 : 0.19), badge: B(0.72, tall ? 0.1 : 0.08, 0.2, tall ? 0.11 : 0.15), panel: B(0.05, tall ? 0.35 : 0.31, 0.9, tall ? 0.46 : 0.5), band: null,
});
const bannerBottom = (a: FlyerAspect): Arrangement => ({ ...(a === "landscape" ? splitLeft() : stack(a === "portrait")), band: a === "landscape" ? B(0, 0.76, 1, 0.24) : B(0, 0.74, 1, 0.26) });

const arrangeBy = (landscape: () => Arrangement, other: (tall: boolean) => Arrangement) => (a: FlyerAspect): Arrangement => (a === "landscape" ? landscape() : other(a === "portrait"));

export const TEMPLATES: readonly Template[] = [
  { id: "promo", name: "Bold promotion", blurb: "Big headline, discount burst, strong button.", kinds: ["offer", "seasonal", "launch"], art: "rays", schemes: ["contrast", "warm", "cool"], headlineScale: 1.15, upper: true, heroShape: "round", arrange: arrangeBy(splitLeft, stack) },
  { id: "premium", name: "Premium", blurb: "Dark, quiet and elegant. One clear message.", kinds: ["service", "launch", "product"], art: "solid", schemes: ["dark", "light", "contrast"], headlineScale: 0.95, upper: false, heroShape: "rect", arrange: arrangeBy(splitRight, stack) },
  { id: "product", name: "Product showcase", blurb: "The product picture first, then the price.", kinds: ["product", "offer", "launch"], art: "orbs", schemes: ["light", "warm", "cool"], headlineScale: 1, upper: false, heroShape: "round", arrange: arrangeBy(splitRight, stack) },
  { id: "service", name: "Service card", blurb: "A clean card that explains the service and how to book.", kinds: ["service", "offer", "event"], art: "grid", schemes: ["light", "cool", "dark"], headlineScale: 1, upper: false, heroShape: "rect", arrange: arrangeBy(splitLeft, stack) },
  { id: "seasonal", name: "Seasonal", blurb: "Warm colours and rays for a limited-time push.", kinds: ["seasonal", "offer", "event"], art: "rays", schemes: ["warm", "contrast", "cool"], headlineScale: 1.1, upper: true, heroShape: "circle", arrange: arrangeBy(() => ({ ...stack(false), hero: B(0.62, 0.15, 0.3, 0.4), headline: B(0.06, 0.2, 0.52, 0.3), sub: B(0.06, 0.52, 0.5, 0.1), offer: B(0.06, 0.64, 0.5, 0.08), price: B(0.06, 0.73, 0.3, 0.08), cta: B(0.06, 0.82, 0.26, 0.09), align: "left", panel: null, badge: B(0.78, 0.55, 0.18, 0.25), logo: B(0.06, 0.05, 0.18, 0.1), business: B(0.38, 0.84, 0.5, 0.05), dates: B(0.38, 0.9, 0.5, 0.05), contact: B(0.06, 0.925, 0.6, 0.03), terms: B(0.06, 0.955, 0.88, 0.025) }), stack) },
  { id: "event", name: "Event or announcement", blurb: "The date takes centre stage.", kinds: ["event", "launch", "seasonal"], art: "stripes", schemes: ["cool", "contrast", "dark"], headlineScale: 1.05, upper: true, heroShape: "rect", arrange: arrangeBy(() => ({ ...bannerBottom("landscape"), cta: B(0.05, 0.8, 0.24, 0.09), dates: B(0.05, 0.6, 0.5, 0.1), offer: B(0.05, 0.71, 0.5, 0.06) }), (t) => bannerBottom(t ? "portrait" : "square")) },
  { id: "spotlight", name: "Spotlight", blurb: "One round picture in the spotlight, words around it.", kinds: ["product", "service", "launch"], art: "orbs", schemes: ["dark", "warm", "light"], headlineScale: 1, upper: false, heroShape: "circle", arrange: arrangeBy(splitRight, stack) },
  { id: "trust", name: "Business first", blurb: "Your name and contact details lead; the offer sits in a card.", kinds: ["service", "offer", "event"], art: "grid", schemes: ["light", "cool", "dark"], headlineScale: 0.95, upper: false, heroShape: "rect", arrange: arrangeBy(() => ({ ...splitLeft(), business: B(0.05, 0.12, 0.5, 0.07), logo: B(0.05, 0.03, 0.16, 0.08), headline: B(0.05, 0.24, 0.52, 0.25), contact: B(0.05, 0.88, 0.9, 0.05), terms: B(0.05, 0.945, 0.9, 0.035) }), stack) },
];

export const templateById = (id: string): Template => TEMPLATES.find((t) => t.id === id) ?? TEMPLATES[0];
