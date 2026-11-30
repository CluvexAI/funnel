"use client";

/**
 * Digital Products — what a visitor sees on a landing page: the live product (read from the server, never from the page) and the
 * checkout window. In the builder (editor / preview) the window opens but nothing is charged. A paid buyer is also sent to the page's
 * pipeline as a lead.
 */
import { useEffect, useState } from "react";
import { submitLead } from "@/components/pipeline/store";
import { recordLead } from "@/components/funnel/storage";
import { CURRENCY_SYMBOL } from "@/lib/payments/shared";
import { COUNTRY_DIAL, defaultDialFor, joinPhone, type PublicProduct, type PublicUpi } from "@/lib/digital-products/shared";

type GatewayId = "razorpay" | "stripe" | "paypal";
export interface ProductInfo { product: PublicProduct; buyable: boolean; gateways: GatewayId[]; /** The seller's UPI details, when this product can be paid that way. */ upi?: PublicUpi | null }
type Method = GatewayId | "upi";
export type ProductState = { status: "idle" | "loading" | "missing" } | ({ status: "ready" } & ProductInfo);

const GATEWAY_LABEL: Record<Method, string> = { razorpay: "Card / UPI (Razorpay)", stripe: "Card (Stripe)", paypal: "PayPal", upi: "Pay by UPI (any UPI app)" };

export const formatPrice = (amount: number, currency: string): string => `${CURRENCY_SYMBOL[currency] ?? `${currency} `}${amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** Loads one product's public details. An empty id (nothing chosen yet) is "idle". */
export function useProduct(productId: string): ProductState {
  const [state, setState] = useState<ProductState>({ status: productId ? "loading" : "idle" });
  useEffect(() => {
    if (!productId) { setState({ status: "idle" }); return; }
    let live = true;
    setState({ status: "loading" });
    fetch(`/api/dp/${encodeURIComponent(productId)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => { if (live) setState(d.ok ? { status: "ready", product: d.product, buyable: !!d.buyable, gateways: d.gateways ?? [], upi: d.upi ?? null } : { status: "missing" }); })
      .catch(() => { if (live) setState({ status: "missing" }); });
    return () => { live = false; };
  }, [productId]);
  return state;
}

interface RzpInstance { open: () => void; on: (e: string, cb: (r: { error?: { description?: string } }) => void) => void }
type RzpWindow = Window & { Razorpay?: new (o: Record<string, unknown>) => RzpInstance };
function loadRazorpay(): Promise<boolean> {
  return new Promise((resolve) => {
    if ((window as RzpWindow).Razorpay) return resolve(true);
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}

/** The landing page this window is on (`/f/<slug>`), so the seller's orders show where they came from. */
const pageKeyOf = (): string => (typeof window === "undefined" ? "" : /^\/f\/([^/?#]+)/.exec(window.location.pathname)?.[1] ?? "");

/** Drop-down lists are drawn by the browser: give them the window's dark colours so the options are readable. */
const optionStyle: React.CSSProperties = { background: "#0e0d1a", color: "#f3f2ff" };
const field: React.CSSProperties = { colorScheme: "dark",  width: "100%", padding: "11px 14px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(255,255,255,0.06)", color: "#f3f2ff", fontSize: "0.92rem", boxSizing: "border-box" };

export function CheckoutWindow({ productId, info, mode, pipelineId, onClose, prefill, onPaid, next }: {
  productId: string; info: ProductInfo; mode: "editor" | "preview" | "live"; pipelineId: string | null; onClose: () => void;
  /** A cart checkout: the buyer's details carry over, and after payment the next product can be opened. */
  prefill?: { name: string; email: string; phone?: string; dial?: string }; onPaid?: (buyer: { name: string; email: string; phone: string; dial: string }) => void; next?: { left: number; go: () => void };
}) {
  const { product } = info;
  const [name, setName] = useState(prefill?.name ?? "");
  const [email, setEmail] = useState(prefill?.email ?? "");
  const [dial, setDial] = useState(prefill?.dial || defaultDialFor(product.currency));
  const [phone, setPhone] = useState(prefill?.phone ?? "");
  const methods: Method[] = [...info.gateways, ...(info.upi ? (["upi"] as Method[]) : [])];
  const [gateway, setGateway] = useState<Method>(methods[0] ?? "razorpay");
  const [ref, setRef] = useState("");
  const [placed, setPlaced] = useState<string | null>(null); // a UPI order the seller still has to confirm
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [paid, setPaid] = useState<{ message: string; downloadPath: string } | null>(null);

  const post = async (body: Record<string, unknown>): Promise<{ ok: boolean; d: Record<string, unknown> }> => {
    try {
      const r = await fetch(`/api/dp/${encodeURIComponent(productId)}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, pageKey: pageKeyOf() }) });
      const d = (await r.json().catch(() => ({}))) as Record<string, unknown>;
      return { ok: r.ok && d.ok === true, d };
    } catch { return { ok: false, d: { error: "Couldn't reach the server. Check your connection." } }; }
  };

  const success = (d: Record<string, unknown>) => {
    recordLead(name);
    if (pipelineId) {
      submitLead({
        pipelineId, name, email,
        phone: phone.trim() ? joinPhone(dial, phone) : "",
        formSnapshot: [{ question: "Purchased", fieldType: "text", answer: product.title, order: 0 }, { question: "Name", fieldType: "text", answer: name, order: 1 }, { question: "Email", fieldType: "email", answer: email, order: 2 }, { question: "Mobile", fieldType: "text", answer: joinPhone(dial, phone), order: 3 }],
        sourceMeta: { pageTitle: document.title || undefined, url: window.location.href },
        dedupeWindowHours: 48,
      });
    }
    setPaid({ message: String(d.message ?? "Thank you!"), downloadPath: String(d.downloadPath ?? "") });
    onPaid?.({ name: name.trim(), email: email.trim(), phone, dial });
  };

  // On a live page a product that can't be paid for (no payment method connected) says so, instead of failing after the buyer typed their details.
  const unpayable = mode === "live" && (!info.buyable || methods.length === 0);

  const pay = async () => {
    if (unpayable) return setError("This store can't take payments yet. Please contact the seller.");
    if (!name.trim()) return setError("Please enter your name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return setError("Please enter a valid email address.");
    const full = joinPhone(dial, phone);
    if (!full) return setError("Please enter a valid mobile number and choose its country code.");
    setError("");
    if (mode !== "live") return setError("Preview only: no payment is taken here. Publish the page to sell.");
    setBusy(true);
    const base = { name: name.trim(), email: email.trim(), phone: full };
    if (gateway === "upi") {
      const r = await post({ action: "upi-order", ...base, ref: ref.trim() });
      setBusy(false);
      if (!r.ok) return setError(String(r.d.error ?? "Couldn't place the order."));
      recordLead(name);
      setPlaced(String(r.d.message ?? "Thank you! The seller will confirm your payment, then email your download link."));
      onPaid?.({ name: base.name, email: base.email, phone, dial });
      return;
    }
    if (gateway === "stripe" || gateway === "paypal") {
      const r = await post({ action: gateway === "stripe" ? "checkout" : "paypal-checkout", ...base });
      if (r.ok && typeof r.d.url === "string") { window.location.assign(r.d.url); return; }
      setError(String(r.d.error ?? "Couldn't start the payment.")); setBusy(false); return;
    }
    const order = await post({ action: "order", ...base });
    if (!order.ok) { setError(String(order.d.error ?? "Couldn't start the payment.")); setBusy(false); return; }
    if (!(await loadRazorpay())) { setError("Couldn't load the payment window. Check your connection."); setBusy(false); return; }
    const Rzp = (window as RzpWindow).Razorpay!;
    const rz = new Rzp({
      key: order.d.keyId, amount: order.d.amount, currency: order.d.currency, order_id: order.d.razorpayOrderId, name: product.title, description: product.title,
      prefill: { name: base.name, email: base.email, contact: full },
      handler: async (resp: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
        const v = await post({ action: "verify", ...base, orderId: order.d.orderId, razorpayOrderId: resp.razorpay_order_id, paymentId: resp.razorpay_payment_id, signature: resp.razorpay_signature });
        if (v.ok) success(v.d); else setError(String(v.d.error ?? "Payment couldn't be verified."));
        setBusy(false);
      },
      modal: { ondismiss: () => setBusy(false) },
    });
    rz.on("payment.failed", (r) => { setError(r.error?.description ?? "Payment failed."); setBusy(false); });
    rz.open();
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={`Buy ${product.title}`} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 2147483000, background: "rgba(5,4,12,0.72)", display: "grid", placeItems: "center", padding: 16 }}>
      <div style={{ width: "100%", maxWidth: 440, maxHeight: "92vh", overflow: "auto", background: "#0e0d1a", color: "#f3f2ff", border: "1px solid rgba(255,255,255,.12)", borderRadius: 18, padding: 24, display: "grid", gap: 12, fontFamily: "system-ui,-apple-system,Segoe UI,sans-serif" }}>
        {placed ? (
          <div style={{ display: "grid", gap: 10, textAlign: "center" }}>
            <div style={{ fontSize: 34 }} aria-hidden="true">🕒</div>
            <h2 style={{ margin: 0, fontSize: 20 }}>Order placed</h2>
            <p style={{ margin: 0, color: "#c9c8e0" }}>{placed}</p>
            <p style={{ margin: 0, fontSize: 12, color: "#9ca3af" }}>We&apos;ll email the link to {email.trim()} once your payment is confirmed.</p>
            {next ? <button type="button" onClick={next.go} style={{ padding: "11px 16px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.25)", background: "transparent", color: "inherit", fontWeight: 800, cursor: "pointer" }}>Next item ({next.left} left in your cart) →</button> : <button type="button" onClick={onClose} style={{ padding: "11px 16px", borderRadius: 10, border: "none", background: "var(--btn-bg, #8b5cf6)", color: "var(--btn-text, #fff)", fontWeight: 800, cursor: "pointer" }}>Done</button>}
          </div>
        ) : paid ? (
          <div style={{ display: "grid", gap: 10, textAlign: "center" }}>
            <div style={{ fontSize: 34 }} aria-hidden="true">🎉</div>
            <h2 style={{ margin: 0, fontSize: 20 }}>Payment received</h2>
            <p style={{ margin: 0, color: "#c9c8e0" }}>{paid.message}</p>
            <a href={paid.downloadPath} style={{ padding: "12px 18px", borderRadius: 10, background: "var(--btn-bg, #8b5cf6)", color: "var(--btn-text, #fff)", fontWeight: 800, textDecoration: "none" }}>Download now</a>
            <p style={{ margin: 0, fontSize: 12, color: "#9ca3af" }}>We also emailed the link to {email.trim()}.</p>
            {next ? <button type="button" onClick={next.go} style={{ padding: "11px 16px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.25)", background: "transparent", color: "inherit", fontWeight: 800, cursor: "pointer" }}>Next item ({next.left} left in your cart) →</button> : null}
          </div>
        ) : (
          <>
            <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
              {product.coverUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={product.coverUrl} alt="" style={{ width: 64, height: 64, objectFit: "cover", borderRadius: 10 }} /> : null}
              <div style={{ minWidth: 0 }}>
                <b style={{ display: "block", fontSize: 16 }}>{product.title}</b>
                <span style={{ fontWeight: 800 }}>{formatPrice(product.price, product.currency)}</span>
                {product.compareAtPrice ? <s style={{ marginLeft: 8, color: "#9ca3af", fontSize: 13 }}>{formatPrice(product.compareAtPrice, product.currency)}</s> : null}
              </div>
            </div>
            <input style={field} placeholder="Your name" aria-label="Your name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
            <input style={field} placeholder="Email for your download link" aria-label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <div style={{ display: "flex", gap: 8 }}>
              <select style={{ ...field, width: 118, flexShrink: 0 }} aria-label="Country code" value={dial} onChange={(e) => setDial(e.target.value)}>
                {COUNTRY_DIAL.map(([country, code]) => <option key={country} value={code} style={optionStyle}>{country} +{code}</option>)}
              </select>
              <input style={field} placeholder="Mobile number" aria-label="Mobile number" type="tel" inputMode="tel" autoComplete="tel-national" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            {methods.length > 1 ? (
              <select style={field} aria-label="Payment method" value={gateway} onChange={(e) => setGateway(e.target.value as Method)}>
                {methods.map((g) => <option key={g} value={g} style={optionStyle}>{GATEWAY_LABEL[g]}</option>)}
              </select>
            ) : null}
            {gateway === "upi" && info.upi ? (
              <div style={{ display: "grid", gap: 10, padding: 14, borderRadius: 12, border: "1px solid rgba(255,255,255,0.18)", background: "rgba(255,255,255,0.04)", textAlign: "center" }}>
                <span style={{ fontSize: 13, color: "#c9c8e0" }}>Pay <b style={{ color: "#fff" }}>{formatPrice(product.price, product.currency)}</b> to {info.upi.name}</span>
                {info.upi.qrUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={info.upi.qrUrl} alt="UPI QR code" width={180} height={180} style={{ width: 180, height: 180, objectFit: "contain", background: "#fff", borderRadius: 12, padding: 6, justifySelf: "center" }} /> : null}
                <div style={{ display: "flex", gap: 8, justifyContent: "center", alignItems: "center", flexWrap: "wrap" }}>
                  <code style={{ fontSize: 14, overflowWrap: "anywhere" }}>{info.upi.id}</code>
                  <button type="button" onClick={() => void navigator.clipboard?.writeText(info.upi!.id)} style={{ background: "none", border: "1px solid rgba(255,255,255,0.25)", color: "inherit", borderRadius: 8, padding: "3px 10px", cursor: "pointer", fontSize: 12 }}>Copy</button>
                </div>
                <a href={`upi://pay?pa=${encodeURIComponent(info.upi.id)}&pn=${encodeURIComponent(info.upi.name)}&am=${product.price.toFixed(2)}&cu=INR&tn=${encodeURIComponent(product.title.slice(0, 40))}`} style={{ color: "var(--btn-bg, #8b5cf6)", fontWeight: 700, fontSize: 14 }}>Open my UPI app</a>
                <input style={field} placeholder="UPI transaction / reference ID (optional)" aria-label="UPI transaction ID" maxLength={40} value={ref} onChange={(e) => setRef(e.target.value)} />
                <span style={{ fontSize: 12, color: "#9ca3af" }}>After paying, tap “I&apos;ve paid”. The seller confirms your payment and emails your download link.</span>
              </div>
            ) : null}
            {unpayable ? <div role="alert" style={{ color: "#fca5a5", fontSize: 13 }}>This store can&apos;t take payments yet. Please contact the seller.</div> : null}
            {error && !unpayable ? <div role="alert" style={{ color: "#fca5a5", fontSize: 13 }}>{error}</div> : null}
            <button type="button" disabled={busy || unpayable} onClick={() => void pay()} style={{ padding: "13px 18px", borderRadius: 10, border: "none", background: "var(--btn-bg, #8b5cf6)", color: "var(--btn-text, #fff)", fontWeight: 900, fontSize: 15, cursor: busy ? "wait" : "pointer", opacity: busy || unpayable ? 0.6 : 1 }}>
              {busy ? "Please wait…" : gateway === "upi" ? "I've paid — notify the seller" : `Pay ${formatPrice(product.price, product.currency)}`}
            </button>
            <p style={{ margin: 0, fontSize: 12, color: "#9ca3af", textAlign: "center" }}>{gateway === "upi" ? "Download unlocks once the seller confirms your payment." : "Instant download after payment."} {product.fileCount} file{product.fileCount === 1 ? "" : "s"}.</p>
            <button type="button" onClick={onClose} style={{ background: "none", border: "none", color: "#9ca3af", cursor: "pointer", fontSize: 13 }}>Cancel</button>
          </>
        )}
      </div>
    </div>
  );
}
