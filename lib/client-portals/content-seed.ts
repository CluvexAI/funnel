// Seeds the Content Studio for a new portal (parity F-24): a brand profile and
// default settings, so the Content Studio tab opens ready instead of empty. The
// Content Studio keeps its own store file, so this is a separate (idempotent)
// write — it never overwrites a profile the owner already edited.

import { defaultBrandProfile, defaultSettings, findBrandProfile, findSettings, getCsDb, mutateCsDb } from "@/lib/content-studio/store";
import { categoryForPortal } from "./defaults";
import type { ClientPortal } from "./types";
import type { ParityExternal } from "./parity";

export function seedBrandProfile(portal: ClientPortal, now: number = Date.now()): void {
  const cat = categoryForPortal(portal);
  mutateCsDb((db) => {
    if (!findBrandProfile(db, portal.id)) {
      const city = portal.city.trim();
      const base = defaultBrandProfile(portal.id, now);
      db.brandProfiles.push({
        ...base,
        industry: cat.label,
        audience: city ? `Customers in and around ${city}` : "Local customers",
        voice: "Friendly, clear and helpful — plain words, no jargon.",
        hashtags: [cat.label.split(/[\s/&]+/)[0], city, portal.businessName.replace(/[^\p{L}\p{N}]/gu, "")].filter(Boolean),
        ctaDefaults: [`Message ${portal.businessName} on WhatsApp to ${cat.sellMode === "instant" ? "order today" : "get started"}.`],
      });
    }
    if (!findSettings(db, portal.id)) db.settings.push(defaultSettings(portal.id, portal.timezone || "Asia/Kolkata", now));
  });
}

/** The cross-store facts the parity check needs. */
export function parityExternal(portalId: string): ParityExternal {
  return { brandProfile: findBrandProfile(getCsDb(), portalId) != null };
}
