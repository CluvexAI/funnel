// Control Center — Manage dynamic reseller offers (Admin only).
// GET: List all offers with live status, seat counters and claim stats.
// POST: Create or update an offer with validation and audit logging.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";
import { listOffers, saveOffer } from "@/lib/offers/store";
import { computeOfferStatus } from "@/lib/offers/status";
import { countSeatsTaken, countResellerClaims } from "@/lib/offers/eligibility";
import type { ResellerOffer } from "@/lib/offers/types";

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

  return done({ offers }, { headers: { "Cache-Control": "no-store" } });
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

  const offer: ResellerOffer = {
    id: str(b.id) || `offer_${Date.now()}`,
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
      type: b.audience?.type === "tags" || b.audience?.type === "ids" ? b.audience.type : "all-expired",
      tags: Array.isArray(b.audience?.tags) ? b.audience!.tags.map(String) : [],
      accountIds: Array.isArray(b.audience?.accountIds) ? b.audience!.accountIds.map(String) : [],
    },
    limits: {
      totalSeats: typeof b.limits?.totalSeats === "number" && b.limits.totalSeats > 0 ? Math.round(b.limits.totalSeats) : undefined,
      perAccountLimit: typeof b.limits?.perAccountLimit === "number" && b.limits.perAccountLimit > 0 ? Math.round(b.limits.perAccountLimit) : 1,
    },
    content: {
      badgeText: str(b.content?.badgeText) || "Reserve and only for our 16 October Reseller",
      topBannerText: str(b.content?.topBannerText) || "ONLY 10 SPOTS FOR OUR 16 OCT RESELLER BATCH",
      headline: str(b.content?.headline) || "BUY ₹75,000 CREDITS. GET 1 YEAR FREE.",
      subheadline: str(b.content?.subheadline) || "For just 10 resellers from our 16 October batch: 12 full months of software access free when you secure ₹75,000 worth of client service credits.",
      ticketDateText: str(b.content?.ticketDateText) || "16 OCT",
      ticketLabel: str(b.content?.ticketLabel) || "RESELLER TICKET",
      ticketSubtitle: str(b.content?.ticketSubtitle) || "16th Oct to 21st Oct",
      founderCommitment: b.content?.founderCommitment ?? {
        enabled: true,
        title: "Mr. Kalirl Will Work With You Personally Until Your First 3 Sales",
        subtitle: "Direct 1-on-1 access via WhatsApp & weekly strategy reviews to ensure you achieve positive ROI.",
        items: [
          { title: "Direct WhatsApp", description: "Personal support whenever you get stuck or need quick advice.", icon: "phone" },
          { title: "Pitch Review", description: "We review your client proposals before you send them out.", icon: "chat" },
          { title: "Spot 1-1 Review", description: "Bi-weekly strategy check-in to close high-ticket clients.", icon: "eye" },
        ],
      },
      calculator: b.content?.calculator ?? {
        enabled: true,
        heading: "How Fast Do You Get Your Money Back?",
        defaultClients: 4,
        avgPricePerClient: 25000,
        subtext: "At 4 clients/mo charging an average of ₹25,000/mo you break even in Month 1 itself. Everything after is 100% pure profit.",
      },
      highlights: Array.isArray(b.content?.highlights) && b.content!.highlights.length > 0
        ? b.content!.highlights.map(String)
        : [
            "₹75,000 Credits — never expire, use for any client",
            "1 year software access (worth ₹1,50,000) — 100% free",
            "Unlimited client portals + White label domain",
            "Full Marketing Engine — Lead Finder, AI Creatives",
            "Keep 100% of client payments directly into your bank",
          ],
      urgencyNote: str(b.content?.urgencyNote) || "Only 10 tickets exist for this cohort. First come, first served.",
      ctaText: str(b.content?.ctaText) || "Claim This Offer",
    },
    createdAt: typeof b.createdAt === "number" ? b.createdAt : Date.now(),
    updatedAt: Date.now(),
  };

  const saved = saveOffer(offer, actor);
  return done({ offer: saved });
});
