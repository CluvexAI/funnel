// The request handling shared by the two subscription routes (reseller membership and client-portal subscription). Server only.
// The browser says WHICH thing to pay for and what step it is on; the amount, currency, gateway account and the gateways offered are
// all decided here. Nothing in a request body can pick the platform account or change a price.

import { NextResponse } from "next/server";
import { getPayee } from "@/lib/credits/store";
import { getPlatformGateways } from "./platform";
import {
  attachProof, confirmPaypalSubscription, confirmStripeSubscription, createSubscriptionOrder, listOrders, ownOfferOrders, publicOrder, quoteSubscription, renewalOfferFor, requestManualSubscription, verifyRazorpaySubscription,
  type CompleteResult, type SubscriptionPurpose,
} from "./subscriptions";
import { availableGateways, PAY_METHOD_LABEL } from "./shared";

const str = (v: unknown, max = 200): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const fail = (error: string, status: number, code = "refused") => NextResponse.json({ ok: false, error, code }, { status });

/** Where the buyer returns to after an external checkout. A fixed list: the request cannot choose a URL. */
export const RETURN_PATHS: Record<string, string> = { reselling: "/reselling", "trial-ended": "/trial-ended", portals: "/client-portals", offer: "/offer" };

export interface SubscriptionCall { purpose: SubscriptionPurpose; subjectId: string; ws: string; origin: string; body: Record<string, unknown> }

export async function handleSubscriptionCall(c: SubscriptionCall): Promise<Response> {
  const action = str(c.body.action);
  // "Renew your reseller account" asks with `renew: true`: the offer the admin marked for renewals (if it is on for this account) decides the price,
  // the term and the credits; otherwise the membership price does. The request cannot name the offer for a renewal.
  const renew = c.purpose === "reseller_subscription" && c.body.renew === true && !str(c.body.offerSlug, 100);
  const renewalChoice = renew ? renewalOfferFor(c.ws) : null;
  const renewal = !!renewalChoice?.slug;
  const offerSlug = str(c.body.offerSlug, 100) || renewalChoice?.slug || undefined;
  const done = (r: CompleteResult) =>
    r.ok
      ? NextResponse.json({ ok: true, already: r.already, order: publicOrder(r.order), applied: !!r.order.appliedAt, applyError: r.order.applyError ? "Your payment was received. An admin will finish activating it shortly." : undefined })
      : fail(r.error, r.status);

  if (action === "quote") {
    const q = quoteSubscription(c.purpose, c.subjectId, c.ws, Date.now(), offerSlug, renewal);
    if (!q.ok) {
      // Renewal with no price to fall back on: say which of the two the admin still has to set.
      if (renew && q.status === 503) return fail(renewalChoice?.reason ? `The renewal offer "${renewalChoice.name}" is not open right now. ${renewalChoice.reason} Ask your admin.` : "Renewal payment isn't open yet. Ask your admin to choose the renewal offer (Control → Reseller Offers) or set the membership price.", 503);
      return fail(q.error, q.status);
    }
    const online = availableGateways(getPlatformGateways());
    const payee = getPayee();
    return NextResponse.json(
      {
        ok: true, label: q.label, amountMinor: q.amountMinor, currency: q.currency, termMonths: q.termMonths,
        baseMinor: q.baseMinor, gstMinor: q.gstMinor, offer: q.offer,
        gateways: online.map((g) => ({ id: g, label: PAY_METHOD_LABEL[g] })),
        manual: payee.upiId || payee.bank ? { upiId: payee.upiId, name: payee.name, bank: payee.bank } : null,
        orders: listOrders(500).filter((o) => o.workspace === c.ws && o.purpose === c.purpose && o.subjectId === c.subjectId && (!offerSlug || o.offer?.slug === offerSlug)).slice(0, 10).map(publicOrder),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  // The buyer's own payments for one offer, in any state: the page after paying finds the order it is about, even when the offer can no longer be taken again.
  if (action === "orders") {
    if (!offerSlug) return fail("Say which offer.", 400, "invalid");
    return NextResponse.json({ ok: true, orders: ownOfferOrders(c.ws, offerSlug).slice(0, 10).map((o) => ({ ...publicOrder(o), applied: !!o.appliedAt, hasProof: !!o.proofUrl })) }, { headers: { "Cache-Control": "no-store" } });
  }

  // A screenshot of an online payment, added afterwards to the buyer's own order.
  if (action === "proof") {
    const r = attachProof(c.ws, str(c.body.orderId, 80), str(c.body.proofUrl, 500));
    return r.ok ? NextResponse.json({ ok: true, order: publicOrder(r.order) }) : fail(r.error, r.status);
  }

  if (action === "order") {
    // The return address is built here from a fixed list; for a portal it carries the (already validated) portal id so the page knows what to confirm.
    const returnPath = renewal
      ? RETURN_PATHS.reselling
      : offerSlug
      ? `/offer/${encodeURIComponent(offerSlug)}`
      : c.purpose === "portal_subscription"
        ? `${RETURN_PATHS.portals}?sub_portal=${encodeURIComponent(c.subjectId)}`
        : (RETURN_PATHS[str(c.body.returnTo)] ?? RETURN_PATHS.reselling);
    const r = await createSubscriptionOrder({ purpose: c.purpose, subjectId: c.subjectId, ws: c.ws, preferred: str(c.body.gateway, 20), origin: c.origin, returnPath, offerSlug, renewal });
    if (!r.ok) return fail(r.error, r.status);
    return NextResponse.json({ ok: true, orderId: r.order.id, checkout: r.checkout });
  }

  if (action === "manual") {
    const r = requestManualSubscription({ purpose: c.purpose, subjectId: c.subjectId, ws: c.ws, reference: str(c.body.reference, 60), proofUrl: str(c.body.proofUrl, 500), offerSlug, renewal });
    return r.ok ? NextResponse.json({ ok: true, order: publicOrder(r.order) }) : fail(r.error, r.status);
  }

  // The three confirmations never trust the browser's word: each re-checks the payment with the gateway and the order's own amount.
  if (action === "verify") return done(await verifyRazorpaySubscription(c.ws, { orderId: str(c.body.orderId), paymentId: str(c.body.paymentId), signature: str(c.body.signature) }));
  if (action === "confirm") return done(await confirmStripeSubscription(c.ws, str(c.body.sessionId)));
  if (action === "paypal-confirm") return done(await confirmPaypalSubscription(c.ws, str(c.body.orderId)));

  return fail("Unknown action.", 400, "action");
}
