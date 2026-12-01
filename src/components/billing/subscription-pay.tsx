"use client";

// Pay a subscription TO THE PLATFORM: the reseller's own membership, or a client portal's term. The page never sends an amount or says
// which account to pay: the server quotes the price and chooses the platform account (the reseller's own gateways are never used here).
//   Razorpay   opens the checkout window, then the server re-checks the payment with Razorpay.
//   Stripe / PayPal   redirect to the gateway and come back to this page; the return is confirmed with the server on load.
//   UPI / bank   when the platform has payee details: pay, enter the reference, an admin checks it and activates the subscription.

import { useCallback, useEffect, useState } from "react";

interface Quote {
  ok: boolean; error?: string; label: string; amountMinor: number; currency: string; termMonths: number;
  baseMinor?: number; gstMinor?: number;
  offer?: { offerId: string; slug: string; credits: number; accessDays: number; baseMinor: number; gstMinor: number };
  gateways: { id: "razorpay" | "stripe" | "paypal"; label: string }[];
  manual: { upiId: string; name: string; bank: string } | null;
  orders: { id: string; status: string; method: string; amountMinor: number; createdAt: number; paidAt: number | null }[];
}
interface RzpInstance { open: () => void; on: (e: string, cb: (r: { error?: { description?: string } }) => void) => void }
type RzpWindow = Window & { Razorpay?: new (o: Record<string, unknown>) => RzpInstance };

const loadRazorpay = (): Promise<boolean> =>
  new Promise((resolve) => {
    if ((window as RzpWindow).Razorpay) return resolve(true);
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });

const inr = (minor: number) => `₹${(minor / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const box: React.CSSProperties = { border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.85rem 1rem" };

export function SubscriptionPay({
  purpose,
  portalId,
  returnTo,
  onPaid,
  title,
  hideIfUnavailable,
  offerSlug,
  buttonLabel,
  buttonStyle,
  style,
  hideHeader,
  renew,
}: {
  purpose: "reseller" | "portal";
  portalId?: string;
  returnTo?: "reselling" | "trial-ended" | "portals" | "offer";
  onPaid?: () => void;
  title?: string;
  hideIfUnavailable?: boolean;
  offerSlug?: string;
  buttonLabel?: string;
  /** Style of the first (main) payment button, for a page that has its own look. */
  buttonStyle?: React.CSSProperties;
  style?: React.CSSProperties;
  hideHeader?: boolean;
  /** "Renew your reseller account": the server prices it from the offer the admin marked for renewals (or the membership price). */
  renew?: boolean;
}) {
  const url = purpose === "reseller" ? "/api/billing/reseller-subscription" : "/api/billing/portal-subscription";
  const effectiveReturnTo = returnTo ?? (offerSlug ? "offer" : "reselling");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [reference, setReference] = useState("");
  const [showManual, setShowManual] = useState(false);

  const post = useCallback(
    (body: object) =>
      fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...body, ...(portalId ? { portalId } : {}), ...(offerSlug ? { offerSlug } : {}), ...(renew && purpose === "reseller" && !offerSlug ? { renew: true } : {}) }),
      })
        .then((r) => r.json())
        .catch(() => null) as Promise<Record<string, any> | null>, // eslint-disable-line @typescript-eslint/no-explicit-any
    [url, portalId, offerSlug, renew, purpose],
  );
  const load = useCallback(async () => {
    const q = (await post({ action: "quote" })) as Quote | null;
    if (q?.ok) { setQuote(q); setError(""); } else setError(q?.error ?? "Couldn't load the price.");
  }, [post]);

  const paid = useCallback((msg: string) => { setNotice(msg); setBusy(false); onPaid?.(); void load(); }, [load, onPaid]);

  // Back from Stripe / PayPal: confirm the payment with the server, then clean the address bar.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const session = p.get("sub_session"), paypal = p.get("sub_paypal") ? p.get("token") : null, cancelled = p.get("sub_cancelled");
    if (!session && !paypal && !cancelled) { void load(); return; }
    ["sub_session", "sub_paypal", "sub_cancelled", "token", "PayerID"].forEach((k) => p.delete(k));
    window.history.replaceState(null, "", `${window.location.pathname}${p.toString() ? `?${p}` : ""}`);
    if (cancelled) { setNotice("The payment was cancelled. You have not been charged."); void load(); return; }
    setBusy(true);
    void post(session ? { action: "confirm", sessionId: session } : { action: "paypal-confirm", orderId: paypal }).then((r) => {
      if (r?.ok) paid(r.applied ? "Payment received. Your subscription is active." : (r.applyError ?? "Payment received."));
      else { setBusy(false); setError(r?.error ?? "We couldn't confirm the payment. If you were charged, contact support."); void load(); }
    });
  }, [post, load, paid]);

  const start = async (gateway: string) => {
    setError(""); setNotice(""); setBusy(true);
    const o = await post({ action: "order", gateway, returnTo: effectiveReturnTo });
    if (!o?.ok) { setBusy(false); setError(o?.error ?? "Couldn't start the payment."); return; }
    const c = o.checkout as { gateway: string; url?: string; keyId?: string; orderId?: string; amount?: number; currency?: string; label?: string };
    if (c.url) { window.location.href = c.url; return; }
    if (!(await loadRazorpay())) { setBusy(false); setError("Couldn't load the payment window. Check your internet connection."); return; }
    const Rzp = (window as RzpWindow).Razorpay!;
    const rz = new Rzp({
      key: c.keyId, order_id: c.orderId, amount: c.amount, currency: c.currency, name: "Cluvex", description: c.label,
      modal: { ondismiss: () => setBusy(false) },
      handler: async (p: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) => {
        const v = await post({ action: "verify", orderId: p.razorpay_order_id, paymentId: p.razorpay_payment_id, signature: p.razorpay_signature });
        if (v?.ok) paid(v.applied ? "Payment received. Your subscription is active." : (v.applyError ?? "Payment received."));
        else { setBusy(false); setError(v?.error ?? "Payment received, but we couldn't confirm it yet. It will be applied shortly."); }
      },
    });
    rz.on("payment.failed", (r) => { setBusy(false); setError(r.error?.description ?? "The payment failed. You have not been charged."); });
    rz.open();
  };

  const submitManual = async () => {
    setError(""); setBusy(true);
    const r = await post({ action: "manual", reference });
    setBusy(false);
    if (!r?.ok) return setError(r?.error ?? "Couldn't send your payment details.");
    setNotice("Thanks! We'll check your payment and activate your subscription. You'll see it here once it is approved.");
    setShowManual(false); setReference(""); void load();
  };

  if (!quote && !error) return hideIfUnavailable ? null : <p style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>Loading…</p>;
  // Closed (no price set, no gateway): a screen that only offers "pay now" stays quiet and shows its other options instead.
  if (hideIfUnavailable && !quote) return null;
  const waiting = quote?.orders.filter((o) => o.status === "pending_review") ?? [];

  return (
    <section style={{ ...box, ...style, display: "grid", gap: "0.7rem" }} aria-label={title ?? "Pay your subscription"}>
      {!hideHeader && quote ? (
        <div>
          <b style={{ fontSize: "0.95rem" }}>{title ?? quote.label}</b>
          <div style={{ fontSize: "1.5rem", fontWeight: 800, marginTop: 4 }}>
            {inr(quote.amountMinor)}{" "}
            <span style={{ fontSize: "0.78rem", fontWeight: 500, color: "var(--text-muted)" }}>
              for {quote.termMonths} month{quote.termMonths === 1 ? "" : "s"}
            </span>
          </div>
          {quote.gstMinor ? (
            <p style={{ fontSize: "0.78rem", color: "var(--text-secondary, #94a3b8)", margin: "0.2rem 0 0" }}>
              Base: {inr(quote.baseMinor ?? (quote.amountMinor - quote.gstMinor))} + 18% GST ({inr(quote.gstMinor)}) = <b>{inr(quote.amountMinor)}</b>
            </p>
          ) : null}
          <p style={{ fontSize: "0.74rem", color: "var(--text-muted)", margin: "0.3rem 0 0" }}>Paid to the platform, not to your own payment accounts.</p>
        </div>
      ) : null}
      {notice ? <div role="status" style={{ color: "var(--green-400)", fontSize: "0.82rem" }}>✓ {notice}</div> : null}
      {error ? <div role="alert" style={{ color: "var(--red-400)", fontSize: "0.82rem" }}>⚠ {error}</div> : null}
      {quote && quote.gateways.length > 0 ? (
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          {quote.gateways.map((g, i) => <button key={g.id} className={i === 0 ? "btn-primary" : "btn-secondary"} style={i === 0 ? buttonStyle : undefined} disabled={busy} onClick={() => void start(g.id)}>{busy ? "Please wait…" : buttonLabel ?? `Pay ${inr(quote.amountMinor)} · ${g.label}`}</button>)}
        </div>
      ) : quote && !quote.manual ? <p style={{ fontSize: "0.82rem", color: "var(--text-muted)", margin: 0 }}>Online payment isn&apos;t set up yet. Ask your admin.</p> : null}
      {quote?.manual ? (
        <div>
          <button className="btn-secondary" style={{ fontSize: "0.78rem" }} onClick={() => setShowManual((s) => !s)}>{showManual ? "Hide" : "Pay by UPI / bank transfer instead"}</button>
          {showManual ? (
            <div style={{ ...box, marginTop: "0.6rem", fontSize: "0.8rem", display: "grid", gap: "0.5rem" }}>
              {quote.manual.upiId ? <div>UPI: <b>{quote.manual.upiId}</b>{quote.manual.name ? ` (${quote.manual.name})` : ""}</div> : null}
              {quote.manual.bank ? <div style={{ whiteSpace: "pre-wrap" }}>{quote.manual.bank}</div> : null}
              <div>Send exactly <b>{inr(quote.amountMinor)}</b>, then enter the payment reference (UTR).</div>
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                <input className="input" style={{ maxWidth: 260 }} placeholder="Payment reference" value={reference} maxLength={40} onChange={(e) => setReference(e.target.value)} />
                <button className="btn-primary" disabled={busy || reference.trim().length < 6} onClick={() => void submitManual()}>Send for approval</button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
      {waiting.length ? <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", margin: 0 }}>{waiting.length} payment{waiting.length > 1 ? "s" : ""} waiting for an admin to check.</p> : null}
      {quote && quote.orders.some((o) => o.status === "paid") ? (
        <details style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>
          <summary>Payment history</summary>
          {quote.orders.filter((o) => o.status === "paid").map((o) => <div key={o.id}>{o.paidAt ? new Date(o.paidAt).toLocaleDateString("en-IN") : ""} · {inr(o.amountMinor)} · {o.method === "manual" ? "UPI / bank" : "online"}</div>)}
        </details>
      ) : null}
    </section>
  );
}
