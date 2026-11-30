// Payments — server-side gateway clients (Razorpay + Stripe). Secrets stay in this file's callers.

import { createHmac, timingSafeEqual } from "node:crypto";
import type { GatewaySettings } from "./shared";

export interface TestResult { ok: boolean; message: string; mode?: "test" | "live"; account?: string }

// ─── Razorpay ────────────────────────────────────────────────────────────────

function rzp(s: GatewaySettings["razorpay"], path: string, init?: RequestInit) {
  return fetch(`https://api.razorpay.com/v1${path}`, {
    ...init,
    headers: { authorization: `Basic ${Buffer.from(`${s.keyId}:${s.keySecret}`).toString("base64")}`, "content-type": "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
}

export async function createRazorpayOrder(s: GatewaySettings["razorpay"], o: { amountMinor: number; currency: string; receipt: string; notes?: Record<string, string> }): Promise<{ id: string } | { error: string }> {
  try {
    const res = await rzp(s, "/orders", { method: "POST", body: JSON.stringify({ amount: o.amountMinor, currency: o.currency, receipt: o.receipt.slice(0, 40), notes: o.notes ?? {} }) });
    const d = (await res.json()) as { id?: string; error?: { description?: string } };
    return res.ok && d.id ? { id: d.id } : { error: d.error?.description ?? "Couldn't start the payment." };
  } catch { return { error: "Couldn't reach Razorpay." }; }
}

export async function fetchRazorpayOrder(s: GatewaySettings["razorpay"], orderId: string): Promise<{ amount?: number; amount_paid?: number; receipt?: string; currency?: string } | null> {
  try {
    const res = await rzp(s, `/orders/${encodeURIComponent(orderId)}`);
    return res.ok ? ((await res.json()) as { amount?: number; amount_paid?: number; receipt?: string; currency?: string }) : null;
  } catch { return null; }
}

/** Razorpay checkout signature: HMAC-SHA256(secret, "<order_id>|<payment_id>"). */
export function verifyRazorpaySignature(secret: string, orderId: string, paymentId: string, signature: string): boolean {
  if (!secret || !orderId || !paymentId || !signature) return false;
  const expected = createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");
  return expected.length === signature.length && timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}

export async function testRazorpay(s: GatewaySettings["razorpay"]): Promise<TestResult> {
  if (!s.keyId || !s.keySecret) return { ok: false, message: "Add your Key ID and Key Secret first." };
  try {
    const res = await rzp(s, "/payments?count=1");
    if (res.status === 401) return { ok: false, message: "Razorpay rejected these keys. Check the Key ID and Key Secret (and that they are from the same mode)." };
    if (!res.ok) return { ok: false, message: `Razorpay returned an error (${res.status}).` };
    return { ok: true, message: "Connected to Razorpay.", mode: s.keyId.startsWith("rzp_live_") ? "live" : "test" };
  } catch { return { ok: false, message: "Couldn't reach Razorpay. Check your internet connection." }; }
}

// ─── Stripe ──────────────────────────────────────────────────────────────────

function stripe(secretKey: string, path: string, form?: URLSearchParams) {
  return fetch(`https://api.stripe.com/v1${path}`, {
    method: form ? "POST" : "GET",
    headers: { authorization: `Bearer ${secretKey}`, ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
    body: form,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
}

/** Stripe wants bracketed form fields: metadata[courseId]=…, line_items[0][price_data][…]=… */
export function stripeForm(fields: Record<string, string | number | undefined>): URLSearchParams {
  const f = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== "") f.set(k, String(v));
  return f;
}

export async function createStripeSession(secretKey: string, o: {
  amountMinor: number; currency: string; name: string; description?: string; successUrl: string; cancelUrl: string;
  customerEmail?: string; metadata: Record<string, string>;
}): Promise<{ id: string; url: string } | { error: string }> {
  const fields: Record<string, string | number | undefined> = {
    mode: "payment",
    success_url: o.successUrl,
    cancel_url: o.cancelUrl,
    customer_email: o.customerEmail,
    "line_items[0][quantity]": 1,
    "line_items[0][price_data][currency]": o.currency.toLowerCase(),
    "line_items[0][price_data][unit_amount]": o.amountMinor,
    "line_items[0][price_data][product_data][name]": o.name.slice(0, 120),
    "line_items[0][price_data][product_data][description]": o.description?.slice(0, 300),
  };
  for (const [k, v] of Object.entries(o.metadata)) fields[`metadata[${k}]`] = v.slice(0, 450);
  try {
    const res = await stripe(secretKey, "/checkout/sessions", stripeForm(fields));
    const d = (await res.json()) as { id?: string; url?: string; error?: { message?: string } };
    return res.ok && d.id && d.url ? { id: d.id, url: d.url } : { error: d.error?.message ?? "Couldn't start the payment." };
  } catch { return { error: "Couldn't reach Stripe." }; }
}

export interface StripeSession { id: string; payment_status?: string; amount_total?: number; currency?: string; payment_intent?: string; metadata?: Record<string, string>; customer_details?: { email?: string; name?: string } }

export async function retrieveStripeSession(secretKey: string, id: string): Promise<StripeSession | null> {
  if (!/^cs_[A-Za-z0-9_]+$/.test(id)) return null;
  try {
    const res = await stripe(secretKey, `/checkout/sessions/${id}`);
    return res.ok ? ((await res.json()) as StripeSession) : null;
  } catch { return null; }
}

export async function testStripe(secretKey: string): Promise<TestResult> {
  if (!secretKey) return { ok: false, message: "Add your Stripe secret key first." };
  try {
    const res = await stripe(secretKey, "/balance");
    if (res.status === 401) return { ok: false, message: "Stripe rejected this secret key. Copy it again from Stripe → Developers → API keys." };
    if (res.status === 403) return { ok: false, message: "This restricted key can't be used for payments. Use a standard secret key, or allow Checkout Sessions (write) and Balance (read)." };
    if (!res.ok) return { ok: false, message: `Stripe returned an error (${res.status}).` };
    const d = (await res.json()) as { livemode?: boolean };
    return { ok: true, message: "Connected to Stripe.", mode: d.livemode ? "live" : "test" };
  } catch { return { ok: false, message: "Couldn't reach Stripe. Check your internet connection." }; }
}

// ─── PayPal (REST v2 Orders) ─────────────────────────────────────────────────

const ppBase = (mode: string) => (mode === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com");

async function ppToken(s: GatewaySettings["paypal"]): Promise<{ token: string } | { error: string; status?: number }> {
  try {
    const res = await fetch(`${ppBase(s.mode)}/v1/oauth2/token`, {
      method: "POST",
      headers: { authorization: `Basic ${Buffer.from(`${s.clientId}:${s.clientSecret}`).toString("base64")}`, "content-type": "application/x-www-form-urlencoded" },
      body: "grant_type=client_credentials",
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 401) return { error: `PayPal rejected these credentials. Check the Client ID and Secret, and that they belong to the ${s.mode === "live" ? "Live" : "Sandbox"} app.`, status: 401 };
    const d = (await res.json()) as { access_token?: string };
    return res.ok && d.access_token ? { token: d.access_token } : { error: `PayPal returned an error (${res.status}).`, status: res.status };
  } catch { return { error: "Couldn't reach PayPal. Check your internet connection." }; }
}

async function pp(s: GatewaySettings["paypal"], token: string, path: string, init?: RequestInit) {
  return fetch(`${ppBase(s.mode)}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
}

export async function testPaypal(s: GatewaySettings["paypal"]): Promise<TestResult> {
  if (!s.clientId || !s.clientSecret) return { ok: false, message: "Add your Client ID and Client Secret first." };
  const t = await ppToken(s);
  if ("error" in t) return { ok: false, message: t.error };
  return { ok: true, message: "Connected to PayPal." };
}

/** Creates an order and returns the PayPal page the buyer must approve it on. */
export async function createPaypalOrder(s: GatewaySettings["paypal"], o: { amount: number; currency: string; referenceId: string; description: string; returnUrl: string; cancelUrl: string }): Promise<{ id: string; approveUrl: string } | { error: string }> {
  const t = await ppToken(s);
  if ("error" in t) return { error: t.error };
  try {
    const res = await pp(s, t.token, "/v2/checkout/orders", {
      method: "POST",
      body: JSON.stringify({
        intent: "CAPTURE",
        purchase_units: [{ reference_id: o.referenceId.slice(0, 256), description: o.description.slice(0, 127), amount: { currency_code: o.currency.toUpperCase(), value: o.amount.toFixed(2) } }],
        payment_source: { paypal: { experience_context: { return_url: o.returnUrl, cancel_url: o.cancelUrl, user_action: "PAY_NOW", shipping_preference: "NO_SHIPPING" } } },
      }),
    });
    const d = (await res.json()) as { id?: string; links?: { rel: string; href: string }[]; details?: { description?: string; issue?: string }[]; message?: string };
    const link = d.links?.find((l) => l.rel === "payer-action") ?? d.links?.find((l) => l.rel === "approve");
    if (res.ok && d.id && link) return { id: d.id, approveUrl: link.href };
    const issue = d.details?.[0];
    return { error: issue?.description ?? issue?.issue ?? d.message ?? "Couldn't start the PayPal payment." };
  } catch { return { error: "Couldn't reach PayPal." }; }
}

export interface PaypalResult { status: string; captureStatus: string; referenceId: string; captureId: string; amount: number; currency: string; payerEmail: string; payerName: string }

/** Captures an approved order. If it was already captured (page refresh), falls back to reading the order. */
export async function capturePaypalOrder(s: GatewaySettings["paypal"], orderId: string): Promise<PaypalResult | { error: string }> {
  if (!/^[A-Za-z0-9-]{8,40}$/.test(orderId)) return { error: "Invalid PayPal order." };
  const t = await ppToken(s);
  if ("error" in t) return { error: t.error };
  try {
    let res = await pp(s, t.token, `/v2/checkout/orders/${orderId}/capture`, { method: "POST", body: "{}" });
    if (res.status === 422) res = await pp(s, t.token, `/v2/checkout/orders/${orderId}`); // ORDER_ALREADY_CAPTURED → read it back
    const d = (await res.json()) as {
      status?: string; message?: string; details?: { description?: string }[];
      payer?: { email_address?: string; name?: { given_name?: string; surname?: string } };
      purchase_units?: { reference_id?: string; payments?: { captures?: { id: string; status: string; amount: { value: string; currency_code: string } }[] } }[];
    };
    if (!res.ok) return { error: d.details?.[0]?.description ?? d.message ?? "Couldn't confirm the PayPal payment." };
    const unit = d.purchase_units?.[0];
    const cap = unit?.payments?.captures?.[0];
    if (!cap) return { error: "This PayPal payment hasn't been completed." };
    return {
      status: d.status ?? "", captureStatus: cap.status, referenceId: unit?.reference_id ?? "", captureId: cap.id,
      amount: Number(cap.amount.value), currency: cap.amount.currency_code,
      payerEmail: d.payer?.email_address ?? "", payerName: [d.payer?.name?.given_name, d.payer?.name?.surname].filter(Boolean).join(" "),
    };
  } catch { return { error: "Couldn't reach PayPal." }; }
}

/** True only when PayPal says the money was captured for exactly this reference, amount and currency. */
export function paypalMatches(r: PaypalResult, expect: { referenceId: string; amount: number; currency: string }): boolean {
  return r.status === "COMPLETED" && r.captureStatus === "COMPLETED" && r.referenceId === expect.referenceId.slice(0, 256)
    && Math.abs(r.amount - expect.amount) < 0.005 && r.currency.toUpperCase() === expect.currency.toUpperCase();
}

/**
 * Stripe webhook signature: the Stripe-Signature header is "t=<unix seconds>,v1=<hex>" where v1 = HMAC-SHA256(secret, "<t>.<raw body>").
 * Events older than toleranceSec are refused (replay protection).
 */
export function verifyStripeWebhook(raw: string, header: string, secret: string, nowMs = Date.now(), toleranceSec = 300): boolean {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => { const i = p.indexOf("="); return [p.slice(0, i).trim(), p.slice(i + 1).trim()]; }));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || Math.abs(nowMs / 1000 - t) > toleranceSec) return false;
  const expected = createHmac("sha256", secret).update(`${parts.t}.${raw}`).digest("hex");
  // Stripe may send several v1 values (key rotation): any one matching is enough.
  return header.split(",").map((p) => p.trim()).filter((p) => p.startsWith("v1=")).some((p) => {
    const sig = p.slice(3);
    return sig.length === expected.length && timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  });
}
