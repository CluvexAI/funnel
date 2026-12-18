// Subscriptions paid to the PLATFORM (Admin), never to a reseller's own gateway:
//   reseller_subscription : the reseller's own membership (activates / renews the account)
//   portal_subscription   : a client portal's term (Due / Frozen / renewing → paid)
// The amount, the currency and the account that is paid to all come from the server (the Reselling program's membership price set in
// Control > Payments, the portal pricing, the platform gateways). The browser only says WHICH thing to pay for; it can never choose a
// gateway account, an amount or a currency. A subscription is activated only after a verified payment (a signature, a confirmed
// session / capture, or a signed webhook), the amount is compared with the order, and each order activates at most once.
// Server only.

import { emitAgentEvent } from "@/lib/agents/proactivity/events";
import { randomBytes } from "node:crypto";
import { markPaid, getAccount } from "@/lib/admin/workspaces";
import { getPayee } from "@/lib/credits/store";
import { rupeesPerCredit } from "@/lib/credits/topup";
import { docIO } from "@/lib/insforge/doc-store";
import { recordAudit } from "@/lib/admin/audit";
import { activePricing } from "@/lib/client-portals/store";
import { getPortalsDb, mutatePortalsDb } from "@/lib/client-portals/store";
import { payPortalFunded } from "@/lib/client-portals/billing";
import { flushNotificationQueue } from "@/lib/client-portals/notifications";
import { runInWorkspace } from "@/lib/workspace-context";
import { capturePaypalOrder, createPaypalOrder, createRazorpayOrder, createStripeSession, fetchRazorpayOrder, paypalMatches, retrieveStripeSession, verifyRazorpaySignature } from "./gateways";
import { getMembershipPricing, getPlatformGateways, getRenewalOfferId } from "./platform";
import { pickGateway, toMinor, type GatewayId } from "./shared";
import { adjust } from "@/lib/credits/store";
import { getOffer, getOfferBySlug } from "@/lib/offers/store";
import { checkOfferEligibility, checkRenewalEligibility } from "@/lib/offers/eligibility";

export type SubscriptionPurpose = "reseller_subscription" | "portal_subscription";
export type SubscriptionStatus = "created" | "pending_review" | "paid" | "cancelled";

export interface SubscriptionOrder {
  id: string;
  purpose: SubscriptionPurpose;
  /** The reseller id (membership) or the portal id (portal subscription). */
  subjectId: string;
  /** The reseller workspace that owns the subject. A caller can only complete orders of their own workspace. */
  workspace: string;
  label: string;
  amountMinor: number;
  currency: "INR";
  /** Months the term lasts, frozen at order time (membership). */
  termMonths: number;
  method: "gateway" | "manual";
  gateway: GatewayId | "manual";
  status: SubscriptionStatus;
  /** Razorpay order id, Stripe session id or PayPal order id: how a webhook finds the order. */
  providerOrderId: string;
  providerPaymentId: string;
  /** The buyer's UPI / bank reference for a manual payment. */
  reference?: string;
  /** A screenshot of the payment, uploaded by the buyer with a UPI / bank payment: the admin looks at it before approving. */
  proofUrl?: string;
  createdAt: number;
  paidAt?: number;
  /** When the subscription was actually activated. A paid order with no appliedAt is waiting for an admin to re-apply it. */
  appliedAt?: number;
  applyError?: string;
  note?: string;
  /** Frozen details for a dynamic time-boxed offer claim */
  offer?: {
    offerId: string;
    slug: string;
    version: number;
    baseMinor: number;
    gstMinor: number;
    credits: number;
    accessDays: number;
  };
  applied?: {
    access: boolean;
    credits: boolean;
  };
}

interface Db { version: 1; orders: Record<string, SubscriptionOrder> }
const io = docIO("subscription-orders", "SUBSCRIPTION_ORDERS_STORE_PATH", "subscription-orders-store.json");
export const MAX_ORDERS = 5000;

const load = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, orders: raw?.orders && typeof raw.orders === "object" ? (raw.orders as Record<string, SubscriptionOrder>) : {} };
};
function mutate<T>(fn: (db: Db) => T): T {
  const db = load();
  const before = JSON.stringify(db);
  const out = fn(db);
  if (JSON.stringify(db) !== before) {
    const all = Object.values(db.orders).sort((a, b) => a.createdAt - b.createdAt);
    if (all.length > MAX_ORDERS) for (const o of all.slice(0, all.length - MAX_ORDERS)) if (o.status !== "pending_review") delete db.orders[o.id];
    io.write(db);
  }
  return out;
}

export const getOrder = (id: string): SubscriptionOrder | null => load().orders[id] ?? null;
export const findByProvider = (providerOrderId: string): SubscriptionOrder | null => (providerOrderId ? Object.values(load().orders).find((o) => o.providerOrderId === providerOrderId) ?? null : null);
export const listOrders = (limit = 300): SubscriptionOrder[] => Object.values(load().orders).sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);

/** What a caller sees of their own order. Provider ids stay on the server. */
export const publicOrder = (o: SubscriptionOrder) => ({
  id: o.id,
  purpose: o.purpose,
  label: o.label,
  amountMinor: o.amountMinor,
  currency: o.currency,
  status: o.status,
  method: o.method,
  gateway: o.gateway,
  createdAt: o.createdAt,
  paidAt: o.paidAt ?? null,
  offer: o.offer ? { slug: o.offer.slug, baseMinor: o.offer.baseMinor, gstMinor: o.offer.gstMinor, credits: o.offer.credits, accessDays: o.offer.accessDays } : undefined,
});

const newId = (): string => `sub_${randomBytes(8).toString("hex")}`;
const DAY = 86_400_000;

// ─── Quote: the price comes from the server only ─────────────────────────────

export type Quote =
  | {
      ok: true;
      purpose: SubscriptionPurpose;
      subjectId: string;
      label: string;
      amountMinor: number;
      currency: "INR";
      termMonths: number;
      baseMinor?: number;
      gstMinor?: number;
      offerSlug?: string;
      offer?: {
        offerId: string;
        slug: string;
        version: number;
        baseMinor: number;
        gstMinor: number;
        credits: number;
        accessDays: number;
      };
    }
  | { ok: false; error: string; status: number };

/**
 * The price page behind "Renew your reseller account": the reseller offer the admin marked for renewals (Control → Reseller Offers), when it is
 * on for this account. `slug` is undefined when none is marked or it is off right now (`reason` says why): the membership price is used then.
 */
export function renewalOfferFor(ws: string, now = Date.now()): { slug?: string; name?: string; reason?: string } {
  const id = getRenewalOfferId();
  if (!id) return {};
  const offer = getOffer(id);
  if (!offer) return {};
  const e = checkRenewalEligibility(offer, ws, now);
  return e.eligible ? { slug: offer.slug, name: offer.name } : { name: offer.name, reason: e.reason };
}

/**
 * What would it cost to pay for this subject? `ws` is the caller's own workspace (their reseller id): a membership can only be paid for
 * the caller's own account, and a portal only if it belongs to their workspace.
 */
export function quoteSubscription(purpose: SubscriptionPurpose, subjectId: string, ws: string, now = Date.now(), offerSlug?: string, renewal = false): Quote {
  if (purpose === "reseller_subscription") {
    if (subjectId !== ws) return { ok: false, error: "You can only pay for your own membership.", status: 403 };
    const acc = getAccount(ws);
    if (!acc || ws === "rs-root") return { ok: false, error: "This account has no membership to pay for.", status: 400 };
    if (acc.accountState === "suspended") return { ok: false, error: "This account is suspended. Contact the platform admin.", status: 403 };

    if (offerSlug) {
      const offer = getOfferBySlug(offerSlug);
      if (!offer) return { ok: false, error: "Offer not found.", status: 404 };
      const elig = renewal ? checkRenewalEligibility(offer, ws, now) : checkOfferEligibility(offer, ws, now);
      if (!elig.eligible) return { ok: false, error: elig.reason ?? "You are not eligible for this offer.", status: 403 };
      const baseMinor = Math.round(offer.pricing.basePriceInr * 100);
      const gstMinor = Math.round(baseMinor * (offer.pricing.gstPercent / 100));
      const amountMinor = baseMinor + gstMinor;
      return {
        ok: true,
        purpose,
        subjectId,
        label: `Reseller Offer (${offer.name})`,
        amountMinor,
        currency: "INR",
        termMonths: Math.max(1, Math.round(offer.pricing.accessDays / 30)),
        baseMinor,
        gstMinor,
        offerSlug: offer.slug,
        offer: {
          offerId: offer.id,
          slug: offer.slug,
          version: offer.version,
          baseMinor,
          gstMinor,
          credits: offer.pricing.creditsGrant,
          accessDays: offer.pricing.accessDays,
        },
      };
    }

    const price = getMembershipPricing();
    if (price.amountInr == null) return { ok: false, error: "Membership payment isn't open yet. Ask your admin to set the membership price.", status: 503 };
    return { ok: true, purpose, subjectId, label: `Reseller membership (${price.termMonths} month${price.termMonths === 1 ? "" : "s"})`, amountMinor: toMinor(price.amountInr), currency: "INR", termMonths: price.termMonths };
  }
  return runInWorkspace(ws, () => {
    const db = getPortalsDb();
    const portal = db.portals.find((p) => p.id === subjectId && p.status !== "deleted");
    // A portal of another workspace is "not found", never "forbidden": its existence is not revealed.
    if (!portal || portal.agencyId !== ws) return { ok: false as const, error: "Portal not found.", status: 404 };
    const billing = db.billing.find((b) => b.portalId === subjectId);
    if (!billing || billing.state === "cancelled") return { ok: false as const, error: "This portal has no subscription to pay for.", status: 400 };
    const pricing = activePricing(db, now);
    const amountMinor = Math.round(pricing.credits * rupeesPerCredit() * 100);
    if (amountMinor < 100) return { ok: false as const, error: "The portal price isn't set up yet.", status: 503 };
    return { ok: true as const, purpose, subjectId, label: `${portal.businessName} subscription (${pricing.termMonths} month${pricing.termMonths === 1 ? "" : "s"})`, amountMinor, currency: "INR" as const, termMonths: pricing.termMonths };
  });
}

// ─── Orders ──────────────────────────────────────────────────────────────────

const recent: number[] = [];
const MAX_ORDERS_PER_MINUTE = 20;
const throttled = (now: number): boolean => {
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= MAX_ORDERS_PER_MINUTE) return true;
  recent.push(now);
  return false;
};

export type OrderResult =
  | { ok: true; order: SubscriptionOrder; checkout: { gateway: "razorpay"; keyId: string; orderId: string; amount: number; currency: "INR"; label: string } | { gateway: "stripe" | "paypal"; url: string } }
  | { ok: false; error: string; status: number };

/** Starts an online payment on the platform's account. The gateway is chosen by the server (the caller may only prefer one of the available ones). */
export async function createSubscriptionOrder(input: { purpose: SubscriptionPurpose; subjectId: string; ws: string; preferred?: string; origin: string; returnPath: string; offerSlug?: string; renewal?: boolean; now?: number }): Promise<OrderResult> {
  const now = input.now ?? Date.now();
  const q = quoteSubscription(input.purpose, input.subjectId, input.ws, now, input.offerSlug, input.renewal);
  if (!q.ok) return q;
  if (throttled(now)) return { ok: false, error: "Too many attempts. Wait a minute and try again.", status: 429 };
  const gateways = getPlatformGateways();
  const gw = pickGateway(gateways, input.preferred);
  if (!gw) return { ok: false, error: "Online payment isn't set up yet. Pay by UPI or bank transfer instead.", status: 503 };

  const id = newId();
  const base: SubscriptionOrder = {
    id,
    purpose: q.purpose,
    subjectId: q.subjectId,
    workspace: input.ws,
    label: q.label,
    amountMinor: q.amountMinor,
    currency: "INR",
    termMonths: q.termMonths,
    method: "gateway",
    gateway: gw,
    status: "created",
    providerOrderId: "",
    providerPaymentId: "",
    createdAt: now,
    ...(q.offer ? { offer: q.offer, applied: { access: false, credits: false } } : {}),
  };
  const notes = { purpose: q.purpose, subjectId: q.subjectId, workspace: input.ws, orderId: id, ...(q.offerSlug ? { offerSlug: q.offerSlug } : {}) };
  const back = (extra: string) => `${input.origin}${input.returnPath}${input.returnPath.includes("?") ? "&" : "?"}${extra}`;

  if (gw === "razorpay") {
    const o = await createRazorpayOrder(gateways.razorpay, { amountMinor: q.amountMinor, currency: "INR", receipt: id, notes });
    if ("error" in o) return { ok: false, error: o.error, status: 502 };
    const order = { ...base, providerOrderId: o.id };
    mutate((db) => { db.orders[id] = order; });
    return { ok: true, order, checkout: { gateway: "razorpay", keyId: gateways.razorpay.keyId, orderId: o.id, amount: q.amountMinor, currency: "INR", label: q.label } };
  }
  if (gw === "stripe") {
    const s = await createStripeSession(gateways.stripe.secretKey, {
      amountMinor: q.amountMinor, currency: "INR", name: q.label, successUrl: back(`sub_session={CHECKOUT_SESSION_ID}`), cancelUrl: back("sub_cancelled=1"), metadata: notes,
    });
    if ("error" in s) return { ok: false, error: s.error, status: 502 };
    const order = { ...base, providerOrderId: s.id };
    mutate((db) => { db.orders[id] = order; });
    return { ok: true, order, checkout: { gateway: "stripe", url: s.url } };
  }
  const p = await createPaypalOrder(gateways.paypal, { amount: q.amountMinor / 100, currency: "INR", referenceId: id, description: q.label, returnUrl: back("sub_paypal=1"), cancelUrl: back("sub_cancelled=1") });
  if ("error" in p) return { ok: false, error: p.error, status: 502 };
  const order = { ...base, providerOrderId: p.id };
  mutate((db) => { db.orders[id] = order; });
  return { ok: true, order, checkout: { gateway: "paypal", url: p.approveUrl } };
}

/** Pay by UPI / bank transfer when no online gateway is set up (or the buyer prefers it): an admin checks the reference and marks it paid. */
/** A payment screenshot address from untrusted input: only an https address or one of our own upload paths is kept. */
export const cleanProofUrl = (v: unknown): string => {
  const s = typeof v === "string" ? v.trim().slice(0, 500) : "";
  return /^(https:\/\/[^\s<>"']+|\/api\/[A-Za-z0-9._~%\/-]+)$/.test(s) ? s : "";
};

/** The caller's own orders for one offer, in any state (newest first). Another workspace's order never appears. */
export const ownOfferOrders = (ws: string, slug: string): SubscriptionOrder[] => listOrders(1000).filter((o) => o.workspace === ws && o.offer?.slug === slug);

/** After paying online, the buyer can add a screenshot of the payment to their own order for the admin to see. Only the order's owner, only a clean address. */
export function attachProof(ws: string, orderId: string, proofUrl: unknown): { ok: true; order: SubscriptionOrder } | { ok: false; error: string; status: number } {
  const url = cleanProofUrl(proofUrl);
  if (!url) return { ok: false, error: "That screenshot could not be used. Upload the picture again.", status: 400 };
  return mutate((db) => {
    const o = db.orders[orderId];
    if (!o || o.workspace !== ws || !o.offer) return { ok: false as const, error: "That payment was not found on your account.", status: 404 };
    if (o.status === "cancelled") return { ok: false as const, error: "That payment was cancelled.", status: 409 };
    o.proofUrl = url;
    return { ok: true as const, order: o };
  });
}

export function requestManualSubscription(input: { purpose: SubscriptionPurpose; subjectId: string; ws: string; reference: string; proofUrl?: string; offerSlug?: string; renewal?: boolean; now?: number }): { ok: true; order: SubscriptionOrder } | { ok: false; error: string; status: number } {
  const now = input.now ?? Date.now();
  const q = quoteSubscription(input.purpose, input.subjectId, input.ws, now, input.offerSlug, input.renewal);
  if (!q.ok) return q;
  const payee = getPayee();
  if (!payee.upiId && !payee.bank) return { ok: false, error: "Payment details aren't set up yet. Ask your admin.", status: 503 };
  const ref = input.reference.trim().toUpperCase();
  if (!/^[A-Z0-9-]{6,40}$/.test(ref)) return { ok: false, error: "Enter the UPI / bank reference number (UTR) from your payment, 6 to 40 letters and numbers.", status: 400 };
  return mutate((db) => {
    const all = Object.values(db.orders);
    if (all.some((o) => o.method === "manual" && o.reference === ref && o.status !== "cancelled")) return { ok: false as const, error: "That reference number has already been submitted.", status: 409 };
    if (all.filter((o) => o.workspace === input.ws && o.status === "pending_review").length >= 3) return { ok: false as const, error: "You already have payments waiting to be checked. Wait for them to be approved.", status: 429 };
    const id = newId();
    const order: SubscriptionOrder = {
      id,
      purpose: q.purpose,
      subjectId: q.subjectId,
      workspace: input.ws,
      label: q.label,
      amountMinor: q.amountMinor,
      currency: "INR",
      termMonths: q.termMonths,
      method: "manual",
      gateway: "manual",
      status: "pending_review",
      providerOrderId: "",
      providerPaymentId: "",
      reference: ref,
      ...(cleanProofUrl(input.proofUrl) ? { proofUrl: cleanProofUrl(input.proofUrl) } : {}),
      createdAt: now,
      ...(q.offer ? { offer: q.offer, applied: { access: false, credits: false } } : {}),
    };
    db.orders[id] = order;
    return { ok: true as const, order };
  });
}

// ─── Verifying a payment ─────────────────────────────────────────────────────

export type CompleteResult = { ok: true; order: SubscriptionOrder; already: boolean } | { ok: false; error: string; status: number };
const NOT_FOUND = { ok: false as const, error: "That payment was not found on your account.", status: 404 };

/** The caller's own order, by the provider's id. Another workspace's order is "not found". */
function ownOrder(ws: string, providerOrderId: string): SubscriptionOrder | null {
  const o = findByProvider(providerOrderId);
  return o && o.workspace === ws && o.method === "gateway" ? o : null;
}

/** Razorpay checkout finished in the browser: check the signature, then ask Razorpay how much was paid on that order. */
export async function verifyRazorpaySubscription(ws: string, input: { orderId: string; paymentId: string; signature: string }, now = Date.now()): Promise<CompleteResult> {
  const order = ownOrder(ws, input.orderId);
  if (!order || order.gateway !== "razorpay") return NOT_FOUND;
  const g = getPlatformGateways().razorpay;
  if (!verifyRazorpaySignature(g.keySecret, input.orderId, input.paymentId, input.signature)) return { ok: false, error: "The payment could not be verified. If you were charged, contact support with your payment id.", status: 400 };
  const live = await fetchRazorpayOrder(g, input.orderId);
  if (!live) return { ok: false, error: "Razorpay has not confirmed this payment yet. Check again in a moment.", status: 409 };
  if (live.amount !== order.amountMinor || (live.amount_paid ?? 0) < order.amountMinor || (live.currency ?? "INR") !== order.currency || live.receipt !== order.id) return { ok: false, error: "This payment does not match the order.", status: 400 };
  return completeSubscriptionOrder(order.id, { gateway: "razorpay", paymentId: input.paymentId }, now);
}

/** Back from Stripe Checkout: fetch the session and compare it with the order. */
export async function confirmStripeSubscription(ws: string, sessionId: string, now = Date.now()): Promise<CompleteResult> {
  const order = ownOrder(ws, sessionId);
  if (!order || order.gateway !== "stripe") return NOT_FOUND;
  const s = await retrieveStripeSession(getPlatformGateways().stripe.secretKey, sessionId);
  if (!s) return { ok: false, error: "Couldn't find that payment.", status: 404 };
  if (s.metadata?.orderId !== order.id || s.amount_total !== order.amountMinor || s.currency?.toUpperCase() !== order.currency) return { ok: false, error: "This payment does not match the order.", status: 400 };
  if (s.payment_status !== "paid") return { ok: false, error: "This payment hasn't been completed.", status: 402 };
  return completeSubscriptionOrder(order.id, { gateway: "stripe", paymentId: s.payment_intent || s.id }, now);
}

/** Back from PayPal: capture the approved order and compare the capture with ours. */
export async function confirmPaypalSubscription(ws: string, paypalOrderId: string, now = Date.now()): Promise<CompleteResult> {
  const order = ownOrder(ws, paypalOrderId);
  if (!order || order.gateway !== "paypal") return NOT_FOUND;
  if (order.status === "paid") return { ok: true, order, already: true };
  const r = await capturePaypalOrder(getPlatformGateways().paypal, paypalOrderId);
  if ("error" in r) return { ok: false, error: r.error, status: 502 };
  if (!paypalMatches(r, { referenceId: order.id, amount: order.amountMinor / 100, currency: order.currency })) return { ok: false, error: "This payment does not match the order, or wasn't completed.", status: 402 };
  return completeSubscriptionOrder(order.id, { gateway: "paypal", paymentId: r.captureId }, now);
}

/** A signed Razorpay `order.paid` event. The signature was already checked by the route; the amount is compared with the order here. */
export function completeFromRazorpayWebhook(e: { orderId: string; paymentId: string; amountPaid: number; currency?: string }, now = Date.now()): CompleteResult | { ok: false; ignored: true } {
  const order = findByProvider(e.orderId);
  if (!order || order.gateway !== "razorpay") return { ok: false, ignored: true };
  if (e.amountPaid < order.amountMinor || (e.currency ?? "INR") !== order.currency) return { ok: false, ignored: true };
  return completeSubscriptionOrder(order.id, { gateway: "razorpay", paymentId: e.paymentId || `webhook_${e.orderId}` }, now);
}

/** A signed Stripe `checkout.session.completed` event. */
export function completeFromStripeWebhook(s: { id: string; amount_total?: number; currency?: string; payment_status?: string; payment_intent?: string; metadata?: Record<string, string> }, now = Date.now()): CompleteResult | { ok: false; ignored: true } {
  const order = findByProvider(s.id);
  if (!order || order.gateway !== "stripe") return { ok: false, ignored: true };
  if (s.metadata?.orderId !== order.id || s.amount_total !== order.amountMinor || s.currency?.toUpperCase() !== order.currency || s.payment_status !== "paid") return { ok: false, ignored: true };
  return completeSubscriptionOrder(order.id, { gateway: "stripe", paymentId: s.payment_intent || s.id }, now);
}

// ─── Completing an order: once, and only once ────────────────────────────────

/**
 * Marks the order paid and activates the subscription. Safe to call any number of times, from the browser and from a webhook at the
 * same moment: the order is claimed in one synchronous step, only the call that wins the claim activates, and a payment id can pay
 * only one order. `actor` is set for an admin's manual "mark paid".
 */
export function completeSubscriptionOrder(orderId: string, paid: { gateway: GatewayId | "manual"; paymentId: string }, now = Date.now(), actor?: { id: string; email: string }): CompleteResult {
  const claimed = mutate((db) => {
    const o = db.orders[orderId];
    if (!o) return { kind: "missing" as const };
    if (o.status === "paid") return { kind: "already" as const, order: { ...o } };
    if (o.status === "cancelled") return { kind: "cancelled" as const };
    const dup = Object.values(db.orders).find((x) => x.id !== o.id && x.status === "paid" && x.providerPaymentId && x.providerPaymentId === paid.paymentId && x.gateway === paid.gateway);
    if (dup) return { kind: "reused" as const };
    o.status = "paid";
    o.paidAt = now;
    o.providerPaymentId = paid.paymentId.slice(0, 80);
    o.gateway = paid.gateway;
    return { kind: "won" as const, order: { ...o } };
  });
  if (claimed.kind === "missing") return { ok: false, error: "That payment is not one of ours.", status: 404 };
  if (claimed.kind === "cancelled") return { ok: false, error: "That order was cancelled.", status: 409 };
  if (claimed.kind === "reused") return { ok: false, error: "That payment was already used for another order.", status: 409 };
  if (claimed.kind === "already") return { ok: true, order: claimed.order, already: true };
  const applied = applyOrder(claimed.order, now, actor);
  emitAgentEvent("payment.received", { gateway: paid.gateway, orderId: claimed.order.id }, null, now);
  return { ok: true, order: applied, already: false };
}

/** Activates the subscription for a paid order. On failure the order stays paid with `applyError`, and an admin can re-apply it. */
export function applyOrder(order: SubscriptionOrder, now = Date.now(), actor?: { id: string; email: string }): SubscriptionOrder {
  let error = "";
  try {
    error = order.offer ? activateOffer(order, now, actor) : order.purpose === "reseller_subscription" ? activateMembership(order, now, actor) : activatePortal(order, now);
  } catch (e) {
    error = e instanceof Error ? e.message : "Activation failed.";
  }
  return mutate((db) => {
    const o = db.orders[order.id];
    if (!o) return order;
    if (error) o.applyError = error.slice(0, 300); else { o.appliedAt = now; delete o.applyError; }
    recordAudit({ actorId: actor?.id ?? "system", actorEmail: actor?.email ?? "payments", action: error ? "payment.apply-failed" : "payment.subscription", targetType: order.purpose === "reseller_subscription" ? "reseller" : "portal", targetId: order.subjectId, reason: error || `${order.label}: paid and activated`, details: { orderId: order.id, amountMinor: order.amountMinor, gateway: order.gateway, offer: order.offer } });
    return { ...o };
  });
}

/** Dynamic reseller offer claim: grants software access + deposits credits bonus idempotently. */
function activateOffer(order: SubscriptionOrder, now: number, actor?: { id: string; email: string }): string {
  if (!order.offer) return "Order has no offer details attached.";
  const acc = getAccount(order.subjectId);
  if (!acc) return "The reseller account no longer exists.";
  if (acc.accountState === "suspended") return "The account is suspended: an admin must reactivate it before the payment can be applied.";

  // Part 1: Software access grant
  if (!order.applied?.access) {
    const remaining = acc.accountState === "paid" && acc.paidUntil != null && acc.paidUntil > now ? acc.paidUntil - now : 0;
    const days = Math.min(1500, Math.ceil(remaining / DAY) + order.offer.accessDays);
    const r = markPaid(order.subjectId, days, `Offer claim (${order.offer.slug}): order ${order.id}`, actor ?? { id: "system", email: "payments" }, now);
    if (!r.ok) return `Access activation failed: ${r.error}`;
    order.applied = { ...(order.applied ?? { credits: false }), access: true };
    mutate((db) => {
      const o = db.orders[order.id];
      if (o) o.applied = { ...(o.applied ?? { credits: false }), access: true };
    });
  }

  // Part 2: Credits adjustment (idempotent with key `offer:<orderId>`)
  if (!order.applied?.credits) {
    const credRes = adjust(
      order.subjectId,
      order.offer.credits,
      `Offer grant: ${order.offer.slug} (${order.offer.credits.toLocaleString("en-IN")} credits)`,
      actor?.id ?? "system",
      "grant",
      0,
      now,
      `offer:${order.id}`,
    );
    if (!credRes.ok) return `Credits grant failed: ${credRes.error}`;
    order.applied = { ...(order.applied ?? { access: true }), credits: true };
    mutate((db) => {
      const o = db.orders[order.id];
      if (o) o.applied = { ...(o.applied ?? { access: true }), credits: true };
    });
  }

  return "";
}

/** Membership: the same state change as an admin's "mark paid" (sign-in account, reselling record, access preset), extended from the current end when renewing early. */
function activateMembership(order: SubscriptionOrder, now: number, actor?: { id: string; email: string }): string {
  const acc = getAccount(order.subjectId);
  if (!acc) return "The reseller account no longer exists.";
  if (acc.accountState === "suspended") return "The account is suspended: an admin must reactivate it before the payment can be applied.";
  const remaining = acc.accountState === "paid" && acc.paidUntil != null && acc.paidUntil > now ? acc.paidUntil - now : 0;
  const termDays = order.termMonths === 12 ? 365 : order.termMonths * 30;
  const days = Math.min(1500, Math.ceil(remaining / DAY) + termDays);
  const r = markPaid(order.subjectId, days, `Paid online: ${order.label} (order ${order.id})`, actor ?? { id: "system", email: "payments" }, now);
  return r.ok ? "" : r.error;
}

/** Portal: Due / Frozen / renewing becomes paid with a single ledger entry keyed by the order. */
function activatePortal(order: SubscriptionOrder, now: number): string {
  const out = runInWorkspace(order.workspace, () => {
    let res: ReturnType<typeof payPortalFunded> | null = null;
    mutatePortalsDb((db) => { res = payPortalFunded(db, order.subjectId, order.workspace, now, order.id, order.amountMinor / 100); });
    flushNotificationQueue(now);
    return res as ReturnType<typeof payPortalFunded> | null;
  });
  return out && out.ok ? "" : out && !out.ok ? out.error : "Portal not found.";
}

// ─── Admin ───────────────────────────────────────────────────────────────────

/** An admin confirmed a manual (UPI / bank) payment, or marks an offline payment as received. */
export function markOrderPaidByAdmin(orderId: string, actor: { id: string; email: string }, note: string, now = Date.now()): CompleteResult {
  const o = getOrder(orderId);
  if (!o) return { ok: false, error: "Order not found.", status: 404 };
  if (o.status === "paid") return { ok: true, order: o, already: true };
  const r = completeSubscriptionOrder(orderId, { gateway: "manual", paymentId: `manual:${o.id}` }, now, actor);
  if (r.ok && note) mutate((db) => { const x = db.orders[orderId]; if (x) x.note = note.slice(0, 300); });
  return r;
}

/** Re-runs the activation of a paid order that failed to apply (for example the account was suspended at the time). */
export function reapplyOrder(orderId: string, actor: { id: string; email: string }, now = Date.now()): CompleteResult {
  const o = getOrder(orderId);
  if (!o) return { ok: false, error: "Order not found.", status: 404 };
  if (o.status !== "paid") return { ok: false, error: "Only a paid order can be re-applied.", status: 409 };
  if (o.appliedAt) return { ok: false, error: "That order was already applied.", status: 409 };
  return { ok: true, order: applyOrder(o, now, actor), already: false };
}

export function cancelOrder(orderId: string, actor: { id: string; email: string }, note: string): SubscriptionOrder | null {
  const out = mutate((db) => {
    const o = db.orders[orderId];
    if (!o || (o.status !== "pending_review" && o.status !== "created")) return null;
    o.status = "cancelled";
    o.note = note.slice(0, 300);
    return { ...o };
  });
  if (out) recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "payment.cancel", targetType: "reseller", targetId: out.subjectId, reason: note || "Order cancelled", details: { orderId } });
  return out;
}
