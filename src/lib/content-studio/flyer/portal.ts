// What Flyer Studio knows about a portal before the owner types anything: the business details, the brand colours and logo, and the names of what it sells.
// The catalogue names limit what an offer may mention (offers.ts), so a flyer never promotes something the business does not offer.

import { findPortal, findSettings, getPortalsDb } from "@/lib/client-portals/store";
import type { FlyerCampaign, FlyerDesign, FlyerProfile } from "./types";

const HEX = /^#[0-9a-fA-F]{6}$/;

export function portalProfile(portalId: string): { profile: FlyerProfile; catalogue: string[]; found: boolean } {
  const db = getPortalsDb();
  const portal = findPortal(db, portalId);
  const settings = findSettings(db, portalId);
  const b = settings?.branding;
  const profile: FlyerProfile = {
    businessName: portal?.businessName ?? "", category: portal?.niche ?? "", description: "", website: portal?.website ?? "", phone: portal?.phone ?? "",
    address: [portal?.address, portal?.city].filter(Boolean).join(", "), logo: b?.logoUrl && /^\/api\/uploads\//.test(b.logoUrl) ? b.logoUrl : "",
    primary: b?.primary && HEX.test(b.primary) ? b.primary.toUpperCase() : "", secondary: "", tagline: b?.tagline ?? "",
  };
  const catalogue = db.products.filter((p) => p.portalId === portalId && p.status !== "draft").map((p) => p.name).filter(Boolean).slice(0, 12);
  return { profile, catalogue, found: !!portal };
}

export const defaultCampaign = (): FlyerCampaign => ({ type: "offer", title: "", mainOffer: "", price: "", discount: "", description: "", audience: "", startDate: "", endDate: "", cta: "", terms: "" });
export const defaultDesign = (): FlyerDesign => ({ style: "bold", scheme: "contrast", font: "poppins", mood: "", variations: 4, mode: "promotional", photoUrl: "" });
