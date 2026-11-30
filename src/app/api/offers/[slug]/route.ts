// Public API for dynamic reseller offer page.
// Validates offer window, seats, and current reseller's eligibility. Serves the PUBLISHED writing and design only: a draft never leaves the admin.

import { connection } from "next/server";
import { NextResponse, type NextRequest } from "next/server";
import { getOfferBySlug } from "@/lib/offers/store";
import { checkOfferEligibility } from "@/lib/offers/eligibility";
import { publicOfferPayload } from "@/lib/offers/public";
import { guard } from "@/lib/auth/session";

export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  await connection();
  const { slug } = await context.params;
  const now = Date.now();

  const offer = getOfferBySlug(slug);
  if (!offer) {
    return NextResponse.json({ ok: false, error: "Offer not found." }, { status: 404 });
  }

  // Check auth session
  const g = guard(request, ["admin", "reseller"]);
  const user = g.ok && g.user ? g.user : null;
  const ws = user ? (user.resellerId || user.id) : null;

  const eligibility = ws
    ? checkOfferEligibility(offer, ws, now)
    : { eligible: false, reason: "Sign in to check your eligibility." };

  const payload = publicOfferPayload(offer, { now, buyerName: user?.name });

  return NextResponse.json(
    {
      ok: true,
      offer: payload,
      eligibility,
      user: user ? { name: user.name, email: user.email, workspace: ws, accountState: user.accountState, kind: user.kind } : null,
      serverNow: now,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
