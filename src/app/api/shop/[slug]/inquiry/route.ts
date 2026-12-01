// POST /api/shop/:slug/inquiry — public enquiry capture (Inquiry ordering mode). Write-only, like checkout:
// the shop can create an enquiry but never read enquiries, customers or business data back.

import { liveBillingState } from "@/lib/client-portals/billing-state";
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { placeInquiry } from "@/lib/client-portals/inquiries";
import { flushNotificationQueue } from "@/lib/client-portals/notifications";
import { shopAvailability } from "@/lib/client-portals/shop";
import { findPortalBySlug, getPortalsDb, mutatePortalsDb } from "@/lib/client-portals/store";

interface InquiryBody {
  productId?: unknown;
  values?: unknown;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const body = await readJsonBody<InquiryBody>(request);
  if (!body.ok) return body.response;

  const db = getPortalsDb();
  const portal = findPortalBySlug(db, slug);
  if (!portal) return jsonError("Shop not found.", "not_found", 404);
  const billing = db.billing.find((b) => b.portalId === portal.id);
  const availability = shopAvailability(portal.status, liveBillingState(billing));
  if (!availability.open) {
    return jsonError(
      availability.availability === "temporarily_closed" ? "This shop is temporarily closed." : "This shop is unavailable.",
      "shop_closed",
      503,
    );
  }

  const productId = typeof body.body.productId === "string" ? body.body.productId : "";
  const values = body.body.values && typeof body.body.values === "object" && !Array.isArray(body.body.values) ? (body.body.values as Record<string, unknown>) : {};

  let outcome!: Response;
  mutatePortalsDb((fresh) => {
    const result = placeInquiry(fresh, { portalId: portal.id, productId, values, now: Date.now() });
    // The buyer only gets the thank-you text back — never the stored record.
    outcome = result.ok ? NextResponse.json({ ok: true, message: result.message }, { status: 201 }) : jsonError(result.error, "inquiry_failed", 400);
  });
  flushNotificationQueue(Date.now());
  return outcome;
}
