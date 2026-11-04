"use client";

// Store Studio → Checkout. Sectioned panel: how customers get their order,
// extra checkout questions, taxes & charges, payment (QR + note), invoices and
// the store map. Fully controlled — the studio owns the state and saves it
// with the rest of the settings.

import { useRef, useState } from "react";
import { IMAGE_ACCEPT, uploadMedia } from "@/components/builder/media";
import { toast } from "@/components/pipeline/ui";
import type { CheckoutSettings } from "@/lib/client-portals/types";

export const DEFAULT_CHECKOUT: CheckoutSettings = {
  fulfillment: "delivery",
  questions: [],
  gstEnabled: false,
  gstPercent: 18,
  extraCharges: [],
  paymentQrUrl: "",
  paymentNote: "Scan to pay, then send a screenshot on WhatsApp to confirm",
  autoInvoice: true,
  invoiceMethods: { upi: false, phonepe: false, bank: false, cod: false },
  invoiceNote: "Thanks for your order! Please pay within 24 hours.",
  showMap: false,
};

const C = {
  text: "#F1F5F9",
  sub: "#94A3B8",
  muted: "#64748B",
  card: "rgba(255,255,255,0.03)",
  border: "rgba(255,255,255,0.1)",
  accent: "#6366F1",
  accentSoft: "rgba(99,102,241,0.16)",
  accentBorder: "rgba(129,140,248,0.6)",
};

const fieldStyle: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  padding: "0.65rem 0.8rem",
  fontSize: "0.82rem",
  background: "rgba(0,0,0,0.25)",
  border: `1px solid ${C.border}`,
  borderRadius: 10,
  color: "#FFFFFF",
  fontFamily: "inherit",
};

const eyebrow: React.CSSProperties = {
  fontSize: "0.62rem",
  fontWeight: 800,
  letterSpacing: "0.08em",
  color: C.sub,
  textTransform: "uppercase",
  display: "block",
  marginBottom: 6,
};

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      style={{
        width: 42,
        height: 24,
        borderRadius: 999,
        background: checked ? C.accent : "rgba(255,255,255,0.16)",
        border: "none",
        cursor: "pointer",
        position: "relative",
        padding: 0,
        flexShrink: 0,
        transition: "background .15s ease",
      }}
    >
      <span
        style={{
          position: "absolute",
          top: 3,
          left: checked ? 21 : 3,
          width: 18,
          height: 18,
          borderRadius: "50%",
          background: "#fff",
          transition: "left .15s ease",
        }}
      />
    </button>
  );
}

function SectionHead({ icon, title, action }: { icon: React.ReactNode; title: string; action?: React.ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <span style={{ width: 28, height: 28, borderRadius: 8, background: C.accentSoft, color: "#A5B4FC", display: "grid", placeItems: "center", flexShrink: 0 }}>
        {icon}
      </span>
      <div style={{ fontSize: "0.88rem", fontWeight: 800, color: C.text, flex: 1 }}>{title}</div>
      {action}
    </div>
  );
}

function ToggleRow({ title, desc, checked, onChange }: { title: string; desc: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "0.8rem 0.9rem", background: C.card, border: `1px solid ${C.border}`, borderRadius: 12 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: "0.82rem", fontWeight: 700, color: C.text }}>{title}</div>
        <div style={{ fontSize: "0.68rem", color: C.muted, marginTop: 2, lineHeight: 1.4 }}>{desc}</div>
      </div>
      <Toggle checked={checked} onChange={onChange} label={title} />
    </div>
  );
}

const svg = (d: React.ReactNode) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {d}
  </svg>
);

const FULFILLMENT: { key: CheckoutSettings["fulfillment"]; title: string; desc: string }[] = [
  { key: "delivery", title: "Delivery", desc: "You deliver the order to the customer's address" },
  { key: "pickup", title: "Store Pick Up", desc: "Customer visits / collects at your store (great for doctors, garages, salons)" },
  { key: "digital", title: "Digital", desc: "For digital products — sent online, no shipping needed" },
];

export interface CheckoutPanelProps {
  value: CheckoutSettings;
  onChange: (next: CheckoutSettings) => void;
  deliveryFee: string;
  onDeliveryFee: (v: string) => void;
  minOrder: string;
  onMinOrder: (v: string) => void;
  /** "Pay on delivery / at store" — the existing payments.cod flag. */
  payOnDelivery: boolean;
  onPayOnDelivery: (v: boolean) => void;
}

export function CheckoutPanel({
  value,
  onChange,
  deliveryFee,
  onDeliveryFee,
  minOrder,
  onMinOrder,
  payOnDelivery,
  onPayOnDelivery,
}: CheckoutPanelProps) {
  const set = (patch: Partial<CheckoutSettings>) => onChange({ ...value, ...patch });
  const qrInput = useRef<HTMLInputElement>(null);
  const [qrBusy, setQrBusy] = useState(false);

  async function onQr(file: File | undefined) {
    if (!file) return;
    setQrBusy(true);
    try {
      const res = await uploadMedia("image", file);
      if (res.ok) {
        set({ paymentQrUrl: res.url });
        toast("Payment QR uploaded — hit Publish to save it.", "success");
      } else toast(res.error, "error");
    } finally {
      setQrBusy(false);
    }
  }

  const digital = value.fulfillment === "digital";
  const pickup = value.fulfillment === "pickup";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.6rem" }}>
      {/* ── Checkout & delivery ─────────────────────────────────────────── */}
      <section style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
        <SectionHead icon={svg(<><path d="M3 7h11v9H3z" /><path d="M14 10h4l3 3v3h-7" /><circle cx="7" cy="18" r="1.5" /><circle cx="17" cy="18" r="1.5" /></>)} title="Checkout & delivery" />
        <span style={eyebrow}>How can customers get their order?</span>
        {FULFILLMENT.map((f) => {
          const on = value.fulfillment === f.key;
          return (
            <button
              key={f.key}
              type="button"
              onClick={() => set({ fulfillment: f.key })}
              aria-pressed={on}
              style={{
                textAlign: "left",
                padding: "0.8rem 0.95rem",
                borderRadius: 12,
                cursor: "pointer",
                background: on ? C.accentSoft : C.card,
                border: `1px solid ${on ? C.accentBorder : C.border}`,
                display: "flex",
                gap: 10,
                alignItems: "flex-start",
                color: "inherit",
                fontFamily: "inherit",
              }}
            >
              <span style={{ flex: 1 }}>
                <span style={{ display: "block", fontSize: "0.86rem", fontWeight: 800, color: C.text }}>{f.title}</span>
                <span style={{ display: "block", fontSize: "0.68rem", color: C.muted, marginTop: 3, lineHeight: 1.45 }}>{f.desc}</span>
              </span>
              {on ? <span style={{ color: "#A5B4FC", fontWeight: 800 }}>✓</span> : null}
            </button>
          );
        })}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem", opacity: digital ? 0.5 : 1 }}>
          <div>
            <label style={eyebrow} htmlFor="co-fee">Delivery fee</label>
            <input
              id="co-fee"
              value={deliveryFee ? `₹${deliveryFee}` : ""}
              onChange={(e) => onDeliveryFee(e.target.value.replace(/\D/g, ""))}
              disabled={digital || pickup}
              inputMode="numeric"
              style={fieldStyle}
              placeholder="₹0"
            />
          </div>
          <div>
            <label style={eyebrow} htmlFor="co-min">Minimum order</label>
            <input
              id="co-min"
              value={minOrder ? `₹${minOrder}` : ""}
              onChange={(e) => onMinOrder(e.target.value.replace(/\D/g, ""))}
              inputMode="numeric"
              style={fieldStyle}
              placeholder="₹0"
            />
          </div>
        </div>
      </section>

      {/* ── Checkout questions ──────────────────────────────────────────── */}
      <section style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
        <SectionHead
          icon={svg(<><path d="M8 6h13M8 12h13M8 18h13" /><path d="M3 6h.01M3 12h.01M3 18h.01" /></>)}
          title="Checkout questions"
          action={
            <button
              type="button"
              onClick={() => set({ questions: [...value.questions, { id: uid("q"), label: "", required: false }] })}
              style={{ background: C.accent, color: "#fff", border: "none", borderRadius: 999, padding: "0.45rem 0.9rem", fontSize: "0.74rem", fontWeight: 800, cursor: "pointer" }}
            >
              + Add question
            </button>
          }
        />
        <div style={{ fontSize: "0.68rem", color: C.muted, lineHeight: 1.5 }}>
          Ask customers anything extra at checkout, like GST number, gift message, or preferred colour. Name, phone and delivery details are always collected automatically.
        </div>
        {value.questions.length === 0 ? (
          <div style={{ border: `1px dashed ${C.border}`, borderRadius: 12, padding: "1.1rem", textAlign: "center" }}>
            <div style={{ fontSize: "0.78rem", fontWeight: 700, color: C.sub }}>No extra questions yet</div>
            <div style={{ fontSize: "0.68rem", color: C.muted, marginTop: 4 }}>Tap &quot;Add question&quot; to collect more info at checkout.</div>
          </div>
        ) : (
          value.questions.map((q, i) => (
            <div key={q.id} style={{ display: "flex", gap: 8, alignItems: "center", padding: "0.6rem", background: C.card, border: `1px solid ${C.border}`, borderRadius: 12 }}>
              <input
                value={q.label}
                onChange={(e) => set({ questions: value.questions.map((x) => (x.id === q.id ? { ...x, label: e.target.value } : x)) })}
                placeholder={`Question ${i + 1} (e.g. GST number)`}
                maxLength={120}
                style={{ ...fieldStyle, flex: 1, minWidth: 0 }}
              />
              <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: "0.68rem", color: C.sub, whiteSpace: "nowrap" }}>
                <input
                  type="checkbox"
                  checked={q.required}
                  onChange={(e) => set({ questions: value.questions.map((x) => (x.id === q.id ? { ...x, required: e.target.checked } : x)) })}
                />
                Required
              </label>
              <button
                type="button"
                aria-label="Remove question"
                onClick={() => set({ questions: value.questions.filter((x) => x.id !== q.id) })}
                style={{ background: "none", border: "none", color: C.sub, cursor: "pointer", fontSize: "1rem" }}
              >
                ✕
              </button>
            </div>
          ))
        )}
      </section>

      {/* ── Taxes & extra charges ───────────────────────────────────────── */}
      <section style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
        <SectionHead icon={svg(<><path d="M19 5L5 19" /><circle cx="7" cy="7" r="2" /><circle cx="17" cy="17" r="2" /></>)} title="Taxes & extra charges" />
        <ToggleRow
          title="Add GST / tax"
          desc="Applies a percentage tax to the order at checkout"
          checked={value.gstEnabled}
          onChange={(v) => set({ gstEnabled: v })}
        />
        {value.gstEnabled ? (
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <label style={{ ...eyebrow, margin: 0 }} htmlFor="co-gst">Tax rate</label>
            <input
              id="co-gst"
              value={String(value.gstPercent)}
              onChange={(e) => set({ gstPercent: Math.min(100, Number(e.target.value.replace(/[^\d.]/g, "")) || 0) })}
              inputMode="decimal"
              style={{ ...fieldStyle, width: 90 }}
            />
            <span style={{ color: C.sub, fontSize: "0.8rem" }}>%</span>
          </div>
        ) : null}

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 4 }}>
          <span style={{ ...eyebrow, margin: 0 }}>Extra charges</span>
          <button
            type="button"
            onClick={() => set({ extraCharges: [...value.extraCharges, { id: uid("c"), label: "", type: "flat", value: 0 }] })}
            style={{ background: C.accentSoft, color: "#C7D2FE", border: `1px solid ${C.accentBorder}`, borderRadius: 999, padding: "0.3rem 0.75rem", fontSize: "0.7rem", fontWeight: 800, cursor: "pointer" }}
          >
            + Add charge
          </button>
        </div>
        <div style={{ fontSize: "0.68rem", color: C.muted, lineHeight: 1.5 }}>
          Add packaging, service or handling charges. Choose a flat amount or a percentage of the order.
        </div>
        {value.extraCharges.length === 0 ? (
          <div style={{ fontSize: "0.7rem", color: C.muted }}>No extra charges added.</div>
        ) : (
          value.extraCharges.map((c) => (
            <div key={c.id} style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
              <input
                value={c.label}
                onChange={(e) => set({ extraCharges: value.extraCharges.map((x) => (x.id === c.id ? { ...x, label: e.target.value } : x)) })}
                placeholder="Packaging"
                maxLength={60}
                style={{ ...fieldStyle, flex: "1 1 120px", minWidth: 0 }}
              />
              <input
                value={String(c.value)}
                onChange={(e) => set({ extraCharges: value.extraCharges.map((x) => (x.id === c.id ? { ...x, value: Number(e.target.value.replace(/[^\d.]/g, "")) || 0 } : x)) })}
                inputMode="decimal"
                aria-label="Charge amount"
                style={{ ...fieldStyle, width: 80 }}
              />
              <select
                value={c.type}
                aria-label="Charge type"
                onChange={(e) => set({ extraCharges: value.extraCharges.map((x) => (x.id === c.id ? { ...x, type: e.target.value as "flat" | "percent" } : x)) })}
                style={{ ...fieldStyle, width: 86 }}
              >
                <option value="flat">₹ flat</option>
                <option value="percent">% of order</option>
              </select>
              <button
                type="button"
                aria-label="Remove charge"
                onClick={() => set({ extraCharges: value.extraCharges.filter((x) => x.id !== c.id) })}
                style={{ background: "none", border: "none", color: C.sub, cursor: "pointer", fontSize: "1rem" }}
              >
                ✕
              </button>
            </div>
          ))
        )}
      </section>

      {/* ── Payment ─────────────────────────────────────────────────────── */}
      <section style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
        <SectionHead icon={svg(<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18" /></>)} title="Payment" />
        <span style={eyebrow}>Payment QR code</span>
        <div style={{ fontSize: "0.68rem", color: C.muted, lineHeight: 1.5, marginTop: -4 }}>
          Upload your UPI / PhonePe / GPay QR. Customers scan it to pay when they order.
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <input ref={qrInput} type="file" accept={IMAGE_ACCEPT} hidden onChange={(e) => void onQr(e.target.files?.[0])} />
          <button
            type="button"
            onClick={() => qrInput.current?.click()}
            disabled={qrBusy}
            style={{ background: C.accentSoft, color: "#C7D2FE", border: `1px solid ${C.accentBorder}`, borderRadius: 12, padding: "0.6rem 1rem", fontSize: "0.8rem", fontWeight: 800, cursor: "pointer" }}
          >
            {qrBusy ? "Uploading…" : value.paymentQrUrl ? "Replace QR" : "▦ Upload QR"}
          </button>
          {value.paymentQrUrl ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={value.paymentQrUrl} alt="Payment QR" width={56} height={56} style={{ borderRadius: 8, background: "#fff", objectFit: "contain" }} />
              <button type="button" onClick={() => set({ paymentQrUrl: "" })} style={{ background: "none", border: "none", color: C.sub, cursor: "pointer", fontSize: "0.72rem" }}>
                Remove
              </button>
            </>
          ) : null}
        </div>
        <label style={eyebrow} htmlFor="co-note">Payment note</label>
        <textarea
          id="co-note"
          value={value.paymentNote}
          onChange={(e) => set({ paymentNote: e.target.value })}
          rows={2}
          maxLength={300}
          style={{ ...fieldStyle, resize: "vertical", marginTop: -2 }}
        />
        <ToggleRow
          title={'Allow "Pay on delivery / at store"'}
          desc="Let customers order without paying upfront"
          checked={payOnDelivery}
          onChange={onPayOnDelivery}
        />
      </section>

      {/* ── Invoices & payment options ──────────────────────────────────── */}
      <section style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
        <SectionHead icon={svg(<><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h6" /></>)} title="Invoices & payment options" />
        <div style={{ fontSize: "0.68rem", color: C.muted, lineHeight: 1.5 }}>
          Automatically create a branded invoice for every order. Customers get a link to view it and pay, then you approve the payment.
        </div>
        <ToggleRow
          title="Auto-create invoices for orders"
          desc="Every checkout generates an unpaid invoice with the order total"
          checked={value.autoInvoice}
          onChange={(v) => set({ autoInvoice: v })}
        />
        <span style={{ ...eyebrow, marginTop: 6 }}>Payment options shown on the invoice</span>
        <div style={{ fontSize: "0.68rem", color: C.muted, lineHeight: 1.5, marginTop: -4 }}>
          Turn on the ways customers can pay you. Their details appear on the invoice.
        </div>
        <ToggleRow title="UPI" desc="Show your UPI ID for instant payment" checked={value.invoiceMethods.upi} onChange={(v) => set({ invoiceMethods: { ...value.invoiceMethods, upi: v } })} />
        <ToggleRow title="PhonePe" desc="Show your PhonePe number for payment" checked={value.invoiceMethods.phonepe} onChange={(v) => set({ invoiceMethods: { ...value.invoiceMethods, phonepe: v } })} />
        <ToggleRow title="Bank transfer" desc="Show your bank account details" checked={value.invoiceMethods.bank} onChange={(v) => set({ invoiceMethods: { ...value.invoiceMethods, bank: v } })} />
        <ToggleRow title="Cash on delivery / pay at store" desc="Let customers pay in cash when they receive the order" checked={value.invoiceMethods.cod} onChange={(v) => set({ invoiceMethods: { ...value.invoiceMethods, cod: v } })} />
        <label style={eyebrow} htmlFor="co-inv-note">Invoice note (optional)</label>
        <textarea
          id="co-inv-note"
          value={value.invoiceNote}
          onChange={(e) => set({ invoiceNote: e.target.value })}
          rows={2}
          maxLength={300}
          style={{ ...fieldStyle, resize: "vertical", marginTop: -2 }}
        />
      </section>

      {/* ── Location & directions ───────────────────────────────────────── */}
      <section style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
        <SectionHead icon={svg(<><path d="M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11z" /><circle cx="12" cy="10" r="2.5" /></>)} title="Location & directions" />
        <ToggleRow
          title="Show a map on your store"
          desc="Adds a map and a Get directions button after your reviews"
          checked={value.showMap}
          onChange={(v) => set({ showMap: v })}
        />
      </section>
    </div>
  );
}
