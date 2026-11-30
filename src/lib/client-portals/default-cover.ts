// A store with no cover picture of its own still gets a real banner photo that fits its kind of business, instead of a bare
// gradient. The owner's own cover (uploaded, or made by the AI Content Agent) always wins; this is only the fallback.
// Photos are remote (like the default product photos in ai-products.ts) and are shown darkened so the logo and title read.

import { classifyIndustry } from "./ai-products";

const photo = (id: string) => `https://images.unsplash.com/photo-${id}?w=1600&h=640&auto=format&fit=crop&q=75`;

/** Keyed by the create-flow category id (lib/client-portals/categories.ts). */
const BY_CATEGORY: Record<string, string> = {
  restaurant: photo("1517248135467-4c7edcad34c4"), // moody restaurant interior
  retail: photo("1441986300917-64674bd600d8"), // boutique shelves
  salon: photo("1600948836101-f9ffda59d250"), // dark salon with mirrors
  fitness: photo("1534438327276-14e5300c3a48"), // gym dumbbell rack
  agency: photo("1496181133206-80ce9b88a853"), // neon-lit laptop keys
  coaching: photo("1556761175-5973dc0f32e7"), // coaching session
  clinic: photo("1576091160399-112ba8d25d1d"), // doctor with stethoscope
  education: photo("1503676260728-1c00da094a0b"), // books and blocks
  property: photo("1560518883-ce09059eeffa"), // house and keys
  pest: photo("1581578731548-c64695cc6952"), // home service at a window
  home: photo("1581578731548-c64695cc6952"),
};

/** A neutral professional photo for businesses that fit no category above. */
const GENERIC = photo("1519389950473-47ba0277781c");

export function defaultCoverUrl(input: { category?: string | null; niche?: string | null }): string {
  const byCategory = input.category ? BY_CATEGORY[input.category] : undefined;
  if (byCategory) return byCategory;
  // Custom business type ("Other"): read the niche text.
  const niche = input.niche ?? "";
  const industry = classifyIndustry({ prompt: "", portalNiche: niche, categoryHint: niche });
  if (industry) return BY_CATEGORY[industry] ?? GENERIC;
  return GENERIC;
}

/** Fallback photos are darkened a little so the logo card and store name stay readable on them. */
export const DEFAULT_COVER_FILTER = "brightness(0.72) saturate(1.05)";
