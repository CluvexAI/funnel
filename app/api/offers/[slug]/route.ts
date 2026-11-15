// Public API for dynamic reseller offer page.
// Validates offer window, seats, and current reseller's eligibility.

import { connection } from "next/server";
import { NextResponse, type NextRequest } from "next/server";
import { getOfferBySlug } from "@/lib/offers/store";
import { checkOfferEligibility, countSeatsTaken } from "@/lib/offers/eligibility";
import { computeOfferStatus } from "@/lib/offers/status";
import { renderOfferPlaceholders } from "@/lib/offers/types";
import { guard } from "@/lib/auth/session";

export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  await connection();
  const { slug } = await context.params;
  const now = Date.now();

  const offer = getOfferBySlug(slug);
  if (!offer) {
    return NextResponse.json({ ok: false, error: "Offer not found." }, { status: 404 });
  }

  const seatsTaken = countSeatsTaken(offer.id, now);
  const seatsLeft = offer.limits.totalSeats ? Math.max(0, offer.limits.totalSeats - seatsTaken) : undefined;
  const status = computeOfferStatus(offer, now, seatsTaken);

  // Check auth session
  const g = guard(request, ["admin", "reseller"]);
  const user = g.ok && g.user ? g.user : null;
  const ws = user ? (user.resellerId || user.id) : null;

  const eligibility = ws
    ? checkOfferEligibility(offer, ws, now)
    : { eligible: false, reason: "Sign in to check your eligibility." };

  const renderedContent = renderOfferPlaceholders(offer.content, {
    buyerName: user?.name,
    resellerBatch: offer.content.ticketDateText || "Batch",
    seatsLeft,
  });

  return NextResponse.json(
    {
      ok: true,
      offer: {
        id: offer.id,
        slug: offer.slug,
        name: offer.name,
        startsAt: offer.startsAt,
        endsAt: offer.endsAt,
        pricing: offer.pricing,
        limits: {
          totalSeats: offer.limits.totalSeats,
          seatsTaken,
          seatsLeft,
        },
        content: renderedContent,
        computedStatus: status,
      },
      eligibility,
      user: user
        ? {
            name: user.name,
            email: user.email,
            workspace: ws,
            accountState: user.accountState,
          }
        : null,
      serverNow: now,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
