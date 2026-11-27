// Reseller Offers — document storage. One global document: docIO("reseller-offers", "RESELLER_OFFERS_STORE_PATH", "reseller-offers-store.json").

import { docIO } from "@/lib/insforge/doc-store";
import type { ResellerOffer } from "./types";
import { cleanOfferContent, defaultContent, upgradeContent } from "./content";
import { cleanOfferDesign, defaultDesign } from "./design";

export { defaultContent };

interface Db {
  version: 1;
  offers: Record<string, ResellerOffer>;
}

const io = docIO("reseller-offers", "RESELLER_OFFERS_STORE_PATH", "reseller-offers-store.json");

const asObj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** An offer saved by the earlier draft of this feature (price / grant / limits.perReseller) is read in the shape used now; one that cannot be read is dropped. */
function upgrade(raw: unknown): ResellerOffer | null {
  const o = asObj(raw);
  if (typeof o.id !== "string" || typeof o.slug !== "string") return null;
  if (o.pricing && typeof o.pricing === "object") {
    const cur = o as unknown as ResellerOffer;
    const draft = asObj(o.draft);
    return {
      ...cur,
      manuallyPaused: Boolean(cur.manuallyPaused),
      content: upgradeContent(o.content),
      design: cleanOfferDesign(o.design),
      draft: o.draft && typeof o.draft === "object" ? { content: upgradeContent(draft.content), design: cleanOfferDesign(draft.design), savedAt: Number(draft.savedAt) || 0 } : undefined,
    };
  }
  if (o.id === "off_seed_16oct") return null; // the sample offer the earlier draft created by itself
  const price = asObj(o.price), grant = asObj(o.grant), limits = asObj(o.limits), audience = asObj(o.audience);
  const base = Number(price.baseInr);
  if (!(base > 0)) return null;
  const mode = audience.mode;
  return {
    id: o.id, slug: o.slug, name: String(o.name ?? o.slug), version: Number(o.version) || 1, enabled: o.enabled !== false, manuallyPaused: false,
    startsAt: Number(o.startsAt) || Date.now(), endsAt: Number(o.endsAt) || Date.now() + 7 * 86_400_000,
    pricing: { basePriceInr: base, gstPercent: Number(price.gstPercent) || 18, creditsGrant: Math.max(0, Number(grant.credits) || 0), accessDays: Math.max(1, Number(grant.accessDays) || 365) },
    audience: { type: mode === "tags" || mode === "ids" ? mode : "all-expired", tags: Array.isArray(audience.tags) ? audience.tags.map(String) : [], accountIds: Array.isArray(audience.resellerIds) ? audience.resellerIds.map(String) : [] },
    limits: { totalSeats: Number(limits.totalSeats) > 0 ? Number(limits.totalSeats) : undefined, perAccountLimit: Math.max(1, Number(limits.perReseller) || 1) },
    content: defaultContent(), design: defaultDesign(),
    createdAt: Number(o.createdAt) || Date.now(), updatedAt: Number(o.updatedAt) || Date.now(), updatedBy: typeof o.updatedBy === "string" ? o.updatedBy : undefined,
  };
}

function load(): Db {
  const raw = asObj(io.read());
  const offers: Record<string, ResellerOffer> = {};
  for (const v of Object.values(asObj(raw.offers))) {
    const o = upgrade(v);
    if (o) offers[o.id] = o;
  }
  return { version: 1, offers };
}

export function listOffers(): ResellerOffer[] {
  return Object.values(load().offers).sort((a, b) => b.createdAt - a.createdAt);
}

export function getOffer(id: string): ResellerOffer | null {
  return load().offers[id] ?? null;
}

export function getOfferBySlug(slug: string): ResellerOffer | null {
  const s = slug.trim().toLowerCase();
  return Object.values(load().offers).find((o) => o.slug.toLowerCase() === s) ?? null;
}

/** Create or replace an offer. A new id starts at version 1; saving an existing one bumps its version. */
export function saveOffer(offer: ResellerOffer, actor: { id: string } | string = "system"): ResellerOffer {
  const db = load();
  const existing = db.offers[offer.id];
  const saved: ResellerOffer = {
    ...offer,
    content: cleanOfferContent(offer.content),
    design: cleanOfferDesign(offer.design),
    draft: offer.draft ? { content: cleanOfferContent(offer.draft.content), design: cleanOfferDesign(offer.draft.design), savedAt: offer.draft.savedAt || Date.now() } : undefined,
    slug: offer.slug.trim().toLowerCase(),
    version: existing ? existing.version + 1 : Math.max(1, offer.version || 1),
    createdAt: existing?.createdAt ?? offer.createdAt ?? Date.now(),
    updatedAt: Date.now(),
    updatedBy: typeof actor === "string" ? actor : actor.id,
  };
  db.offers[saved.id] = saved;
  io.write(db);
  return saved;
}

export function deleteOffer(id: string, _actor?: { id: string } | string): boolean {
  const db = load();
  if (!db.offers[id]) return false;
  delete db.offers[id];
  io.write(db);
  return true;
}

/** Keep edits in progress. The public page does not change: it shows `content` and `design` until the draft is published. Does not bump the version. */
export function saveDraft(id: string, input: { content: unknown; design: unknown }, now = Date.now()): ResellerOffer | null {
  const db = load();
  const cur = db.offers[id];
  if (!cur) return null;
  cur.draft = { content: cleanOfferContent(input.content), design: cleanOfferDesign(input.design), savedAt: now };
  io.write(db);
  return cur;
}

/** "Update live": the draft becomes the published writing and look, the version goes up, the draft is cleared. Returns the offer before and after. */
export function publishDraft(id: string, actor: { id: string } | string = "system", now = Date.now()): { before: ResellerOffer; after: ResellerOffer } | null {
  const db = load();
  const cur = db.offers[id];
  if (!cur || !cur.draft) return null;
  const before = structuredClone(cur);
  const after: ResellerOffer = { ...cur, content: cur.draft.content, design: cur.draft.design, draft: undefined, version: cur.version + 1, updatedAt: now, updatedBy: typeof actor === "string" ? actor : actor.id };
  db.offers[id] = after;
  io.write(db);
  return { before, after };
}

/** Drop the draft: the editor goes back to what is live. */
export function discardDraft(id: string): ResellerOffer | null {
  const db = load();
  const cur = db.offers[id];
  if (!cur) return null;
  cur.draft = undefined;
  io.write(db);
  return cur;
}
