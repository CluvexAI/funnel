// Public digital-product checkout — /api/dp/[productId].
//   GET  → what to show (title, price, which gateways work). Never the files.
//   POST → take the payment:
//     Razorpay: "order" → checkout.js in the browser → "verify"
//     Stripe:   "checkout" → redirect → back to /d/return → "confirm"
//     PayPal:   "paypal-checkout" → redirect → back to /d/return → "paypal-confirm"
// The amount and currency always come from the saved product, never from the request. Runs inside the workspace that owns the product.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { makeLimiter } from "@/lib/client-portals/rate-limit";
import { sendDeliveryEmail } from "@/lib/digital-products/delivery-email";
import { cleanPhone, isBuyable, toPublicProduct, type DigitalOrder, type DigitalProduct } from "@/lib/digital-products/shared";
import { accessToken, completeOrder, createPendingOrder, findPendingUpi, gatewaySettingsForStore, getOrder, getProduct, recordProductView, setProviderOrderId, upiForStore } from "@/lib/digital-products/store";
import { capturePaypalOrder, createPaypalOrder, createRazorpayOrder, createStripeSession, fetchRazorpayOrder, paypalMatches, retrieveStripeSession, verifyRazorpaySignature } from "@/lib/payments/gateways";
import { availableGateways, toMinor } from "@/lib/payments/shared";
import { publicRoute } from "@/lib/workspace-guard";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: { "Cache-Control": "no-store" } });
type Ctx = { params: Promise<{ id: string }> };
const startLimit = makeLimiter(20, 10 * 60_000);
const clientKey = (r: NextRequest) => (r.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
const str = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");

/** Marks the order paid (once), sends the download email the first time, and answers with the buyer's download link. */
async function fulfil(order: DigitalOrder, product: DigitalProduct, paymentId: string, origin: string): Promise<Response> {
  const done = completeOrder(order.id, paymentId);
  if (!done) return bad("Order not found.", 404);
  if (done.order.status === "refunded") return bad("This order was refunded.", 410);
  if (done.first) await sendDeliveryEmail(done.order, product, origin);
  const token = accessToken(done.order.id);
  return NextResponse.json({ ok: true, message: product.successMessage, token, downloadPath: `/d/${token}` }, { headers: { "Cache-Control": "no-store" } });
}

async function GET_(_r: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const product = getProduct((await params).id);
  if (!product || product.status !== "live") return bad("This product isn't available.", 404);
  recordProductView(product.id);
  const gateways = availableGateways(gatewaySettingsForStore(product.storeId));
  const upi = product.currency === "INR" ? upiForStore(product.storeId) : null; // UPI only moves rupees
  return NextResponse.json({ ok: true, product: toPublicProduct(product), buyable: isBuyable(product) && (gateways.length > 0 || !!upi), gateways, upi }, { headers: { "Cache-Control": "no-store" } });
}

async function POST_(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const product = getProduct((await params).id);
  if (!product || !isBuyable(product)) return bad("This product isn't available.", 404);
  const s = gatewaySettingsForStore(product.storeId);
  const choices = availableGateways(s);
  const origin = request.nextUrl.origin;
  let b: Record<string, unknown> = {};
  try { b = await request.json(); } catch { /* empty */ }
  const action = str(b.action, 30);
  const minor = toMinor(product.price);

  const starting = ["order", "checkout", "paypal-checkout", "upi-order"].includes(action);
  if (starting) {
    const lim = startLimit(clientKey(request));
    if (!lim.ok) return bad("Too many attempts. Please wait a few minutes and try again.", 429);
  }
  const name = str(b.name, 80);
  const email = str(b.email, 200);
  const phone = cleanPhone(b.phone);
  const identity = (): string => (!name ? "Please enter your name." : !EMAIL.test(email) ? "Please enter a valid email." : !phone ? "Please enter a valid mobile number with its country code." : "");
  const pageKey = str(b.pageKey, 120);
  /** An order the buyer is finishing: it must be ours, for this product, still open. */
  const open = (): DigitalOrder | null => {
    const o = getOrder(str(b.orderId, 40));
    return o && o.productId === product.id && o.status !== "failed" ? o : null;
  };

  if (action === "upi-order") {
    // The buyer pays the seller's UPI ID / QR directly and says so; the seller confirms it, and only then does the download unlock.
    const upi = product.currency === "INR" ? upiForStore(product.storeId) : null;
    if (!upi) return bad("UPI payments aren't available for this product.", 503);
    const err = identity(); if (err) return bad(err);
    const ref = str(b.ref, 40).replace(/[^\w.\- ]/g, "");
    const existing = findPendingUpi(product.id, email);
    const order = existing ?? createPendingOrder(product, { gateway: "upi", buyerName: name, buyerEmail: email, buyerPhone: phone, buyerRef: ref, pageKey });
    if (!order) return bad("This product isn't available.", 404);
    return NextResponse.json({ ok: true, orderId: order.id, message: "Thank you! The seller will confirm your payment, then email your download link." });
  }

  if (action === "order") {
    if (!choices.includes("razorpay")) return bad("Card / UPI payments aren't available right now.", 503);
    const err = identity(); if (err) return bad(err);
    const order = createPendingOrder(product, { gateway: "razorpay", buyerName: name, buyerEmail: email, buyerPhone: phone, pageKey });
    if (!order) return bad("This product isn't available.", 404);
    const o = await createRazorpayOrder(s.razorpay, { amountMinor: minor, currency: product.currency, receipt: `dp_${order.id}`, notes: { orderId: order.id, productId: product.id } });
    if ("error" in o) return bad(o.error, 502);
    setProviderOrderId(order.id, o.id);
    return NextResponse.json({ ok: true, orderId: order.id, razorpayOrderId: o.id, keyId: s.razorpay.keyId, amount: minor, currency: product.currency, title: product.title });
  }

  if (action === "verify") {
    if (!choices.includes("razorpay")) return bad("Payments aren't set up.", 503);
    const order = open();
    if (!order || order.gateway !== "razorpay") return bad("Order not found.", 404);
    const rzpOrder = str(b.razorpayOrderId, 60);
    const paymentId = str(b.paymentId, 60);
    if (rzpOrder !== order.providerOrderId) return bad("Payment doesn't match this order.");
    if (!verifyRazorpaySignature(s.razorpay.keySecret, rzpOrder, paymentId, str(b.signature, 200))) return bad("Payment couldn't be verified.");
    const remote = await fetchRazorpayOrder(s.razorpay, rzpOrder);
    if (!remote) return bad(`Couldn't confirm the payment. Contact the seller with your payment id: ${paymentId}`, 502);
    if (remote.receipt !== `dp_${order.id}`.slice(0, 40) || remote.amount !== toMinor(order.amount) || (remote.amount_paid ?? 0) < toMinor(order.amount)) return bad("Payment doesn't match this order.");
    return fulfil(order, product, paymentId, origin);
  }

  if (action === "checkout") {
    if (!choices.includes("stripe")) return bad("Card payments aren't available right now.", 503);
    const err = identity(); if (err) return bad(err);
    const order = createPendingOrder(product, { gateway: "stripe", buyerName: name, buyerEmail: email, buyerPhone: phone, pageKey });
    if (!order) return bad("This product isn't available.", 404);
    const session = await createStripeSession(s.stripe.secretKey, {
      amountMinor: minor, currency: product.currency, name: product.title, description: product.description.slice(0, 200),
      successUrl: `${origin}/d/return?p=${product.id}&o=${order.id}&session_id={CHECKOUT_SESSION_ID}`, cancelUrl: `${origin}/d/return?p=${product.id}&cancelled=1`,
      customerEmail: email, metadata: { orderId: order.id, productId: product.id },
    });
    return "error" in session ? bad(session.error, 502) : NextResponse.json({ ok: true, url: session.url });
  }

  if (action === "confirm") {
    if (!choices.includes("stripe")) return bad("Payments aren't set up.", 503);
    const order = open();
    if (!order || order.gateway !== "stripe") return bad("Order not found.", 404);
    const session = await retrieveStripeSession(s.stripe.secretKey, str(b.sessionId, 120));
    if (!session) return bad("Couldn't find that payment.", 404);
    if (session.metadata?.orderId !== order.id || session.amount_total !== toMinor(order.amount) || session.currency?.toUpperCase() !== order.currency) return bad("Payment doesn't match this order.");
    if (session.payment_status !== "paid") return bad("This payment hasn't been completed.", 402);
    return fulfil(order, product, session.payment_intent || session.id, origin);
  }

  if (action === "paypal-checkout") {
    if (!choices.includes("paypal")) return bad("PayPal isn't available right now.", 503);
    const err = identity(); if (err) return bad(err);
    const order = createPendingOrder(product, { gateway: "paypal", buyerName: name, buyerEmail: email, buyerPhone: phone, pageKey });
    if (!order) return bad("This product isn't available.", 404);
    const o = await createPaypalOrder(s.paypal, {
      amount: order.amount, currency: order.currency, referenceId: `dp_${order.id}`, description: product.title,
      returnUrl: `${origin}/d/return?p=${product.id}&o=${order.id}&paypal=1`, cancelUrl: `${origin}/d/return?p=${product.id}&cancelled=1`,
    });
    if ("error" in o) return bad(o.error, 502);
    setProviderOrderId(order.id, o.id);
    return NextResponse.json({ ok: true, url: o.approveUrl });
  }

  if (action === "paypal-confirm") {
    if (!choices.includes("paypal")) return bad("Payments aren't set up.", 503);
    const order = open();
    if (!order || order.gateway !== "paypal") return bad("Order not found.", 404);
    const r = await capturePaypalOrder(s.paypal, str(b.paypalOrderId, 40));
    if ("error" in r) return bad(r.error, 502);
    if (!paypalMatches(r, { referenceId: `dp_${order.id}`, amount: order.amount, currency: order.currency })) return bad("Payment doesn't match this order, or wasn't completed.", 402);
    return fulfil(order, product, r.captureId, origin);
  }

  return bad("Unknown action.");
}

// Public: runs inside the workspace that owns this product (see lib/workspace-guard.ts).
const owning = async (_request: unknown, ctx: Ctx) => { const { id } = await ctx.params; return () => getProduct(id); };
export const GET = publicRoute(owning, GET_);
export const POST = publicRoute(owning, POST_);
