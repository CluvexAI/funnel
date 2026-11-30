// POST /api/billing/webhook/razorpay | stripe — the gateways tell us a subscription was paid, even when the buyer closed the tab.
// Public by design; protected by each gateway's signature (Razorpay: X-Razorpay-Signature; Stripe: Stripe-Signature, with a time limit).
// A signed event is still compared with OUR order (its amount and currency) before anything is activated, and an order activates once.
// Set the URLs and signing secrets under Control > Payments. Events that are not ours (credits, other products) are acknowledged and ignored.

import { createHmac, timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { verifyStripeWebhook } from "@/lib/payments/gateways";
import { platformWebhookSecrets } from "@/lib/payments/platform";
import { completeFromRazorpayWebhook, completeFromStripeWebhook } from "@/lib/payments/subscriptions";

const ok = (extra: object = {}) => NextResponse.json({ ok: true, ...extra });
const deny = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status });

export async function POST(request: NextRequest, ctx: { params: Promise<{ gateway: string }> }): Promise<Response> {
  await connection();
  const { gateway } = await ctx.params;
  if (gateway !== "razorpay" && gateway !== "stripe") return deny(404, "Unknown gateway.");
  const secret = platformWebhookSecrets()[gateway];
  if (!secret) return deny(503, "Not configured.");

  const raw = await request.text();
  if (raw.length > 200_000) return deny(413, "Too large.");

  if (gateway === "razorpay") {
    const sent = request.headers.get("x-razorpay-signature") ?? "";
    const expected = createHmac("sha256", secret).update(raw).digest("hex");
    if (sent.length !== expected.length || !timingSafeEqual(Buffer.from(sent), Buffer.from(expected))) return deny(401, "Bad signature.");
    let e: { event?: string; payload?: { order?: { entity?: { id?: string; amount_paid?: number; currency?: string } }; payment?: { entity?: { id?: string } } } };
    try { e = JSON.parse(raw); } catch { return deny(400, "Bad body."); }
    if (e.event !== "order.paid") return ok({ ignored: true });
    const r = completeFromRazorpayWebhook({ orderId: e.payload?.order?.entity?.id ?? "", paymentId: e.payload?.payment?.entity?.id ?? "", amountPaid: e.payload?.order?.entity?.amount_paid ?? 0, currency: e.payload?.order?.entity?.currency });
    return ok("ignored" in r ? { ignored: true } : r.ok ? { activated: !r.already } : { ignored: true });
  }

  if (!verifyStripeWebhook(raw, request.headers.get("stripe-signature") ?? "", secret)) return deny(401, "Bad signature.");
  let e: { type?: string; data?: { object?: { id?: string; amount_total?: number; currency?: string; payment_status?: string; payment_intent?: string; metadata?: Record<string, string> } } };
  try { e = JSON.parse(raw); } catch { return deny(400, "Bad body."); }
  if (e.type !== "checkout.session.completed" && e.type !== "checkout.session.async_payment_succeeded") return ok({ ignored: true });
  const s = e.data?.object;
  if (!s?.id) return ok({ ignored: true });
  const r = completeFromStripeWebhook({ id: s.id, amount_total: s.amount_total, currency: s.currency, payment_status: s.payment_status, payment_intent: s.payment_intent, metadata: s.metadata });
  return ok("ignored" in r ? { ignored: true } : r.ok ? { activated: !r.already } : { ignored: true });
}
