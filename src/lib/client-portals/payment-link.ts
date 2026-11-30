// Client Portals — checkout payment links (Store Studio → Payment).
//
// When the owner configured a payment gateway (Razorpay / Stripe), checkout
// mints a hosted payment link through the gateway's API and shares it on
// WhatsApp. Without a gateway the UPI deep link built from the store's UPI ID
// is shared instead (opens GPay / PhonePe / Paytm directly), falling back to
// the shop URL when neither exists. Gateway keys stay server-side — only the
// finished link leaves this module.

import type { PortalSettings } from "./types";

export type PaymentLinkMethod = "razorpay" | "stripe" | "upi" | "shop";

export interface PaymentLink {
  url: string;
  method: PaymentLinkMethod;
}

export interface PaymentLinkRequest {
  /** Order total in rupees. */
  amount: number;
  /** Short note shown by the payment app / gateway ("Tadka Family order"). */
  note?: string;
  /** Last-resort link when the store has no gateway and no UPI ID. */
  shopUrl: string;
}

/**
 * Real `upi://pay` deep link from the store's UPI ID + order total. Works with
 * every Indian UPI app and needs no gateway (Store Studio → Payment → UPI).
 */
export function buildUpiPayLink(opts: {
  upiId: string;
  payeeName?: string;
  amount: number;
  note?: string;
}): string {
  const params = new URLSearchParams({
    pa: opts.upiId.trim(),
    pn: (opts.payeeName ?? "").trim().slice(0, 50) || "Store",
    am: Math.max(1, Math.round(opts.amount)).toFixed(2),
    cu: "INR",
  });
  if (opts.note) params.set("tn", opts.note.trim().slice(0, 30));
  return `upi://pay?${params.toString()}`;
}

/** Best payment link for an order: gateway hosted link → UPI link → shop URL. */
export async function createStorePaymentLink(
  settings: PortalSettings | null,
  businessName: string,
  req: PaymentLinkRequest,
): Promise<PaymentLink> {
  const amount = Math.max(1, Math.round(req.amount));
  const note = req.note?.trim() || `${businessName} order`;
  const payments = settings?.payments;
  const gateway = payments?.gateway ?? "none";

  if (gateway === "razorpay" && payments?.razorpayKeyId && payments?.razorpayKeySecret) {
    const url = await razorpayPaymentLink(payments.razorpayKeyId, payments.razorpayKeySecret, amount, note);
    if (url) return { url, method: "razorpay" };
  }
  if (gateway === "stripe" && payments?.stripeSecretKey) {
    const url = await stripePaymentLink(payments.stripeSecretKey, amount, note, req.shopUrl);
    if (url) return { url, method: "stripe" };
  }
  const upiId = payments?.upiId?.trim();
  if (payments?.upi !== false && upiId) {
    return {
      url: buildUpiPayLink({ upiId, payeeName: businessName, amount, note }),
      method: "upi",
    };
  }
  return { url: req.shopUrl, method: "shop" };
}

/** Razorpay Payment Links API — returns the hosted short_url, or null on failure. */
async function razorpayPaymentLink(
  keyId: string,
  keySecret: string,
  amount: number,
  note: string,
): Promise<string | null> {
  try {
    const res = await fetch("https://api.razorpay.com/v1/payment_links", {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: amount * 100, // paise
        currency: "INR",
        description: note,
        accept_partial: false,
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { short_url?: string };
    return data.short_url ?? null;
  } catch {
    return null;
  }
}

/** Stripe Checkout Session — returns the hosted session url, or null on failure. */
async function stripePaymentLink(
  secretKey: string,
  amount: number,
  note: string,
  successUrl: string,
): Promise<string | null> {
  try {
    const body = new URLSearchParams({
      mode: "payment",
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": "inr",
      "line_items[0][price_data][unit_amount]": String(amount * 100), // paise
      "line_items[0][price_data][product_data][name]": note,
      success_url: successUrl,
      cancel_url: successUrl,
    });
    const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { url?: string };
    return data.url ?? null;
  } catch {
    return null;
  }
}
