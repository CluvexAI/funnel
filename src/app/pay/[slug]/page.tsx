"use client";

// Public payment page — /pay/[slug]. Collects a fixed-amount payment through Razorpay (checkout.js)
// or Stripe (hosted Checkout). Linked from landing pages, webinars, products, WhatsApp, anywhere.

import { Suspense, useCallback, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { PAYMENT_KINDS, formatMoney, PAY_METHOD_LABEL, type PayMethod, type PublicPayLink } from "@/lib/payments/shared";

interface RzpInstance { open: () => void; on: (e: string, cb: (r: { error?: { description?: string } }) => void) => void }
type RzpWindow = Window & { Razorpay?: new (o: Record<string, unknown>) => RzpInstance };

function loadRazorpay(): Promise<boolean> {
  return new Promise((resolve) => {
    if ((window as RzpWindow).Razorpay) return resolve(true);
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve(true); s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}


function PayContent() {
  const params = useParams();
  const search = useSearchParams();
  const slug = typeof params?.slug === "string" ? params.slug : "";
  const sessionId = search.get("session_id") ?? "";
  const cancelled = search.get("cancelled") === "1";
  const paypalOrder = search.get("paypal") === "1" ? search.get("token") ?? "" : "";
  const ppName = search.get("pn") ?? "";
  const ppEmail = search.get("pe") ?? "";

  const [link, setLink] = useState<PublicPayLink | null>(null);
  const [gateways, setGateways] = useState<PayMethod[]>([]);
  const [gateway, setGateway] = useState<PayMethod | null>(null);
  const [cod, setCod] = useState<{ label: string; instructions: string } | null>(null);
  const [placed, setPlaced] = useState<{ label: string; instructions: string } | null>(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState({ name: "", email: "" });
  const [formErr, setFormErr] = useState(cancelled ? "Payment was cancelled — you have not been charged." : "");
  const [busy, setBusy] = useState(false);
  const [paid, setPaid] = useState<{ message: string; redirectUrl: string } | null>(null);

  const post = useCallback(async (body: Record<string, unknown>) => {
    const res = await fetch(`/api/pay/${encodeURIComponent(slug)}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    return { ok: res.ok && d.ok, d } as { ok: boolean; d: Record<string, unknown> & { error?: string } };
  }, [slug]);

  useEffect(() => {
    if (!slug) return;
    let off = false;
    fetch(`/api/pay/${encodeURIComponent(slug)}`, { cache: "no-store" }).then((r) => r.json()).then((d) => {
      if (off) return;
      if (!d.ok) { setError(d.error ?? "This payment link isn't available."); return; }
      setLink(d.link); setGateways(d.gateways); setGateway(d.defaultGateway); setCod(d.cod ?? null);
    }).catch(() => { if (!off) setError("Something went wrong loading this page."); });
    return () => { off = true; };
  }, [slug]);

  // Back from Stripe: confirm the payment with the server before showing success.
  useEffect(() => {
    if (!sessionId || !slug) return;
    let off = false;
    setBusy(true);
    post({ action: "confirm", sessionId }).then((r) => {
      if (off) return;
      if (r.ok) setPaid({ message: String(r.d.message ?? "Payment received."), redirectUrl: String(r.d.redirectUrl ?? "") });
      else setFormErr(r.d.error ?? "We couldn't confirm your payment.");
      setBusy(false);
    });
    return () => { off = true; };
  }, [sessionId, slug, post]);

  // Back from PayPal: capture + verify on the server.
  useEffect(() => {
    if (!paypalOrder || !slug) return;
    let off = false;
    setBusy(true);
    post({ action: "paypal-confirm", orderId: paypalOrder, name: ppName, email: ppEmail }).then((r) => {
      if (off) return;
      if (r.ok) setPaid({ message: String(r.d.message ?? "Payment received."), redirectUrl: String(r.d.redirectUrl ?? "") });
      else setFormErr(r.d.error ?? "We couldn't confirm your PayPal payment.");
      setBusy(false);
    });
    return () => { off = true; };
  }, [paypalOrder, ppName, ppEmail, slug, post]);

  useEffect(() => {
    if (!paid?.redirectUrl) return;
    const t = window.setTimeout(() => window.location.assign(paid.redirectUrl), 2500);
    return () => window.clearTimeout(t);
  }, [paid]);

  const pay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!link || !gateway) return;
    setBusy(true); setFormErr("");
    const base = { name: form.name, email: form.email };
    if (gateway === "cod") {
      const r = await post({ action: "cod", ...base });
      if (r.ok) setPlaced({ label: String(r.d.label ?? "Order placed"), instructions: String(r.d.instructions ?? "") });
      else setFormErr(r.d.error ?? "Couldn't place the order.");
      setBusy(false); return;
    }
    if (gateway === "paypal") {
      const r = await post({ action: "paypal-checkout", ...base });
      if (r.ok && typeof r.d.url === "string") { window.location.assign(r.d.url); return; }
      setFormErr(r.d.error ?? "Couldn't start the PayPal payment."); setBusy(false); return;
    }
    if (gateway === "stripe") {
      const r = await post({ action: "checkout", ...base });
      if (r.ok && typeof r.d.url === "string") { window.location.assign(r.d.url); return; }
      setFormErr(r.d.error ?? "Couldn't start the payment."); setBusy(false); return;
    }
    const order = await post({ action: "order", ...base });
    if (!order.ok) { setFormErr(order.d.error ?? "Couldn't start the payment."); setBusy(false); return; }
    if (!(await loadRazorpay())) { setFormErr("Couldn't load the payment window. Check your connection."); setBusy(false); return; }
    const Rzp = (window as RzpWindow).Razorpay!;
    const rz = new Rzp({
      key: order.d.keyId, amount: order.d.amount, currency: order.d.currency, order_id: order.d.orderId,
      name: link.title, description: link.description || link.title, prefill: { name: form.name, email: form.email },
      handler: async (resp: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
        const v = await post({ action: "verify", ...base, orderId: resp.razorpay_order_id, paymentId: resp.razorpay_payment_id, signature: resp.razorpay_signature });
        if (v.ok) setPaid({ message: String(v.d.message ?? "Payment received."), redirectUrl: String(v.d.redirectUrl ?? "") });
        else setFormErr(v.d.error ?? "Payment couldn't be verified.");
        setBusy(false);
      },
      modal: { ondismiss: () => setBusy(false) },
    });
    rz.on("payment.failed", (r) => { setFormErr(r.error?.description ?? "Payment failed."); setBusy(false); });
    rz.open();
  };

  const shell = (children: React.ReactNode) => (
    <div style={{ minHeight: "100vh", background: "radial-gradient(circle at 50% -10%,#1b1440,#07060f 60%)", color: "#f3f2ff", display: "grid", placeItems: "center", padding: 16, fontFamily: "system-ui,-apple-system,Segoe UI,Roboto,sans-serif" }}>
      <div style={{ width: "100%", maxWidth: 440, background: "#0e0d1a", border: "1px solid rgba(255,255,255,.1)", borderRadius: 20, padding: 26, display: "grid", gap: 14, boxShadow: "0 24px 70px rgba(0,0,0,.5)" }}>{children}</div>
    </div>
  );

  if (error) return shell(<div style={{ textAlign: "center" }}><h1 style={{ fontSize: 20, margin: "0 0 6px" }}>Payment unavailable</h1><p style={{ color: "#9ca3af", margin: 0 }}>{error}</p></div>);
  if (!link) return shell(<p style={{ color: "#9ca3af", textAlign: "center", margin: 0 }}>Loading…</p>);

  if (placed) {
    return shell(
      <div style={{ textAlign: "center", display: "grid", gap: 10 }}>
        <div style={{ width: 56, height: 56, borderRadius: "50%", background: "rgba(251,191,36,.15)", color: "#fbbf24", display: "grid", placeItems: "center", margin: "0 auto", fontSize: 26 }}>⏳</div>
        <h1 style={{ fontSize: 20, margin: 0 }}>Order received</h1>
        <p style={{ color: "#c9c8e0", margin: 0 }}>{link.title} · {formatMoney(link.amount, link.currency)} · {placed.label}</p>
        {placed.instructions && <p style={{ color: "#e5e4f5", margin: 0, whiteSpace: "pre-wrap", background: "#161527", borderRadius: 10, padding: 12, fontSize: 14, textAlign: "left" }}>{placed.instructions}</p>}
        <p style={{ color: "#9ca3af", margin: 0, fontSize: 13 }}>The seller will confirm your payment manually.</p>
      </div>,
    );
  }

  if (paid) {
    return shell(
      <div style={{ textAlign: "center", display: "grid", gap: 10 }}>
        <div style={{ width: 56, height: 56, borderRadius: "50%", background: "rgba(34,197,94,.15)", color: "#4ade80", display: "grid", placeItems: "center", margin: "0 auto", fontSize: 26 }}>✓</div>
        <h1 style={{ fontSize: 20, margin: 0 }}>Payment successful</h1>
        <p style={{ color: "#c9c8e0", margin: 0 }}>{paid.message}</p>
        <p style={{ color: "#9ca3af", margin: 0, fontSize: 13 }}>{link.title} · {formatMoney(link.amount, link.currency)}</p>
        {paid.redirectUrl && <a href={paid.redirectUrl} style={{ color: "#6ee7b7" }}>Continue →</a>}
      </div>,
    );
  }

  const kind = PAYMENT_KINDS.find((k) => k.id === link.kind)?.label ?? "";
  return shell(
    <form onSubmit={pay} style={{ display: "grid", gap: 12 }}>
      <div>
        <div style={{ fontSize: 11, letterSpacing: ".08em", textTransform: "uppercase", color: "#34d399", fontWeight: 800 }}>{kind} payment</div>
        <h1 style={{ fontSize: 22, margin: "4px 0 4px" }}>{link.title}</h1>
        {link.description && <p style={{ margin: 0, color: "#a9a8c4", fontSize: 14, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{link.description}</p>}
      </div>
      <div style={{ fontSize: 34, fontWeight: 900 }}>{formatMoney(link.amount, link.currency)}</div>
      {gateways.length === 0 ? (
        <p style={{ color: "#fca5a5", margin: 0, fontSize: 13 }}>Online payments aren&apos;t set up for this link yet. Please contact the seller.</p>
      ) : (
        <>
          <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Your name" aria-label="Your name" autoComplete="name" style={field} />
          <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Your email" aria-label="Your email" autoComplete="email" style={field} />
          {gateways.length > 1 && (
            <div role="radiogroup" aria-label="Payment method" style={{ display: "grid", gap: 6 }}>
              {gateways.map((g) => (
                <label key={g} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, padding: "9px 11px", borderRadius: 10, border: `1px solid ${gateway === g ? "#10b981" : "rgba(255,255,255,.1)"}`, cursor: "pointer" }}>
                  <input type="radio" name="gateway" checked={gateway === g} onChange={() => setGateway(g)} /> {(g === "cod" ? cod?.label || PAY_METHOD_LABEL.cod : PAY_METHOD_LABEL[g])}
                </label>
              ))}
            </div>
          )}
          {formErr && <div role="alert" style={{ color: "#fca5a5", fontSize: 13 }}>{formErr}</div>}
          <button type="submit" disabled={busy || !gateway} style={{ background: "linear-gradient(135deg,#10b981,#059669)", color: "#fff", border: 0, borderRadius: 12, padding: 13, fontWeight: 800, fontSize: 15, cursor: busy ? "wait" : "pointer", opacity: busy ? 0.65 : 1 }}>
            {busy ? "Please wait…" : gateway === "cod" ? "Place order" : `Pay ${formatMoney(link.amount, link.currency)}`}
          </button>
          <p style={{ margin: 0, textAlign: "center", color: "#6b6a85", fontSize: 11 }}>🔒 Secure payment — your card details never touch this site.</p>
        </>
      )}
    </form>,
  );
}

const field: React.CSSProperties = { background: "#161527", color: "#fff", border: "1px solid rgba(255,255,255,.1)", borderRadius: 10, padding: "12px 13px", fontSize: 15, outline: "none" };

export default function PayPage() {
  return <Suspense fallback={<div style={{ minHeight: "100vh", background: "#07060f" }} />}><PayContent /></Suspense>;
}
