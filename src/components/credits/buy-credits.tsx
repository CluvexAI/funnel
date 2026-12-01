"use client";

// "Buy Credits" and "Top Up". Step 1: pick a pack or type an amount, press Continue. Step 2: pay.
//   - Pay online (Razorpay), when the server has the platform keys: the credits arrive as soon as the payment is verified.
//   - UPI / bank transfer: scan the QR or use the details, then enter the payment reference. An admin approves it and the credits are added.
// Both buttons open the same dialog; Top Up starts on the custom amount.

import { useEffect, useState } from "react";
import { Modal, toast } from "@/components/pipeline/ui";
import { CREDITS_CHANGED_EVENT, type CreditsInfo } from "./use-credits";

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

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const box: React.CSSProperties = { border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.75rem", fontSize: "0.82rem", color: "var(--text-secondary)" };
const lab: React.CSSProperties = { display: "block", fontSize: "0.78rem", fontWeight: 600, color: "var(--text-secondary)", margin: "1rem 0 0.4rem" };

function upiLink(p: CreditsInfo["payee"], amount: number): string {
  const q = new URLSearchParams({ pa: p.upiId, pn: p.name || "Cluvex", am: String(amount), cu: "INR", tn: "Cluvex Build Credits" });
  return `upi://pay?${q.toString()}`;
}

function Qr({ text }: { text: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let alive = true;
    void import("qrcode").then((m) => m.toDataURL(text, { margin: 1, width: 200 })).then((u) => { if (alive) setSrc(u); }).catch(() => undefined);
    return () => { alive = false; };
  }, [text]);
  // Always dark on white: scanners need the contrast, whatever the theme.
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} width={176} height={176} alt="UPI QR code" style={{ borderRadius: 8, background: "white" }} /> : <div style={{ width: 176, height: 176 }} />;
}

export function BuyCreditsModal({ info, startCustom = false, onClose }: { info: CreditsInfo; startCustom?: boolean; onClose: () => void }) {
  const [step, setStep] = useState<"choose" | "pay">("choose");
  const [method, setMethod] = useState<"online" | "manual">(info.online ? "online" : "manual");
  const [pack, setPack] = useState<number | null>(startCustom ? null : info.packs[1] ?? info.packs[0] ?? null);
  const [custom, setCustom] = useState(startCustom ? String(info.packs[0] ?? 500) : "");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  const credits = pack ?? (custom.trim() ? Number(custom) : 0);
  const valid = Number.isInteger(credits) && credits >= info.min && credits <= info.max;
  const price = valid ? Math.round(credits * info.rupeesPerCredit * 100) / 100 : 0;
  const hasUpi = !!info.payee.upiId;
  const hasManual = hasUpi || !!info.payee.bank;
  const waiting = info.requests.filter((r) => r.status === "pending_review");

  const post = (body: object) => fetch("/api/credits/topup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((x) => x.json()).catch(() => null);

  const payOnline = async () => {
    setError("");
    setBusy(true);
    const fail = (msg: string) => { setBusy(false); setError(msg); };
    try {
      const o = (await post({ action: "order", credits })) as { ok: boolean; error?: string; keyId?: string; orderId?: string; amount?: number; currency?: string } | null;
      if (!o?.ok || !o.orderId) return fail(o?.error ?? "Could not start the payment.");
      if (!(await loadRazorpay())) return fail("Couldn't load the payment window. Check your internet connection.");
      const Rzp = (window as RzpWindow).Razorpay!;
      const rz = new Rzp({
        key: o.keyId, order_id: o.orderId, amount: o.amount, currency: o.currency, name: "Cluvex", description: `${credits} Build Credits`,
        theme: { color: getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || undefined },
        modal: { ondismiss: () => setBusy(false) },
        handler: async (p: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) => {
          const v = (await post({ action: "verify", orderId: p.razorpay_order_id, paymentId: p.razorpay_payment_id, signature: p.razorpay_signature })) as { ok: boolean; error?: string; credits?: number; balance?: number } | null;
          setBusy(false);
          window.dispatchEvent(new Event(CREDITS_CHANGED_EVENT));
          if (v?.ok) { toast(`${v.credits} credits added. You now have ${v.balance?.toLocaleString("en-IN")}.`, "success"); onClose(); }
          else setError(v?.error ?? "Payment received, but we couldn't confirm it yet. Your credits will appear shortly.");
        },
      });
      rz.on("payment.failed", (r) => fail(r.error?.description ?? "The payment failed. You have not been charged for credits."));
      rz.open(); // stays busy until the payment window reports back
    } catch {
      fail("Something went wrong. Try again.");
    }
  };

  const submitManual = async () => {
    setError("");
    setBusy(true);
    const r = (await post({ action: "request", credits, reference })) as { ok: boolean; error?: string } | null;
    setBusy(false);
    if (!r?.ok) return setError(r?.error ?? "Could not send your payment details.");
    window.dispatchEvent(new Event(CREDITS_CHANGED_EVENT));
    setSent(true);
  };

  if (sent) {
    return (
      <Modal title="Payment submitted" onClose={onClose} width={460} footer={<button className="btn-primary" onClick={onClose}>Done</button>}>
        <p style={{ fontSize: "0.88rem", margin: 0 }}>Thanks! We&apos;ll check your payment of <b>{inr(price)}</b> (reference {reference.toUpperCase()}) and add <b>{credits.toLocaleString("en-IN")} credits</b> as soon as it&apos;s confirmed. You can keep working meanwhile.</p>
      </Modal>
    );
  }

  return (
    <Modal title="Buy Build Credits" subtitle={step === "choose" ? `1 credit = ${inr(info.rupeesPerCredit)}. Credits never expire.` : `${credits.toLocaleString("en-IN")} credits · ${inr(price)}`} onClose={onClose} width={500}
      footer={step === "choose" ? (
        <>
          <button className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!valid} onClick={() => { setError(""); setStep("pay"); }}>{valid ? `Continue · ${inr(price)}` : "Continue"}</button>
        </>
      ) : (
        <>
          <button className="btn-secondary" onClick={() => { setError(""); setStep("choose"); }} disabled={busy}>Back</button>
          {method === "online"
            ? <button className="btn-primary" onClick={() => void payOnline()} disabled={busy || !info.online}>{busy ? "Waiting for payment…" : `Pay ${inr(price)}`}</button>
            : <button className="btn-primary" onClick={() => void submitManual()} disabled={busy || !hasManual || reference.trim().length < 6}>{busy ? "Sending…" : "I have paid"}</button>}
        </>
      )}>
      {step === "choose" ? (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "0.6rem" }}>
            {info.packs.map((n) => (
              <button key={n} type="button" aria-pressed={pack === n} onClick={() => { setPack(n); setError(""); }}
                style={{ textAlign: "left", padding: "0.75rem", borderRadius: "var(--radius-md)", cursor: "pointer", color: "var(--text-primary)",
                  border: "1px solid " + (pack === n ? "var(--border-accent)" : "var(--border)"), background: pack === n ? "var(--accent-glow)" : "transparent" }}>
                <b style={{ fontSize: "1.05rem" }}>{n.toLocaleString("en-IN")}</b> <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>credits</span>
                <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>{inr(n * info.rupeesPerCredit)}</div>
              </button>
            ))}
          </div>
          <label htmlFor="bc-custom" style={lab}>Or enter an amount of credits</label>
          <input id="bc-custom" className="input" inputMode="numeric" placeholder={`${info.min} – ${info.max.toLocaleString("en-IN")}`} value={custom}
            onChange={(e) => { setCustom(e.target.value.replace(/[^\d]/g, "")); setPack(null); setError(""); }} />
          {waiting.length ? <div style={{ ...box, marginTop: "1rem" }}>Waiting for approval: {waiting.map((w) => `${w.credits.toLocaleString("en-IN")} credits (ref ${w.reference})`).join(", ")}</div> : null}
        </>
      ) : (
        <>
          {info.online && hasManual ? (
            <div role="tablist" aria-label="Payment method" style={{ display: "flex", gap: 4, padding: 4, border: "1px solid var(--border)", borderRadius: "var(--radius-md)", marginBottom: "1rem" }}>
              {([["online", "Card / UPI / Netbanking"], ["manual", "UPI / Bank transfer"]] as const).map(([k, t]) => (
                <button key={k} type="button" role="tab" aria-selected={method === k} onClick={() => { setMethod(k); setError(""); }}
                  style={{ flex: 1, padding: "0.5rem", borderRadius: "var(--radius-sm)", fontSize: "0.78rem", fontWeight: 600, cursor: "pointer", color: method === k ? "var(--accent-light)" : "var(--text-secondary)",
                    border: "1px solid " + (method === k ? "var(--border-accent)" : "transparent"), background: method === k ? "var(--accent-glow)" : "transparent" }}>{t}</button>
              ))}
            </div>
          ) : null}

          {method === "online" && info.online ? (
            <p style={{ ...box, margin: 0 }}>You&apos;ll pay <b>{inr(price)}</b> securely with Razorpay (cards, UPI, netbanking, wallets). Your credits are added the moment the payment is confirmed.</p>
          ) : !hasManual ? (
            <p style={{ ...box, margin: 0 }}>Payment isn&apos;t set up yet. Please ask your admin to top up your credits.</p>
          ) : (
            <>
              <p style={{ margin: "0 0 0.75rem", fontSize: "0.82rem", color: "var(--text-secondary)" }}>Pay <b style={{ color: "var(--text-primary)" }}>{inr(price)}</b> using any UPI app or bank transfer, then enter the reference number.</p>
              <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", alignItems: "flex-start" }}>
                {hasUpi ? <Qr text={upiLink(info.payee, price)} /> : null}
                <div style={{ flex: 1, minWidth: 190, display: "grid", gap: "0.5rem", fontSize: "0.82rem" }}>
                  {hasUpi ? (
                    <div>
                      <div style={{ color: "var(--text-muted)", fontSize: "0.7rem" }}>UPI ID{info.payee.name ? ` · ${info.payee.name}` : ""}</div>
                      <b style={{ wordBreak: "break-all" }}>{info.payee.upiId}</b>{" "}
                      <button type="button" className="btn-ghost" style={{ fontSize: "0.7rem" }} onClick={() => { void navigator.clipboard?.writeText(info.payee.upiId); toast("UPI ID copied.", "success"); }}>Copy</button>
                      <div><a href={upiLink(info.payee, price)} style={{ color: "var(--accent-light)", fontSize: "0.78rem" }}>Open in my UPI app</a></div>
                    </div>
                  ) : null}
                  {info.payee.bank ? <div><div style={{ color: "var(--text-muted)", fontSize: "0.7rem" }}>Bank transfer</div><div style={{ whiteSpace: "pre-wrap" }}>{info.payee.bank}</div></div> : null}
                </div>
              </div>
              <label htmlFor="bc-ref" style={lab}>UPI / bank reference number (UTR) *</label>
              <input id="bc-ref" className="input" placeholder="e.g. 412345678901" value={reference} maxLength={40} autoComplete="off"
                onChange={(e) => { setReference(e.target.value.replace(/[^A-Za-z0-9-]/g, "")); setError(""); }} />
            </>
          )}
        </>
      )}
      {error ? <div role="alert" style={{ color: "var(--red-400)", fontSize: "0.8rem", marginTop: "0.75rem" }}>{error}</div> : null}
    </Modal>
  );
}

/** The two buttons on the dashboard card; renders nothing for the agency account, which is not metered. */
/** One "Top Up" button (the same dialog as BuyCreditsButtons), for a screen that wants a single action beside something it explains. */
export function TopUpButton({ info, label = "+ Top Up", primary = true }: { info: CreditsInfo | null | undefined; label?: string; primary?: boolean }) {
  const [open, setOpen] = useState(false);
  if (!info || !info.canBuy) return null;
  return (
    <>
      <button type="button" className={primary ? "btn-primary" : "btn-secondary"} style={{ fontSize: "0.74rem" }} onClick={() => setOpen(true)}>{label}</button>
      {open ? <BuyCreditsModal info={info} startCustom onClose={() => setOpen(false)} /> : null}
    </>
  );
}

export function BuyCreditsButtons({ info }: { info: CreditsInfo | null | undefined }) {
  const [open, setOpen] = useState<null | "pack" | "custom">(null);
  if (!info || !info.canBuy) return null;
  return (
    <>
      <div style={{ display: "flex", gap: "0.625rem" }}>
        <button className="btn-secondary" style={{ fontSize: "0.8rem" }} id="buy-credits-btn" onClick={() => setOpen("pack")}>Buy Credits</button>
        <button className="btn-primary" style={{ fontSize: "0.8rem" }} id="buy-credits-primary-btn" onClick={() => setOpen("custom")}>+ Top Up</button>
      </div>
      {open ? <BuyCreditsModal info={info} startCustom={open === "custom"} onClose={() => setOpen(null)} /> : null}
    </>
  );
}
