// Public payment link — GET: what to show; POST: take the payment.
//   Razorpay: action "order" → (checkout.js in the browser) → action "verify"
//   Stripe:   action "checkout" → redirect to Stripe → back with ?session_id → action "confirm"
// The amount always comes from the saved link, never from the request.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { capturePaypalOrder, createPaypalOrder, createRazorpayOrder, createStripeSession, fetchRazorpayOrder, paypalMatches, retrieveStripeSession, verifyRazorpaySignature } from "@/lib/payments/gateways";
import { availableMethods, payLinkUnavailable, pickGateway, toMinor, toPublicLink, type PayLink } from "@/lib/payments/shared";
import { findPendingManual, getGatewaySettings, getLinkBySlug, recordTransaction } from "@/lib/payments/store";
import { currentWorkspace } from "@/lib/workspace-context";
import { publicRoute } from "@/lib/workspace-guard";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });
type Ctx = { params: Promise<{ slug: string }> };

/**
 * A reseller's own gateway collects landing-page payments only. Links of any other kind (made before this rule) are refused here,
 * before any gateway is looked at, so they can no longer charge through the reseller's keys. The platform's own workspace is exempt.
 */
const unavailable = (link: PayLink | null): boolean => payLinkUnavailable(link, currentWorkspace());

function gatewaysFor(link: PayLink) {
  const s = getGatewaySettings();
  const ok = availableMethods(s);
  return { s, choices: link.gateway === "auto" ? ok : ok.filter((g) => g === link.gateway) };
}

async function GET_(_r: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { slug } = await params;
  const link = getLinkBySlug(slug);
  if (!link || unavailable(link)) return bad("This payment link isn't available.", 404);
  const { s, choices } = gatewaysFor(link);
  const preferred = pickGateway(s, link.gateway === "auto" ? undefined : link.gateway);
  return NextResponse.json({ ok: true, link: toPublicLink(link), gateways: choices, cod: s.cod.enabled ? { label: s.cod.label, instructions: s.cod.instructions } : null, defaultGateway: preferred && choices.includes(preferred) ? preferred : choices[0] ?? null });
}

async function POST_(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { slug } = await params;
  const link = getLinkBySlug(slug);
  if (!link || unavailable(link)) return bad("This payment link isn't available.", 404);
  const { s, choices } = gatewaysFor(link);

  let b: Record<string, unknown> = {};
  try { b = await request.json(); } catch { /* empty */ }
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 80) : "";
  const email = typeof b.email === "string" ? b.email.trim().slice(0, 200) : "";
  const identity = () => (!name ? "Please enter your name." : !EMAIL.test(email) ? "Please enter a valid email." : "");
  const minor = toMinor(link.amount);
  const receipt = `pl_${link.id}`;
  const done = (gateway: "razorpay" | "stripe" | "paypal", paymentId: string, customerName: string, customerEmail: string) => {
    recordTransaction({ refId: link.id, kind: link.kind, title: link.title, gateway, amount: link.amount, currency: link.currency, customerName, customerEmail, providerPaymentId: paymentId });
    return NextResponse.json({ ok: true, message: link.successMessage, redirectUrl: link.redirectUrl });
  };

  if (b.action === "order") {
    if (!choices.includes("razorpay")) return bad("Card / UPI payments aren't available right now.", 503);
    const err = identity(); if (err) return bad(err);
    const o = await createRazorpayOrder(s.razorpay, { amountMinor: minor, currency: link.currency, receipt, notes: { linkId: link.id, email } });
    if ("error" in o) return bad(o.error, 502);
    return NextResponse.json({ ok: true, orderId: o.id, keyId: s.razorpay.keyId, amount: minor, currency: link.currency, title: link.title });
  }

  if (b.action === "verify") {
    if (!choices.includes("razorpay")) return bad("Payments aren't set up.", 503);
    const err = identity(); if (err) return bad(err);
    const orderId = typeof b.orderId === "string" ? b.orderId : "";
    const paymentId = typeof b.paymentId === "string" ? b.paymentId : "";
    const signature = typeof b.signature === "string" ? b.signature : "";
    if (!verifyRazorpaySignature(s.razorpay.keySecret, orderId, paymentId, signature)) return bad("Payment couldn't be verified.");
    const order = await fetchRazorpayOrder(s.razorpay, orderId);
    if (!order) return bad(`Couldn't confirm the payment. Contact support with your payment id: ${paymentId}`, 502);
    if (order.receipt !== receipt.slice(0, 40) || order.amount !== minor || (order.amount_paid ?? 0) < minor) return bad("Payment doesn't match this link.");
    return done("razorpay", paymentId, name, email);
  }

  if (b.action === "checkout") {
    if (!choices.includes("stripe")) return bad("Card payments aren't available right now.", 503);
    const err = identity(); if (err) return bad(err);
    const origin = request.nextUrl.origin;
    const session = await createStripeSession(s.stripe.secretKey, {
      amountMinor: minor, currency: link.currency, name: link.title, description: link.description,
      successUrl: `${origin}/pay/${link.slug}?session_id={CHECKOUT_SESSION_ID}`, cancelUrl: `${origin}/pay/${link.slug}?cancelled=1`,
      customerEmail: email, metadata: { linkId: link.id, name, email },
    });
    return "error" in session ? bad(session.error, 502) : NextResponse.json({ ok: true, url: session.url });
  }

  if (b.action === "confirm") {
    if (!choices.includes("stripe")) return bad("Payments aren't set up.", 503);
    const sessionId = typeof b.sessionId === "string" ? b.sessionId : "";
    const session = await retrieveStripeSession(s.stripe.secretKey, sessionId);
    if (!session) return bad("Couldn't find that payment.", 404);
    if (session.metadata?.linkId !== link.id || session.amount_total !== minor || session.currency?.toUpperCase() !== link.currency) return bad("Payment doesn't match this link.");
    if (session.payment_status !== "paid") return bad("This payment hasn't been completed.", 402);
    return done("stripe", session.payment_intent || session.id, session.metadata?.name || session.customer_details?.name || "", session.metadata?.email || session.customer_details?.email || "");
  }

  if (b.action === "paypal-checkout") {
    if (!choices.includes("paypal")) return bad("PayPal isn't available right now.", 503);
    const err = identity(); if (err) return bad(err);
    const origin = request.nextUrl.origin;
    const o = await createPaypalOrder(s.paypal, {
      amount: link.amount, currency: link.currency, referenceId: receipt, description: link.title,
      returnUrl: `${origin}/pay/${link.slug}?paypal=1&pn=${encodeURIComponent(name)}&pe=${encodeURIComponent(email)}`, cancelUrl: `${origin}/pay/${link.slug}?cancelled=1`,
    });
    return "error" in o ? bad(o.error, 502) : NextResponse.json({ ok: true, url: o.approveUrl });
  }

  if (b.action === "paypal-confirm") {
    if (!choices.includes("paypal")) return bad("Payments aren't set up.", 503);
    const orderId = typeof b.orderId === "string" ? b.orderId : "";
    const r = await capturePaypalOrder(s.paypal, orderId);
    if ("error" in r) return bad(r.error, 502);
    if (!paypalMatches(r, { referenceId: receipt, amount: link.amount, currency: link.currency })) return bad("Payment doesn't match this link, or wasn't completed.", 402);
    return done("paypal", r.captureId, name || r.payerName, email || r.payerEmail);
  }

  if (b.action === "cod") {
    if (!choices.includes("cod")) return bad("This payment method isn't available.", 503);
    const err = identity(); if (err) return bad(err);
    if (!findPendingManual(link.id, email)) {
      recordTransaction({ refId: link.id, kind: link.kind, title: link.title, gateway: "cod", status: "pending", amount: link.amount, currency: link.currency, customerName: name, customerEmail: email, providerPaymentId: "" });
    }
    return NextResponse.json({ ok: true, pending: true, label: s.cod.label, instructions: s.cod.instructions });
  }

  return bad("Unknown action.");
}

// Public page: runs inside the workspace that owns this name (see lib/workspace-guard.ts).
const owning = async (_request: unknown, ctx: { params: Promise<{ slug: string }> }) => { const { slug } = await ctx.params; return () => getLinkBySlug(slug); };
export const GET = publicRoute(owning, GET_);
export const POST = publicRoute(owning, POST_);
