// POST /api/shop/:slug/checkout — public order capture (CP-7: write-only for the
// shop; it can never read orders, customers or business data back).

import { liveBillingState } from "@/lib/client-portals/billing-state";
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { placeOrder } from "@/lib/client-portals/orders";
import { flushNotificationQueue } from "@/lib/client-portals/notifications";
import { shopAvailability } from "@/lib/client-portals/shop";
import { findPortalBySlug, getPortalsDb, mutatePortalsDb } from "@/lib/client-portals/store";

interface CheckoutBody {
  items?: { productId: string; qty: number; notes?: string; amount?: number }[];
  customer?: { name: string; phone: string; whatsapp?: string; email?: string };
  fulfillmentType?: "delivery" | "pickup" | "dine_in";
  paymentMethod?: "cod" | "upi" | "link" | "card";
  address?: { line1?: string; city?: string; zip?: string; phone?: string };
  notes?: string;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const body = await readJsonBody<CheckoutBody>(request);
  if (!body.ok) return body.response;
  const payload = body.body;

  const db = getPortalsDb();
  const portal = findPortalBySlug(db, slug);
  if (!portal) return jsonError("Shop not found.", "not_found", 404);
  const billing = db.billing.find((b) => b.portalId === portal.id);
  const availability = shopAvailability(portal.status, liveBillingState(billing));
  if (!availability.open) {
    return jsonError(
      availability.availability === "temporarily_closed"
        ? "This shop is temporarily closed."
        : "This shop is unavailable.",
      "shop_closed",
      503,
    );
  }

  if (!payload.customer?.name || !payload.customer?.phone) {
    return jsonError("Your name and phone are required.", "bad_request", 400);
  }
  const customer = payload.customer;

  let outcome!: { response: Response };
  mutatePortalsDb((fresh) => {
    const result = placeOrder(fresh, {
      portalId: portal.id,
      channel: "web",
      items: payload.items ?? [],
      customer,
      fulfillmentType: payload.fulfillmentType ?? "delivery",
      paymentMethod: payload.paymentMethod ?? "cod",
      address: payload.address,
      notes: payload.notes,
      now: Date.now(),
    });
    if (!result.ok) {
      outcome = { response: jsonError(result.error, "order_failed", 400) };
      return;
    }
    // The customer receipt carries order + total ONLY — never other orders/customers.
    outcome = {
      response: NextResponse.json({
        ok: true,
        order: {
          id: result.order.id,
          status: result.order.status,
          total: result.order.total,
          subtotal: result.order.subtotal,
          deliveryFee: result.order.deliveryFee,
          items: result.order.items.map((i) => ({ name: i.name, qty: i.qty, price: i.price })),
          fulfillmentType: result.order.fulfillmentType,
          paymentMethod: result.order.paymentMethod,
        },
      }),
    };
  });
  flushNotificationQueue(Date.now());
  return outcome.response;
}
