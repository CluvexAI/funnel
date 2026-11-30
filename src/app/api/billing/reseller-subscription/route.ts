// POST /api/billing/reseller-subscription — a reseller pays for THEIR OWN membership, to the platform account (never their own gateway).
//   {action: "quote"}                                  → price, term, the gateways offered, UPI / bank details, recent orders
//   {action: "order", gateway?, returnTo}              → {checkout: {gateway:"razorpay", keyId, orderId, amount} | {url}}
//   {action: "verify", orderId, paymentId, signature}  Razorpay, done in the browser
//   {action: "confirm", sessionId}                     Stripe, back from Checkout
//   {action: "paypal-confirm", orderId}                PayPal, back from approval
//   {action: "manual", reference}                      UPI / bank transfer: an admin checks the reference and marks it paid
// Open to an EXPIRED reseller too (that is exactly who needs it), so it does not use ownerRoute: it signs the caller in itself, and the
// subject is always the caller's own account. The price is read on the server; the request cannot set an amount or pick an account.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { handleSubscriptionCall } from "@/lib/payments/subscription-api";

export async function POST(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const ws = g.user?.resellerId;
  if (!ws) return failure({ error: "This account isn't linked to a reseller.", code: "forbidden", status: 403 });
  return handleSubscriptionCall({ purpose: "reseller_subscription", subjectId: ws, ws, origin: request.nextUrl.origin, body: r.body });
}
