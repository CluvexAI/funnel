// POST /api/shop/:slug/payment-link — checkout payment link for the public shop
// and the Store Studio preview (Store Studio → Payment). With a gateway
// configured (Razorpay / Stripe) it mints a hosted payment link; otherwise a
// UPI deep link from the store's UPI ID. Read-only for the shop — gateway keys
// are used server-side and never returned.

import { liveBillingState } from "@/lib/client-portals/billing-state";
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { createStorePaymentLink } from "@/lib/client-portals/payment-link";
import { shopAvailability } from "@/lib/client-portals/shop";
import { findPortalBySlug, findSettings, getPortalsDb, portalLinks } from "@/lib/client-portals/store";

interface PaymentLinkBody {
  amount?: number;
  note?: string;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const body = await readJsonBody<PaymentLinkBody>(request);
  if (!body.ok) return body.response;
  const payload = body.body;

  const amount = Number(payload.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return jsonError("A valid amount is required.", "bad_request", 400);
  }

  const db = getPortalsDb();
  const portal = findPortalBySlug(db, slug);
  if (!portal) return jsonError("Shop not found.", "not_found", 404);
  const billing = db.billing.find((b) => b.portalId === portal.id);
  const availability = shopAvailability(portal.status, liveBillingState(billing));
  if (!availability.open) return jsonError("This shop is unavailable.", "shop_closed", 503);

  const settings = findSettings(db, portal.id);
  const link = await createStorePaymentLink(settings, portal.businessName, {
    amount,
    note: payload.note,
    shopUrl: portalLinks(portal.slug).shopUrl,
  });
  return NextResponse.json({ ok: true, url: link.url, method: link.method });
}
