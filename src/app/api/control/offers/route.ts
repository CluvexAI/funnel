// Control Center — Manage dynamic reseller offers (Admin only).
// GET: List all offers with live status, seat counters and claim stats.
// POST: Create or update an offer with validation and audit logging.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";
import { getOffer, getOfferBySlug, listOffers, saveOffer } from "@/lib/offers/store";
import { recordAudit } from "@/lib/admin/audit";
import { getRenewalOfferId } from "@/lib/payments/platform";
import { computeOfferStatus } from "@/lib/offers/status";
import { countSeatsTaken, countResellerClaims } from "@/lib/offers/eligibility";
import type { ResellerOffer } from "@/lib/offers/types";
import { cleanOfferContent } from "@/lib/offers/content";
import { cleanOfferDesign } from "@/lib/offers/design";

export const GET = adminRoute(async () => {
  await connection();
  const now = Date.now();
  const rawOffers = listOffers();

  const offers = rawOffers.map((o) => {
    const seatsTaken = countSeatsTaken(o.id, now);
    const claimCount = countResellerClaims(o.id);
    const status = computeOfferStatus(o, now, seatsTaken);
    return {
      ...o,
      computedStatus: status,
      seatsTaken,
      claimCount,
    };
  });

  return done({ offers, renewalOfferId: getRenewalOfferId() }, { headers: { "Cache-Control": "no-store" } });
});

export const POST = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;

  const b = r.body as Partial<ResellerOffer>;
  const slug = str(b.slug).toLowerCase().trim().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-");
  if (!slug) return failure({ error: "Offer slug is required (letters, numbers and hyphens only).", code: "invalid", status: 400 });

  const name = str(b.name).trim();
  if (!name) return failure({ error: "Offer name is required.", code: "invalid", status: 400 });

  const startsAt = typeof b.startsAt === "number" && Number.isFinite(b.startsAt) ? b.startsAt : Date.now();
  const endsAt = typeof b.endsAt === "number" && Number.isFinite(b.endsAt) ? b.endsAt : Date.now() + 7 * 86_400_000;
  if (endsAt <= startsAt) return failure({ error: "End date must be after the start date.", code: "invalid", status: 400 });

  const pricing = b.pricing;
  if (!pricing || typeof pricing.basePriceInr !== "number" || pricing.basePriceInr <= 0) {
    return failure({ error: "Base price in INR must be greater than 0.", code: "invalid", status: 400 });
  }

  const id = str(b.id) || `offer_${Date.now()}`;
  const taken = getOfferBySlug(slug);
  if (taken && taken.id !== id) return failure({ error: `The address /offer/${slug} is already used by "${taken.name}". Choose another slug.`, code: "duplicate", status: 409 });

  const offer: ResellerOffer = {
    id,
    slug,
    name,
    version: typeof b.version === "number" ? b.version : 1,
    enabled: b.enabled !== false,
    manuallyPaused: Boolean(b.manuallyPaused),
    startsAt,
    endsAt,
    pricing: {
      basePriceInr: Math.round(pricing.basePriceInr),
      gstPercent: typeof pricing.gstPercent === "number" ? pricing.gstPercent : 18,
      creditsGrant: Math.max(0, Math.round(pricing.creditsGrant || 0)),
      accessDays: Math.max(1, Math.round(pricing.accessDays || 365)),
    },
    audience: {
      type: b.audience?.type === "all" || b.audience?.type === "tags" || b.audience?.type === "ids" ? b.audience.type : "all-expired",
      tags: Array.isArray(b.audience?.tags) ? b.audience!.tags.map(String) : [],
      accountIds: Array.isArray(b.audience?.accountIds) ? b.audience!.accountIds.map(String) : [],
    },
    limits: {
      totalSeats: typeof b.limits?.totalSeats === "number" && b.limits.totalSeats > 0 ? Math.round(b.limits.totalSeats) : undefined,
      perAccountLimit: typeof b.limits?.perAccountLimit === "number" && b.limits.perAccountLimit > 0 ? Math.round(b.limits.perAccountLimit) : 1,
    },
    content: cleanOfferContent(b.content),
    design: cleanOfferDesign(b.design),
    draft: getOffer(id)?.draft,
    createdAt: typeof b.createdAt === "number" ? b.createdAt : Date.now(),
    updatedAt: Date.now(),
  };

  const isNew = !getOffer(id);
  const saved = saveOffer(offer, actor);
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: isNew ? "reseller-offer.create" : "reseller-offer.update", targetType: "reseller-offer", targetId: saved.id, reason: `${isNew ? "Created" : "Updated"} offer ${saved.name} (/offer/${saved.slug})` });
  return done({ offer: saved });
});
