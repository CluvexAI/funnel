"use client";

// The payment page an offer's "Claim This Offer" and "Claim Your Offer Now" buttons lead to (/offer/<slug>/pay).
// Step 1: the offer and its price, the UPI QR and UPI ID to pay to, then "I've Paid". Step 2: the payment reference (UTR) and a screenshot as proof,
// sent for an admin to check; the access is granted when the admin approves. Paying online (card, net banking) stays available below.
// The price is read from the offer on the server; nothing the page sends can change it.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { SubscriptionPay } from "@/components/billing/subscription-pay";
import { uploadToStorage } from "@/lib/uploads/client";
import { parseRich } from "@/lib/offers/content";
import { thanksUrl } from "./claim";
import type { OfferEligibility, PublicOfferPayload } from "@/lib/offers/types";

export interface OfferData {
  offer: PublicOfferPayload;
  eligibility: OfferEligibility;
  user: { name: string; email: string; workspace: string; kind?: "admin" | "reseller" } | null;
}
export interface Quote {
  ok: boolean; error?: string; label: string; amountMinor: number; baseMinor?: number; gstMinor?: number; termMonths: number;
  gateways: { id: string; label: string }[];
  manual: { upiId: string; name: string; bank: string } | null;
  orders: { id: string; status: string; method: string; amountMinor: number }[];
}

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const plain = (t: string) => parseRich(t).map((p) => p.text).join("");

/** The UPI payment link the QR holds: opens any UPI app with the payee, the amount and a note filled in. */
export function upiLink(upiId: string, name: string, amountInr: number, note: string): string {
  const q = new URLSearchParams({ pa: upiId, pn: name || "Cluvex", am: amountInr.toFixed(2), cu: "INR", tn: note.slice(0, 40) });
  return `upi://pay?${q.toString()}`;
}

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" aria-label="Copy UPI ID" title="Copy" onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }, () => {}); }} style={{ background: "none", border: 0, color: "var(--pay-purple)", cursor: "pointer", fontSize: "0.95rem", padding: "0 4px" }}>
      {done ? "✓" : "❐"}
    </button>
  );
}

/** `preview` shows the page from data it is given (nothing is fetched): for tests and for looking at the design. */
export interface PaidOrder { id: string; status: string; amountMinor: number; gateway: string; applied?: boolean; hasProof?: boolean }

export function OfferPayPage({ slug, preview }: { slug: string; preview?: { data: OfferData; quote: Quote | null; step?: 1 | 2; paidOrder?: PaidOrder } }) {
  const [data, setData] = useState<OfferData | null>(preview?.data ?? null);
  const [quote, setQuote] = useState<Quote | null>(preview?.quote ?? null);
  const [error, setError] = useState("");
  const [step, setStep] = useState<1 | 2>(preview?.step ?? 1);
  const [qr, setQr] = useState("");
  const [utr, setUtr] = useState("");
  const [proof, setProof] = useState<{ url: string; name: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [sent, setSent] = useState(false);
  const [online, setOnline] = useState(false);
  // After paying online the buyer lands here with ?paid=<order>: the order, and whether the screenshot has been sent.
  const [paidOrder, setPaidOrder] = useState<PaidOrder | null>(preview?.paidOrder ?? null);
  const [shotSent, setShotSent] = useState(false);

  useEffect(() => {
    if (preview) return;
    let alive = true;
    fetch(`/api/offers/${encodeURIComponent(slug)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then(async (res) => {
        if (!alive) return;
        if (!res.ok) { setError(res.error ?? "Offer not found."); return; }
        const d = res as OfferData;
        if (!d.user) { window.location.assign(`/reseller/login?next=${encodeURIComponent(`/offer/${slug}/pay`)}`); return; }
        setData(d);
        // A reseller who has paid online lands here (with ?paid=<order>) to upload the screenshot of the payment. Opened without it, the page still finds an online payment
        // they made for this offer and shows the same upload page; only when there is none does it show the UPI payment steps.
        const paid = new URLSearchParams(window.location.search).get("paid");
        if (d.user.kind !== "admin") {
          const o = await fetch("/api/billing/reseller-subscription", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "orders", offerSlug: slug }) }).then((x) => x.json()).catch(() => null) as { ok?: boolean; orders?: PaidOrder[] } | null;
          if (!alive) return;
          const list = o?.orders ?? [];
          const mine = paid ? (list.find((x) => x.id === paid) ?? list.find((x) => x.status === "paid" || x.status === "pending_review")) : list.find((x) => x.status === "paid");
          if (mine) { setPaidOrder(mine); return; }
        }
        if (d.offer.computedStatus !== "live") return;
        if (d.user.kind === "admin") {
          // An admin cannot pay: they see the page exactly as a reseller does, with the real payment details, and the sending is switched off.
          const c = await fetch("/api/control/credits", { cache: "no-store" }).then((x) => x.json()).catch(() => null) as { payee?: { upiId: string; name: string; bank: string } } | null;
          if (!alive) return;
          const p = c?.payee;
          const total = Math.round(d.offer.pricing.basePriceInr * (1 + d.offer.pricing.gstPercent / 100) * 100);
          setQuote({ ok: true, label: d.offer.name, amountMinor: total, termMonths: Math.max(1, Math.round(d.offer.pricing.accessDays / 30)), gateways: [], manual: p && (p.upiId || p.bank) ? { upiId: p.upiId, name: p.name, bank: p.bank } : null, orders: [] });
          return;
        }
        if (d.eligibility.eligible) {
          const q = await fetch("/api/billing/reseller-subscription", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "quote", offerSlug: slug }) }).then((x) => x.json()).catch(() => null) as Quote | null;
          if (!alive) return;
          if (q?.ok) setQuote(q); else setError(q?.error ?? "Couldn't load the price. Try again in a moment.");
        }
      })
      .catch(() => alive && setError("Couldn't reach the server. Check your internet connection."));
    return () => { alive = false; };
  }, [slug, preview]);

  const amountInr = quote ? quote.amountMinor / 100 : data ? data.offer.pricing.basePriceInr * (1 + data.offer.pricing.gstPercent / 100) : 0;
  const upi = quote?.manual?.upiId ?? "";

  // The QR is made in the browser from the UPI id and the amount, so nothing about the payment leaves the page.
  useEffect(() => {
    if (!upi || !quote) { setQr(""); return; }
    let alive = true;
    void import("qrcode").then((m) => m.toDataURL(upiLink(upi, quote.manual?.name ?? "", amountInr, data?.offer.name ?? "Offer"), { margin: 1, width: 384 })).then((u) => alive && setQr(u)).catch(() => alive && setQr(""));
    return () => { alive = false; };
  }, [upi, quote, amountInr, data]);

  const [shot, setShot] = useState(""); // the chosen screenshot, shown in the box
  const [over, setOver] = useState(false);
  const pickProof = useCallback(async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) { setMsg("Choose a picture (JPG, PNG or WebP) of the payment."); return; }
    setMsg(""); setProof(null); setUploading(true);
    setShot((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(file); });
    const r = await uploadToStorage(file, { kind: "image" });
    setUploading(false);
    if (r.ok) setProof({ url: r.url, name: r.name }); else { setMsg(r.error); setShot((old) => { if (old) URL.revokeObjectURL(old); return ""; }); }
  }, []);

  // Where the funnel goes next: the thank-you page, or when that page is switched off, the address of its button.
  const nextUrl = (): string => (data && data.offer.content.thanks.enabled === false ? data.offer.content.thanks.ctaHref || "/apps" : thanksUrl(slug));

  const sendShot = async () => {
    if (!paidOrder || !proof) return;
    setBusy(true); setMsg("");
    const r = await fetch("/api/billing/reseller-subscription", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "proof", offerSlug: slug, orderId: paidOrder.id, proofUrl: proof.url }) }).then((x) => x.json()).catch(() => null) as { ok?: boolean; error?: string } | null;
    setBusy(false);
    if (r?.ok) { setShotSent(true); if (!preview) window.location.assign(nextUrl()); } else setMsg(r?.error ?? "Could not send the screenshot. Try again.");
  };

  const submit = async () => {
    setBusy(true); setMsg("");
    const r = await fetch("/api/billing/reseller-subscription", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "manual", offerSlug: slug, reference: utr, ...(proof ? { proofUrl: proof.url } : {}) }) }).then((x) => x.json()).catch(() => null) as { ok?: boolean; error?: string } | null;
    setBusy(false);
    if (r?.ok) { setSent(true); if (!preview) setTimeout(() => window.location.assign(nextUrl()), 1200); } else setMsg(r?.error ?? "Couldn't send your payment details. Try again.");
  };

  const proofBox = (
        <div style={{ display: "flex", justifyContent: "center", margin: "1rem 0" }}>
          <label
            onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); void pickProof(e.dataTransfer.files?.[0]); }}
            style={{ width: 192, height: 192, borderRadius: 14, border: `1px dashed ${over ? "var(--pay-purple)" : "var(--pay-line)"}`, background: over ? "rgba(139, 92, 246, 0.08)" : "rgba(255,255,255,0.02)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--pay-muted)", fontSize: "0.8rem", boxSizing: "border-box", cursor: "pointer", overflow: "hidden", position: "relative", padding: 12 }}
          >
            <input type="file" accept="image/*" aria-label="Screenshot of the payment" onChange={(e) => void pickProof(e.target.files?.[0])} style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer", width: "100%", height: "100%" }} />
            {shot ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={shot} alt="Your payment screenshot" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", borderRadius: 8, opacity: uploading ? 0.5 : 1 }} />
            ) : (
              <span><span aria-hidden style={{ display: "block", fontSize: "1.6rem", marginBottom: 6 }}>⬆</span>{data?.offer.content.upload.boxHint ?? "Tap to add a screenshot of the payment"}<br /><span style={{ fontSize: "0.7rem" }}>JPG, PNG or WebP · optional</span></span>
            )}
          </label>
        </div>
  );

  const wrap = (children: React.ReactNode) => <div className="offer-pay"><div style={{ maxWidth: 672, margin: "0 auto", padding: "2.4rem 1rem 3rem" }}>{children}</div></div>;
  const Closed = ({ title, text }: { title: string; text: string }) => wrap(
    <div className="pay-card" style={{ textAlign: "center", padding: "2rem 1.4rem" }}>
      <h1 style={{ fontSize: "1.3rem", margin: "0 0 0.5rem" }}>{title}</h1>
      <p style={{ color: "var(--pay-muted)", margin: "0 0 1.2rem", lineHeight: 1.6 }}>{text}</p>
      <Link href={`/offer/${slug}`} className="pay-btn" style={{ display: "inline-block", width: "auto", padding: "0.8rem 1.6rem", textDecoration: "none" }}>Back to the offer</Link>
    </div>,
  );

  if (error) return <Closed title="Something went wrong" text={error} />;
  if (!data) return wrap(<p style={{ textAlign: "center", color: "var(--pay-muted)" }}>Loading…</p>);
  if (paidOrder) {
    const o = data.offer;
    const amount = inr(paidOrder.amountMinor / 100);
    const up = o.content.upload;
    return wrap(
      <>
        <div style={{ textAlign: "center", marginBottom: "1.6rem" }}>
          <div className="pay-mono" style={{ color: "var(--pay-green)", fontSize: "0.72rem", fontWeight: 800, letterSpacing: "0.16em" }}>{up.eyebrow}</div>
          <h1 className="pay-grad" style={{ fontSize: "clamp(1.9rem, 6vw, 2.6rem)", fontWeight: 800, margin: "0.5rem 0 0.4rem" }}>{up.heading}</h1>
          <p style={{ color: "var(--pay-muted)", margin: 0, fontSize: "0.95rem" }}>{up.sub}{paidOrder.applied ? " Your offer is active." : ""}{paidOrder.hasProof ? " A screenshot of this payment has already been sent: you can send another to replace it." : ""}</p>
        </div>

        {shotSent ? (
          <div className="pay-card" role="status" style={{ textAlign: "center", padding: "2rem 1.4rem" }}>
            <div style={{ fontSize: "2rem" }}>✅</div>
            <h2 style={{ fontSize: "1.2rem", margin: "0.6rem 0" }}>Screenshot sent. Thank you!</h2>
            <p style={{ color: "var(--pay-muted)", lineHeight: 1.6, margin: "0 0 1.2rem" }}>We have your screenshot with the payment.</p>
            <Link href={nextUrl()} className="pay-btn" style={{ display: "inline-block", width: "auto", padding: "0.8rem 1.6rem", textDecoration: "none" }}>Continue</Link>
          </div>
        ) : (
          <>
            <div className="pay-card" style={{ textAlign: "center", padding: "1.6rem 1.4rem", marginBottom: "1.2rem" }}>
              <div style={{ fontWeight: 800 }}>{up.cardTitle}</div>
              <div style={{ color: "var(--pay-muted)", fontSize: "0.85rem", marginTop: 6 }}>Paid online{paidOrder.gateway && paidOrder.gateway !== "manual" ? ` via ${paidOrder.gateway.charAt(0).toUpperCase()}${paidOrder.gateway.slice(1)}` : ""}</div>
              <div style={{ display: "inline-block", marginTop: "1rem" }} className="pay-gold pay-amount">
                <span style={{ fontSize: "1.6rem", fontWeight: 800, color: "var(--pay-gold)" }}>{amount}</span> <span style={{ fontSize: "0.72rem", color: "var(--pay-muted)" }}>{o.pricing.accessDays} days · GST included</span>
              </div>
              {proofBox}
              {uploading ? <p role="status" style={{ color: "var(--pay-muted)", fontSize: "0.78rem", margin: "0 0 0.6rem" }}>Uploading…</p> : null}
              {proof ? <p role="status" style={{ color: "var(--pay-green)", fontSize: "0.78rem", margin: "0 0 0.6rem" }}>✓ {proof.name} added</p> : null}
              <p style={{ color: "var(--pay-muted)", fontSize: "0.74rem", margin: "0.4rem 0 0" }}>{up.note}</p>
              {msg ? <p role="alert" style={{ color: "var(--pay-red)", fontSize: "0.82rem", margin: "0.8rem 0 0" }}>{msg}</p> : null}
            </div>
            <button type="button" className="pay-btn" disabled={!proof || busy || uploading} onClick={() => void sendShot()}>{busy ? "Sending…" : up.sendLabel}</button>
            <Link href={nextUrl()} style={{ display: "block", textAlign: "center", marginTop: "0.9rem", color: "var(--pay-muted)", fontSize: "0.82rem" }}>{up.skipLabel} →</Link>
          </>
        )}
      </>,
    );
  }
  const { offer, eligibility } = data;
  if (offer.computedStatus !== "live") return <Closed title={offer.computedStatus === "scheduled" ? "This offer has not opened yet" : offer.computedStatus === "paused" ? "This offer is paused right now" : "This offer has closed"} text="You can't pay for it at the moment." />;
  const isAdmin = data.user?.kind === "admin";
  const blocked = !isAdmin && !eligibility.eligible; // a reseller this offer is not for: the page still shows, with the reason where the payment would be
  if (!quote && !blocked) return wrap(<p style={{ textAlign: "center", color: "var(--pay-muted)" }}>Loading the price…</p>);

  const heading = plain(offer.content.final.heading) || "Claim your offer";
  const bullets = offer.content.priceCard.bullets.map((b) => plain(b.text)).filter(Boolean).slice(0, 5);
  const waiting = quote?.orders.filter((o) => o.status === "pending_review").length ?? 0;
  const manual = quote?.manual ?? null;
  const total = inr(amountInr);
  const per = `${total} / ${offer.pricing.accessDays} days · GST included`;
  const canNext = utr.trim().length >= 6 && !busy && !uploading && !isAdmin;

  return wrap(
    <>
      <div style={{ textAlign: "center", marginBottom: "1.6rem" }}>
        <div className="pay-mono" style={{ color: "var(--pay-purple)", fontSize: "0.72rem", fontWeight: 800, letterSpacing: "0.16em" }}>GET STARTED</div>
        <h1 className="pay-grad" style={{ fontSize: "clamp(1.9rem, 6vw, 2.6rem)", fontWeight: 800, margin: "0.5rem 0 0.4rem" }}>{heading}</h1>
        <p style={{ color: "var(--pay-muted)", margin: 0, fontSize: "0.95rem" }}>{manual || blocked ? "Pay via UPI · We check your payment · Access is granted" : "Pay online · Access is granted right away"}</p>
      </div>

      {isAdmin ? (
        <div role="note" className="pay-card" style={{ padding: "0.8rem 1rem", marginBottom: "1.2rem", fontSize: "0.82rem", color: "var(--pay-muted)", textAlign: "center" }}>
          <b style={{ color: "#fff" }}>Admin preview.</b> This is the page resellers see. Payments are switched off for admin accounts.
        </div>
      ) : null}

      <div className="pay-tile pay-gold" style={{ marginBottom: "1.2rem", maxWidth: 336 }}>
        <span aria-hidden>💎</span> <b style={{ color: "var(--pay-gold)" }}>{total}</b> <span style={{ fontSize: "0.7rem", color: "var(--pay-gold)" }}>incl. GST</span>
        <div style={{ fontSize: "0.68rem", color: "var(--pay-muted)", marginTop: 2 }}>{offer.content.priceCard.badge || offer.name}</div>
      </div>

      <div className="pay-card pay-gold" style={{ display: "flex", justifyContent: "space-between", gap: "1.2rem", flexWrap: "wrap", alignItems: "center", padding: "1.6rem 1.8rem", marginBottom: "1.6rem" }}>
        <div style={{ minWidth: 220 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span aria-hidden style={{ fontSize: "2rem" }}>💎</span>
            <span style={{ fontSize: "2.4rem", fontWeight: 800, color: "var(--pay-gold)", lineHeight: 1 }}>{total}</span>
          </div>
          <div style={{ color: "var(--pay-gold)", fontWeight: 800, margin: "0.5rem 0 0.2rem" }}>{per}</div>
          <div style={{ color: "var(--pay-muted)", fontSize: "0.82rem" }}>{offer.pricing.creditsGrant ? `${inr(offer.pricing.creditsGrant)} credits + ` : ""}{offer.pricing.accessDays} days of software access</div>
        </div>
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6, fontSize: "0.78rem", color: "var(--pay-muted)" }}>
          {bullets.map((b, i) => <li key={i}><span style={{ color: "var(--pay-gold)", marginRight: 6 }}>✓</span>{b}</li>)}
        </ul>
      </div>

      {blocked ? (
        <div className="pay-card" role="alert" style={{ textAlign: "center", padding: "1.8rem 1.4rem" }}>
          <div className="pay-mono" style={{ color: "var(--pay-red)", fontSize: "0.7rem", letterSpacing: "0.12em", fontWeight: 800 }}>NOT AVAILABLE FOR YOUR ACCOUNT</div>
          <p style={{ color: "var(--pay-muted)", lineHeight: 1.6, margin: "0.7rem 0 1.2rem" }}>{eligibility.reason ?? "You are not eligible for this offer."}</p>
          <Link href={`/offer/${slug}`} className="pay-btn" style={{ display: "inline-block", width: "auto", padding: "0.8rem 1.6rem", textDecoration: "none" }}>Back to the offer</Link>
        </div>
      ) : null}

      {!blocked && manual ? (
        <>
          <div role="group" aria-label="Steps" style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 10, marginBottom: "1.4rem" }}>
            <span className={`pay-step${step === 1 ? " on" : ""}`}>1. Pay via UPI</span>
            <span aria-hidden style={{ width: 28, borderTop: "1px solid var(--pay-line)" }} />
            <span className={`pay-step${step === 2 ? " on" : ""}`}>2. Upload Proof</span>
          </div>

          {sent ? (
            <div className="pay-card" role="status" style={{ textAlign: "center", padding: "2rem 1.4rem" }}>
              <div style={{ fontSize: "2rem" }}>✅</div>
              <h2 style={{ fontSize: "1.2rem", margin: "0.6rem 0" }}>Thank you! Your payment is being checked</h2>
              <p style={{ color: "var(--pay-muted)", lineHeight: 1.6, margin: "0 0 1.2rem" }}>We will check your payment and activate your offer. You will see it on your dashboard once it is approved.</p>
              <Link href={nextUrl()} className="pay-btn" style={{ display: "inline-block", width: "auto", padding: "0.8rem 1.6rem", textDecoration: "none" }}>Continue</Link>
            </div>
          ) : step === 1 ? (
            <>
              <div className="pay-card" style={{ textAlign: "center", padding: "1.6rem 1.4rem", marginBottom: "1.2rem" }}>
                <div style={{ fontWeight: 800 }}>Pay to {manual.name || "Cluvex"}</div>
                <div style={{ display: "inline-block", marginTop: "1rem" }} className="pay-gold pay-amount">
                  <span style={{ fontSize: "1.6rem", fontWeight: 800, color: "var(--pay-gold)" }}>{total}</span> <span style={{ fontSize: "0.72rem", color: "var(--pay-muted)" }}>{per}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "center", margin: "1rem 0" }}>
                  <div style={{ width: 192, height: 192, borderRadius: 14, border: "1px dashed var(--pay-line)", background: qr ? "#fff" : "rgba(255,255,255,0.02)", display: "flex", alignItems: "center", justifyContent: "center", padding: qr ? 8 : 16, color: "var(--pay-muted)", fontSize: "0.8rem", boxSizing: "border-box" }}>
                    {qr ? <img src={qr} alt={`UPI QR code to pay ${total}`} width={176} height={176} /> : <span>{upi ? "Making the QR…" : <>QR not available.<br />Use the bank details below.</>}</span>}
                  </div>
                </div>
                {upi ? (
                  <>
                    <div className="pay-mono" style={{ color: "var(--pay-muted)", fontSize: "0.7rem", letterSpacing: "0.1em" }}>UPI ID</div>
                    <div className="pay-mono" style={{ fontSize: "1rem", marginTop: 4 }}>{upi} <Copy text={upi} /></div>
                  </>
                ) : null}
                {manual.bank ? <pre className="pay-mono" style={{ whiteSpace: "pre-wrap", color: "var(--pay-muted)", fontSize: "0.8rem", margin: "1rem 0 0", textAlign: "center" }}>{manual.bank}</pre> : null}
                {waiting ? <p style={{ color: "var(--pay-muted)", fontSize: "0.78rem", margin: "1rem 0 0" }}>{waiting} payment{waiting > 1 ? "s" : ""} of yours waiting to be checked.</p> : null}
              </div>
              <button type="button" className="pay-btn" onClick={() => setStep(2)}>I&apos;ve Paid → Upload Proof</button>
            </>
          ) : (
            <>
              <div className="pay-card" style={{ textAlign: "center", padding: "1.6rem 1.4rem", marginBottom: "1.2rem" }}>
                <div style={{ fontWeight: 800 }}>Upload your payment proof</div>
                <div style={{ color: "var(--pay-muted)", fontSize: "0.85rem", marginTop: 6 }}>Paid to {manual?.name || "Cluvex"}</div>
                <div style={{ display: "inline-block", marginTop: "1rem" }} className="pay-gold pay-amount">
                  <span style={{ fontSize: "1.6rem", fontWeight: 800, color: "var(--pay-gold)" }}>{total}</span> <span style={{ fontSize: "0.72rem", color: "var(--pay-muted)" }}>{per}</span>
                </div>

                {proofBox}
                {uploading ? <p role="status" style={{ color: "var(--pay-muted)", fontSize: "0.78rem", margin: "0 0 0.6rem" }}>Uploading…</p> : null}
                {proof ? <p role="status" style={{ color: "var(--pay-green)", fontSize: "0.78rem", margin: "0 0 0.6rem" }}>✓ {proof.name} added. <button type="button" onClick={() => { setProof(null); setShot((old) => { if (old) URL.revokeObjectURL(old); return ""; }); }} style={{ background: "none", border: 0, color: "var(--pay-muted)", textDecoration: "underline", cursor: "pointer", fontSize: "0.78rem" }}>Remove</button></p> : null}

                <label htmlFor="pay-utr" className="pay-mono" style={{ display: "block", color: "var(--pay-muted)", fontSize: "0.7rem", letterSpacing: "0.1em", marginTop: "0.4rem" }}>PAYMENT REFERENCE (UTR)</label>
                <input id="pay-utr" className="pay-input" value={utr} maxLength={40} onChange={(e) => setUtr(e.target.value)} placeholder="For example 412345678901" autoComplete="off" style={{ maxWidth: 320, margin: "6px auto 0", textAlign: "center", display: "block" }} />
                <p style={{ color: "var(--pay-muted)", fontSize: "0.74rem", margin: "0.7rem 0 0" }}>The UTR is the 12-digit reference in your UPI app after paying exactly <b style={{ color: "var(--pay-gold)" }}>{total}</b>.</p>
                {msg ? <p role="alert" style={{ color: "var(--pay-red)", fontSize: "0.82rem", margin: "0.8rem 0 0" }}>{msg}</p> : null}
              </div>
              <button type="button" className="pay-btn" disabled={!canNext} onClick={() => void submit()}>{busy ? "Sending…" : "Send for approval"}</button>
              {isAdmin ? <p style={{ textAlign: "center", color: "var(--pay-muted)", fontSize: "0.78rem", margin: "0.7rem 0 0" }}>Admin accounts cannot send a payment. Sign in as a reseller to try it.</p> : null}
              <button type="button" onClick={() => setStep(1)} style={{ display: "block", margin: "0.9rem auto 0", background: "none", border: 0, color: "var(--pay-muted)", cursor: "pointer", fontSize: "0.82rem" }}>← Back to the payment details</button>
            </>
          )}
        </>
      ) : null}

      {blocked || !quote ? null : quote.gateways.length ? (
        <div style={{ marginTop: "1.6rem" }}>
          {manual ? (
            <button type="button" aria-expanded={online} onClick={() => setOnline(!online)} style={{ display: "block", margin: "0 auto", background: "none", border: 0, color: "var(--pay-purple)", cursor: "pointer", fontSize: "0.86rem", textDecoration: "underline" }}>{online ? "Hide online payment" : "Pay online instead (card, net banking, wallet)"}</button>
          ) : null}
          {online || !manual ? (
            <div className="pay-card" style={{ marginTop: "1rem", padding: "1.2rem" }}>
              <SubscriptionPay purpose="reseller" offerSlug={slug} returnTo="offer" hideHeader buttonLabel={`Pay ${total} online`} style={{ background: "transparent", border: "none", padding: 0 }} />
            </div>
          ) : null}
        </div>
      ) : !manual ? <div className="pay-card" style={{ padding: "1.4rem", textAlign: "center", color: "var(--pay-muted)" }}>Payment isn&apos;t set up yet. Please ask your admin.</div> : null}

      <p style={{ textAlign: "center", marginTop: "1.6rem" }}><Link href={`/offer/${slug}`} style={{ color: "var(--pay-muted)", fontSize: "0.8rem" }}>← Back to the offer</Link></p>
    </>,
  );
}
