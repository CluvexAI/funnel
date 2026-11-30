// Instant Ad Builder — the "business analyst" step that runs BEFORE any ad copy or image is made.
// It reuses the Client Portals 360° research (Google Business Profile + website + web, see business-profile.ts) so
// ads only talk about, and only show, what the business really offers. Results are cached per portal for a while
// because the research calls are slow and the builder asks for copy and image back to back.

import { researchBusiness, type BusinessProfile } from "./business-profile";
import { nicheProfile } from "./ad-text";
import { CATEGORIES, categoryById } from "./categories";

const TTL_MS = 6 * 60 * 60 * 1000;
const TTL_EMPTY_MS = 10 * 60 * 1000; // evidence-free result: try again sooner
const cache = new Map<string, { at: number; profile: BusinessProfile }>();

export interface AdPortalFacts {
  id: string;
  businessName: string;
  city: string;
  niche: string;
  category?: string;
}

/** The business the ad is for: the Ad Portal account's own business profile wins over the portal's, when given. */
export function adBusinessFrom(
  portal: { businessName: string; city: string; category?: string },
  override: unknown,
): { businessName: string; city: string; category: string | undefined } {
  const o = override && typeof override === "object" ? (override as { name?: unknown; city?: unknown }) : {};
  const name = typeof o.name === "string" ? o.name.replace(/\s+/g, " ").trim().slice(0, 80) : "";
  const city = typeof o.city === "string" ? o.city.replace(/\s+/g, " ").trim().slice(0, 80) : "";
  const businessName = name || portal.businessName;
  // The portal's category only describes the portal's own business.
  return { businessName, city: city || (name ? "" : portal.city), category: name && name !== portal.businessName ? undefined : portal.category };
}

/** What the browser may see of the research: no contact details, no raw evidence. */
export interface AdAnalysis {
  gmbCategory: string;
  offerings: string[];
  notOffered: string[];
  summary: string;
  confidence: number;
  sources: BusinessProfile["sources"];
}

export async function analyzeForAds(
  portal: AdPortalFacts,
  niche: string,
  research: typeof researchBusiness = researchBusiness,
  now: number = Date.now(),
): Promise<BusinessProfile> {
  const key = `${portal.id}|${portal.businessName.trim().toLowerCase()}|${niche.trim().toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && now - hit.at < (hit.profile.confidence > 0 ? TTL_MS : TTL_EMPTY_MS)) return hit.profile;
  const cat = categoryById(portal.category) ?? CATEGORIES[0];
  const profile = await research({ businessName: portal.businessName, city: portal.city, prompt: niche, cat });
  cache.set(key, { at: now, profile });
  return profile;
}

export function publicAnalysis(p: BusinessProfile): AdAnalysis {
  return {
    gmbCategory: p.gmbCategory,
    offerings: p.offerings.slice(0, 6),
    notOffered: p.notOffered.slice(0, 6),
    summary: p.summary.slice(0, 280),
    confidence: p.confidence,
    sources: p.sources,
  };
}

/** Scene description for the ad image: only what the business really offers, never what it doesn't. */
export function imageScene(p: BusinessProfile | null, offer: string, niche: string): string {
  const parts = [
    `Scene: ${nicheProfile(niche).visual}.`,
    `It should suit this offer: "${offer.slice(0, 120)}" for a ${niche} business.`,
    "Natural, believable, high-quality commercial photography with one clear focal point and room at the bottom for a headline.",
  ];
  if (p?.offerings.length) parts.push(`Depict only things from: ${p.offerings.slice(0, 4).join(", ")}.`);
  if (p?.notOffered.length) parts.push(`Never show: ${p.notOffered.slice(0, 6).join(", ")}.`);
  return parts.join(" ");
}

/** Test seam. */
export function resetAdBriefCache(): void {
  cache.clear();
}
