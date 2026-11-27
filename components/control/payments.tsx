"use client";

// Control → Payments (admin only): the PLATFORM's payment accounts, the membership price, and every subscription payment.
// These accounts take the reseller membership, client-portal subscriptions and Build Credits. A reseller's own gateways (Settings) take
// landing-page payments only and can never reach this screen. Secrets are write-only: only a masked hint comes back.

import { useState } from "react";
import { DataTable, Metric, PageHead, StatusBadge, act, api, askReason, fmtTime, td, tdStrong, useApi } from "@/components/control/ui";
import { toast } from "@/components/pipeline/ui";
import type { PlatformPaymentsView } from "@/lib/payments/platform";
import type { SubscriptionOrder } from "@/lib/payments/subscriptions";

const lbl: React.CSSProperties = { display: "grid", gap: 5, fontSize: "0.78rem", fontWeight: 600, color: "var(--text-secondary)" };
const hint: React.CSSProperties = { fontSize: "0.72rem", color: "var(--text-muted)", lineHeight: 1.5, margin: 0, fontWeight: 400 };
const inr = (minor: number) => `₹${(minor / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

type GatewayKey = "razorpay" | "stripe" | "paypal";

export function PaymentsScreen() {
  const settings = useApi<{ view: PlatformPaymentsView }>("/api/control/payments");
  const subs = useApi<{ orders: SubscriptionOrder[]; totals: { paidCount: number; paidMinor: number; waiting: number; notApplied: number } }>("/api/control/subscriptions");
  const view = settings.data?.view;

  return (
    <>
      <PageHead title="Payments" subtitle="The platform's own payment accounts. They take the reseller membership, client-portal subscriptions and Build Credits. A reseller's own gateways take landing-page payments only." />
      {settings.error ? <div className="card" role="alert">{settings.error}</div> : null}
      {view ? <Gateways view={view} reload={settings.reload} /> : null}
      {view ? <Membership view={view} reload={settings.reload} /> : null}
      <Subscriptions data={subs.data} reload={subs.reload} error={subs.error} />
    </>
  );
}

// ─── Gateways ────────────────────────────────────────────────────────────────

function Gateways({ view, reload }: { view: PlatformPaymentsView; reload: () => void }) {
  const [f, setF] = useState({ rzId: "", rzSecret: "", rzHook: "", stPk: "", stSecret: "", stHook: "", ppId: "", ppSecret: "", ppMode: view.gateways.paypal.mode as "sandbox" | "live" });
  const [busy, setBusy] = useState("");
  const [test, setTest] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  const save = async (body: object, key: string) => {
    setBusy(key);
    const r = await api("/api/control/payments", body);
    setBusy("");
    if (!r.ok) return toast(String(r.error ?? "Couldn't save."), "error");
    toast("Saved.", "success");
    setF((x) => ({ ...x, rzSecret: "", rzHook: "", stSecret: "", stHook: "", ppSecret: "" }));
    reload();
  };
  const runTest = async (g: GatewayKey) => {
    setBusy(`test-${g}`);
    const r = await api("/api/control/payments/test", { gateway: g });
    setBusy("");
    const res = r.result as { ok: boolean; message: string; mode?: string } | undefined;
    setTest((t) => ({ ...t, [g]: res ? `${res.ok ? "✓" : "⚠"} ${res.message}${res.mode ? ` (${res.mode} mode)` : ""}` : String(r.error ?? "Couldn't test.") }));
  };
  const disconnect = async (g: GatewayKey) => {
    const reason = await askReason(`Disconnect the platform ${g} account? Subscriptions can no longer be paid with it.`, false);
    if (reason !== null) void save({ disconnect: g }, `dc-${g}`);
  };
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const srcBadge = (s: string) => s === "company" ? <span className="badge badge-success">using the Company keys from Settings → Integrations</span> : s === "env" ? <span className="badge badge-neutral">from the server environment</span> : s === "saved" ? <span className="badge badge-success">saved here</span> : <span className="badge badge-warning">not connected</span>;

  const card = (key: GatewayKey, title: string, blurb: string, body: React.ReactNode) => {
    const g = view.gateways[key];
    return (
      <div className="card" style={{ marginBottom: "1rem" }} key={key}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap", alignItems: "baseline" }}>
          <div><h2 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0 }}>{title} {srcBadge(view.source[key])}</h2><p style={hint}>{blurb}</p></div>
          <div style={{ display: "flex", gap: "0.4rem", alignItems: "center" }}>
            {g.connected ? <span className={`badge ${g.enabled ? "badge-success" : "badge-neutral"}`}>{g.enabled ? `on${g.mode ? ` · ${g.mode}` : ""}` : "off"}</span> : null}
            <button className="btn-secondary" style={{ fontSize: "0.74rem" }} disabled={!g.connected || busy === `test-${key}`} onClick={() => void runTest(key)}>{busy === `test-${key}` ? "Testing…" : "Test"}</button>
            {view.source[key] === "saved" ? <button className="btn-secondary" style={{ fontSize: "0.74rem", color: "var(--red-400)" }} onClick={() => void disconnect(key)}>Disconnect</button> : null}
          </div>
        </div>
        {view.source[key] === "env" ? <p style={{ ...hint, marginTop: 8 }}>These keys come from the server environment (PLATFORM_*), so they are changed there, not here.</p> : <div style={{ marginTop: 10 }}>{body}</div>}
        {test[key] ? <div role="status" style={{ fontSize: "0.78rem", marginTop: 8, color: test[key].startsWith("✓") ? "var(--green-400)" : "var(--red-400)" }}>{test[key]}</div> : null}
      </div>
    );
  };

  return (
    <>
      {card("razorpay", "Razorpay", "UPI, cards and netbanking in INR. The main platform account.", (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.7rem" }}>
          <label style={lbl}>Key ID<input className="input" value={f.rzId || view.gateways.razorpay.keyId} onChange={set("rzId")} placeholder="rzp_live_…" /></label>
          <label style={lbl}>Key secret<input className="input" type="password" value={f.rzSecret} onChange={set("rzSecret")} placeholder={view.gateways.razorpay.hasSecret ? view.gateways.razorpay.secretHint : "Key secret"} autoComplete="off" /></label>
          <label style={lbl}>Webhook secret<input className="input" type="password" value={f.rzHook} onChange={set("rzHook")} placeholder={view.webhook.razorpay ? view.webhook.razorpayHint : "Webhook secret"} autoComplete="off" /></label>
          <div style={{ gridColumn: "1 / -1", display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
            <button className="btn-primary" disabled={busy === "rz"} onClick={() => void save({ razorpay: { keyId: f.rzId || view.gateways.razorpay.keyId, keySecret: f.rzSecret, webhookSecret: f.rzHook } }, "rz")}>Save Razorpay</button>
            <span style={hint}>Webhook URL for the <b>order.paid</b> event: <code>{origin}{view.webhookPaths.razorpay}</code></span>
          </div>
        </div>
      ))}
      {card("stripe", "Stripe", "International cards.", (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.7rem" }}>
          <label style={lbl}>Publishable key<input className="input" value={f.stPk || view.gateways.stripe.publishableKey} onChange={set("stPk")} placeholder="pk_live_…" /></label>
          <label style={lbl}>Secret key<input className="input" type="password" value={f.stSecret} onChange={set("stSecret")} placeholder={view.gateways.stripe.hasSecret ? view.gateways.stripe.secretHint : "sk_live_…"} autoComplete="off" /></label>
          <label style={lbl}>Webhook signing secret<input className="input" type="password" value={f.stHook} onChange={set("stHook")} placeholder={view.webhook.stripe ? view.webhook.stripeHint : "whsec_…"} autoComplete="off" /></label>
          <div style={{ gridColumn: "1 / -1", display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
            <button className="btn-primary" disabled={busy === "st"} onClick={() => void save({ stripe: { publishableKey: f.stPk || view.gateways.stripe.publishableKey, secretKey: f.stSecret, webhookSecret: f.stHook } }, "st")}>Save Stripe</button>
            <span style={hint}>Webhook URL for <b>checkout.session.completed</b>: <code>{origin}{view.webhookPaths.stripe}</code></span>
          </div>
        </div>
      ))}
      {card("paypal", "PayPal", "Optional. A PayPal payment is confirmed when the buyer returns to the page (no webhook).", (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.7rem" }}>
          <label style={lbl}>Client ID<input className="input" value={f.ppId || view.gateways.paypal.clientId} onChange={set("ppId")} /></label>
          <label style={lbl}>Client secret<input className="input" type="password" value={f.ppSecret} onChange={set("ppSecret")} placeholder={view.gateways.paypal.hasSecret ? view.gateways.paypal.secretHint : "Client secret"} autoComplete="off" /></label>
          <label style={lbl}>Mode<select className="input" value={f.ppMode} onChange={set("ppMode")}><option value="sandbox">Sandbox (test)</option><option value="live">Live</option></select></label>
          <div style={{ gridColumn: "1 / -1" }}><button className="btn-primary" disabled={busy === "pp"} onClick={() => void save({ paypal: { clientId: f.ppId || view.gateways.paypal.clientId, clientSecret: f.ppSecret, mode: f.ppMode } }, "pp")}>Save PayPal</button></div>
        </div>
      ))}
    </>
  );
}

// ─── Membership price ────────────────────────────────────────────────────────

function Membership({ view, reload }: { view: PlatformPaymentsView; reload: () => void }) {
  const [amount, setAmount] = useState(view.membership.amountInr == null ? "" : String(view.membership.amountInr));
  const [months, setMonths] = useState(String(view.membership.termMonths));
  const dirty = amount !== (view.membership.amountInr == null ? "" : String(view.membership.amountInr)) || months !== String(view.membership.termMonths);
  const save = async () => {
    const r = await api("/api/control/payments", { membership: { amountInr: amount.trim() === "" ? null : Number(amount), termMonths: Number(months) } });
    if (!r.ok) return toast(String(r.error ?? "Couldn't save."), "error");
    toast("Membership price saved.", "success");
    reload();
  };
  return (
    <div className="card" style={{ marginBottom: "1rem" }}>
      <h2 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0 }}>Reseller membership price</h2>
      <p style={hint}>What a reseller pays you to start or renew their membership. Until you set a price, membership checkout stays closed (resellers keep using the manual route). Client-portal subscriptions use the portal pricing and the credit price.</p>
      <div style={{ display: "flex", gap: "0.7rem", flexWrap: "wrap", alignItems: "end", marginTop: 10 }}>
        <label style={{ ...lbl, width: 200 }}>Price (₹)<input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} placeholder="not set" /></label>
        <label style={{ ...lbl, width: 160 }}>Term (months)<input className="input" inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value.replace(/\D/g, ""))} /></label>
        <button className="btn-primary" disabled={!dirty} onClick={() => void save()}>Save price</button>
      </div>
    </div>
  );
}

// ─── Subscription payments ───────────────────────────────────────────────────

function Subscriptions({ data, reload, error }: { data: { orders: SubscriptionOrder[]; totals: { paidCount: number; paidMinor: number; waiting: number; notApplied: number } } | null; reload: () => void; error: string }) {
  const orders = data?.orders ?? [];
  const run = async (body: object, ok: string) => { if (await act("/api/control/subscriptions", body, ok)) reload(); };
  const markPaid = async (o: SubscriptionOrder) => {
    const note = await askReason(`Mark ${inr(o.amountMinor)} as received for "${o.label}". This activates the subscription. Give the bank reference you checked.`, true);
    if (note) void run({ action: "mark-paid", id: o.id, note }, "Marked paid and activated.");
  };
  const cancel = async (o: SubscriptionOrder) => { const note = await askReason(`Cancel this ${inr(o.amountMinor)} order?`, true); if (note) void run({ action: "cancel", id: o.id, note }, "Cancelled."); };
  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "0.75rem", marginBottom: "1rem" }}>
        <Metric label="Paid" value={data ? data.totals.paidCount : "—"} hint={data ? inr(data.totals.paidMinor) : undefined} />
        <Metric label="Waiting for you" value={data ? data.totals.waiting : "—"} tone={data?.totals.waiting ? "var(--yellow-400)" : undefined} hint="UPI / bank payments to check" />
        <Metric label="Paid, not applied" value={data ? data.totals.notApplied : "—"} tone={data?.totals.notApplied ? "var(--red-400)" : undefined} hint="Re-apply once the cause is fixed" />
      </div>
      {error ? <div className="card" role="alert">{error}</div> : null}
      <DataTable head={["When", "For", "Amount", "Via", "Status", ""]} empty={orders.length ? undefined : "No subscription payments yet."}>
        {orders.map((o) => (
          <tr key={o.id}>
            <td style={td}>{fmtTime(o.createdAt)}</td>
            <td style={tdStrong}>{o.label}<div style={{ fontSize: "0.68rem", fontWeight: 400, color: "var(--text-muted)" }}>{o.purpose === "reseller_subscription" ? "Membership" : "Portal"} · {o.subjectId}{o.reference ? ` · ref ${o.reference}` : ""}{(o as { proofUrl?: string }).proofUrl ? <> · <a href={(o as { proofUrl?: string }).proofUrl} target="_blank" rel="noreferrer noopener">payment proof</a></> : null}{o.note ? ` · ${o.note}` : ""}</div></td>
            <td style={td}>{inr(o.amountMinor)}</td>
            <td style={td}>{o.gateway}</td>
            <td style={td}>
              <StatusBadge value={o.status === "pending_review" ? "pending" : o.status} />
              {o.status === "paid" ? <div style={{ fontSize: "0.66rem", marginTop: 3, color: o.appliedAt ? "var(--green-400)" : "var(--red-400)" }}>{o.appliedAt ? "activated" : o.applyError ?? "not applied"}</div> : null}
            </td>
            <td style={{ ...td, whiteSpace: "nowrap" }}>
              {o.status === "pending_review" ? <><button className="btn-primary" style={{ fontSize: "0.72rem", padding: "0.2rem 0.6rem", marginRight: 6 }} onClick={() => void markPaid(o)}>Mark paid</button><button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.2rem 0.6rem" }} onClick={() => void cancel(o)}>Cancel</button></> : null}
              {o.status === "created" ? <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.2rem 0.6rem" }} onClick={() => void markPaid(o)}>Mark paid</button> : null}
              {o.status === "paid" && !o.appliedAt ? <button className="btn-primary" style={{ fontSize: "0.72rem", padding: "0.2rem 0.6rem" }} onClick={() => void run({ action: "reapply", id: o.id }, "Applied.")}>Re-apply</button> : null}
            </td>
          </tr>
        ))}
      </DataTable>
    </>
  );
}
