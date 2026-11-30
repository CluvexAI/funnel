// POST /api/credits/topup
//   {action: "order", credits}                          → {keyId, orderId, amount, currency}: open Razorpay checkout with these.
//   {action: "verify", orderId, paymentId, signature}   → {credits, balance}: checks the payment with Razorpay, then adds the credits.
// What is charged comes from the server (credits x price), never from the browser; an order can only be completed by its own account.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson, str } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { createRazorpayOrder, fetchRazorpayOrder, verifyRazorpaySignature } from "@/lib/payments/gateways";
import { completeTopup, getPayee, getTopupOrder, recordTopupOrder, requestManualTopup } from "@/lib/credits/store";
import { startingCreditsOf } from "@/lib/credits/meter";
import { amountMinorFor, asGateway, platformRazorpay, validCredits, MAX_TOPUP, MIN_TOPUP } from "@/lib/credits/topup";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

const recent: number[] = [];
const MAX_ORDERS_PER_MINUTE = 20;

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const ws = currentWorkspace();
  if (!ws) return failure({ error: "The agency account isn't metered, so there is nothing to buy.", code: "not_metered", status: 400 });
  const action = str(r.body.action);

  // Pay by UPI / bank transfer, then tell us the reference. An admin checks it and the credits are added on approval.
  if (action === "request") {
    const credits = validCredits(r.body.credits);
    if (credits === null) return failure({ error: `Choose between ${MIN_TOPUP} and ${MAX_TOPUP.toLocaleString("en-IN")} credits.`, code: "invalid", status: 400 });
    const p = getPayee();
    if (!p.upiId && !p.bank) return failure({ error: "Payment details aren't set up yet. Ask your admin.", code: "not_configured", status: 503 });
    const made = requestManualTopup(ws, credits, amountMinorFor(credits), str(r.body.reference));
    if (!made.ok) return failure({ error: made.error, code: "invalid", status: 400 });
    return NextResponse.json({ ok: true, orderId: made.orderId, credits });
  }

  const gw = platformRazorpay();
  if (!gw) return failure({ error: "Online payment isn't set up yet. Use UPI / bank transfer instead.", code: "not_configured", status: 503 });

  if (action === "order") {
    const credits = validCredits(r.body.credits);
    if (credits === null) return failure({ error: `Choose between ${MIN_TOPUP} and ${MAX_TOPUP.toLocaleString("en-IN")} credits.`, code: "invalid", status: 400 });
    const now = Date.now();
    while (recent.length && now - recent[0] > 60_000) recent.shift();
    if (recent.length >= MAX_ORDERS_PER_MINUTE) return failure({ error: "Too many attempts. Wait a minute and try again.", code: "throttled", status: 429 });
    recent.push(now);

    const amountMinor = amountMinorFor(credits);
    const order = await createRazorpayOrder(asGateway(gw), { amountMinor, currency: "INR", receipt: `cr_${ws}_${now}`, notes: { purpose: "credits", workspace: ws, credits: String(credits) } });
    if ("error" in order) return failure({ error: order.error, code: "gateway", status: 502 });
    recordTopupOrder({ orderId: order.id, ws, credits, amountMinor, currency: "INR" }, now);
    return NextResponse.json({ ok: true, keyId: gw.keyId, orderId: order.id, amount: amountMinor, currency: "INR", credits });
  }

  if (action === "verify") {
    const orderId = str(r.body.orderId), paymentId = str(r.body.paymentId), signature = str(r.body.signature);
    const order = getTopupOrder(orderId);
    if (!order || order.ws !== ws) return failure({ error: "That payment was not found on your account.", code: "not_found", status: 404 });
    if (!verifyRazorpaySignature(gw.keySecret, orderId, paymentId, signature)) return failure({ error: "The payment could not be verified. If you were charged, contact support with your payment id.", code: "bad_signature", status: 400 });
    const live = await fetchRazorpayOrder(asGateway(gw), orderId);
    if (!live || (live.amount_paid ?? 0) < order.amountMinor) return failure({ error: "Razorpay has not confirmed this payment yet. Wait a moment and check your balance.", code: "unconfirmed", status: 409 });
    const done = completeTopup(orderId, paymentId, startingCreditsOf(ws));
    if (!done.ok) return failure({ error: done.error, code: "invalid", status: 400 });
    return NextResponse.json({ ok: true, credits: done.credits, balance: done.balanceAfter, already: done.already });
  }

  return failure({ error: "Unknown action.", code: "action", status: 400 });
}

export const POST = ownerRoute(POST_);
