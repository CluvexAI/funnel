"use client";

// Settings → Integrations (connect Razorpay / Stripe / PayPal, plus the manual COD method) and Settings → Payments (payment links + transactions).
// Secrets are write-only: the server only ever sends back a masked hint like ••••a1b2.

import { useCallback, useEffect, useState } from "react";
import { confirmDialog } from "@/components/pipeline/ui";
import {
  CURRENCIES, PAYMENT_KINDS, formatMoney, type Currency, type GatewayId, type GatewayView, type PayLink, type PaymentKind, type Transaction,
} from "@/lib/payments/shared";
import { alertDialog } from "@/components/ui/dialogs";

const fetchJson = async (url: string, init?: RequestInit) => {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const d = await res.json().catch(() => ({}));
  return { ok: res.ok && d.ok !== false, d } as { ok: boolean; d: Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
};

const lbl: React.CSSProperties = { display: "grid", gap: 5, fontSize: "0.78rem", fontWeight: 700, color: "var(--text-label)" };
const hint: React.CSSProperties = { fontSize: "0.72rem", color: "var(--text-muted)", lineHeight: 1.5, margin: 0, fontWeight: 400 };

// ─── Integrations: gateway connections ───────────────────────────────────────

/**
 * `base` is the API the keys are saved to: the account's (default) or one digital store's own. `showCod` hides the manual method where
 * it isn't supported; `intro` replaces the account-level explanation; `onChange` runs after every successful save.
 */
export function GatewayConnections({ base = "/api/settings/payments", showCod = true, intro, onChange }: { base?: string; showCod?: boolean; intro?: string; onChange?: () => void } = {}) {
  const [view, setView] = useState<GatewayView | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const r = await fetchJson(base);
    if (r.ok) setView(r.d.settings); else setError("Couldn't load payment settings.");
  }, [base]);
  useEffect(() => { void load(); }, [load]);

  const save = async (body: Record<string, unknown>) => {
    const r = await fetchJson(base, { method: "PUT", body: JSON.stringify(body) });
    if (r.ok) { setView(r.d.settings); onChange?.(); }
    return r;
  };

  if (error) return <p style={{ color: "var(--red-400)" }}>{error}</p>;
  if (!view) return <p style={{ color: "var(--text-muted)" }}>Loading…</p>;
  const online = (["razorpay", "stripe", "paypal"] as GatewayId[]).filter((g) => view[g].connected);

  return (
    <div className="animate-fade-up" style={{ display: "grid", gap: "1rem", maxWidth: 760 }}>
      <div>
        <h2 style={{ fontSize: "0.9375rem", fontWeight: 700, margin: 0 }}>Payment Gateways</h2>
        <p style={{ ...hint, marginTop: 4 }}>{intro ?? "Connect Razorpay, Stripe and/or PayPal once, or accept manual payments (COD). Your gateways collect payments made on your landing pages, straight into your own account. Your membership and client-portal subscriptions are paid to the platform, not through these accounts."}</p>
      </div>
      <GatewayCard
        id="razorpay" title="Razorpay" icon="₹" blurb="UPI, cards, netbanking and wallets — best for India (INR)."
        view={view.razorpay}
        fields={[{ key: "keyId", label: "Key ID", placeholder: "rzp_live_XXXXXXXXXXXX", value: view.razorpay.keyId, secret: false }, { key: "keySecret", label: "Key Secret", placeholder: "Paste your key secret", value: "", secret: true }]}
        help="Razorpay Dashboard → Account & Settings → API Keys → Generate key. Use rzp_test_ keys to try it without real money."
        save={save} testUrl={`${base}/test`}
      />
      <GatewayCard
        id="stripe" title="Stripe" icon="S" blurb="Cards and international payments in USD, EUR, GBP, INR and more."
        view={view.stripe}
        fields={[{ key: "secretKey", label: "Secret key", placeholder: "sk_live_… or sk_test_…", value: "", secret: true }, { key: "publishableKey", label: "Publishable key (optional)", placeholder: "pk_live_… or pk_test_…", value: view.stripe.publishableKey, secret: false }]}
        help="Stripe Dashboard → Developers → API keys. Use sk_test_ keys to try it without real money."
        save={save} testUrl={`${base}/test`}
      />
      <GatewayCard
        id="paypal" title="PayPal" icon="🅿️" blurb="PayPal balance, cards and bank accounts — buyers worldwide (USD, EUR, GBP… PayPal doesn't support INR for most accounts)."
        view={view.paypal}
        fields={[
          { key: "clientId", label: "Client ID", placeholder: "Paste your PayPal Client ID", value: view.paypal.clientId, secret: false },
          { key: "clientSecret", label: "Client Secret", placeholder: "Paste your Client Secret", value: "", secret: true },
          { key: "mode", label: "Mode", placeholder: "", value: view.paypal.mode, secret: false, options: [{ value: "sandbox", label: "Sandbox (testing, no real money)" }, { value: "live", label: "Live (real payments)" }] },
        ]}
        help="developer.paypal.com → Apps & Credentials → create an app (pick Sandbox or Live) and copy its Client ID and Secret. Make sure the mode here matches the app."
        save={save} testUrl={`${base}/test`}
      />
      {showCod ? <CodCard view={view.cod} save={save} /> : null}
      {online.length > 1 && (
        <div className="card" style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 200 }}><b style={{ fontSize: "0.85rem" }}>Default gateway</b><p style={hint}>Used when a payment doesn&apos;t force one. Customers can still choose when several are on.</p></div>
          {online.map((g) => (
            <label key={g} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: "0.8rem", cursor: "pointer" }}>
              <input type="radio" name="default-gw" checked={view.defaultGateway === g} onChange={() => void save({ defaultGateway: g })} /> {g === "razorpay" ? "Razorpay" : g === "stripe" ? "Stripe" : "PayPal"}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

type Field = { key: string; label: string; placeholder: string; value: string; secret: boolean; options?: { value: string; label: string }[] };

function GatewayCard({ id, title, icon, blurb, view, fields, help, save, testUrl }: {
  testUrl: string;
  id: GatewayId; title: string; icon: string; blurb: string;
  view: GatewayView["razorpay"] | GatewayView["stripe"] | GatewayView["paypal"]; fields: Field[]; help: string;
  save: (body: Record<string, unknown>) => Promise<{ ok: boolean; d: Record<string, any> }>; // eslint-disable-line @typescript-eslint/no-explicit-any
}) {
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f.key, f.value])));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [open, setOpen] = useState(!view.connected);
  const secretField = fields.find((f) => f.secret)!;

  const saveAndTest = async () => {
    setBusy(true); setMsg(null);
    const body: Record<string, string> = {};
    for (const f of fields) if (vals[f.key] !== undefined && (f.secret ? vals[f.key].trim() : true)) body[f.key] = vals[f.key].trim();
    const r = await save({ [id]: body });
    if (!r.ok) { setMsg({ ok: false, text: r.d.error ?? "Couldn't save." }); setBusy(false); return; }
    setVals((v) => ({ ...v, [secretField.key]: "" }));
    const t = await fetchJson(testUrl, { method: "POST", body: JSON.stringify({ gateway: id }) });
    setMsg({ ok: Boolean(t.d.ok), text: t.d.ok ? `${t.d.message} ${t.d.mode ? `(${t.d.mode === "live" ? "live mode" : "test mode"})` : ""}` : String(t.d.message ?? "Test failed.") });
    if (t.d.ok) setOpen(false);
    setBusy(false);
  };

  const disconnect = async () => {
    // An in-app dialog (the console's own), not the browser's pop-up.
    if (!(await confirmDialog(`Disconnect ${title}? Payments through it will stop until you connect again.`, { title: `Disconnect ${title}?`, confirmLabel: "Disconnect", danger: true }))) return;
    await save({ disconnect: id });
    setVals(Object.fromEntries(fields.map((f) => [f.key, ""])));
    setMsg(null); setOpen(true);
  };

  return (
    <div className="card" style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <span style={{ width: 38, height: 38, borderRadius: 10, display: "grid", placeItems: "center", background: "var(--accent-glow)", color: "var(--accent-light)", fontWeight: 800, fontSize: "1.1rem" }}>{icon}</span>
        <div style={{ flex: 1, minWidth: 180 }}>
          <div style={{ fontWeight: 700 }}>{title}</div>
          <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>{blurb}</div>
        </div>
        <span className={`badge ${view.connected && view.enabled ? "badge-success" : "badge-warning"}`}>
          {view.connected ? `${view.enabled ? "Connected" : "Paused"}${view.mode ? ` · ${view.mode}` : ""}` : "Not connected"}
        </span>
        {view.connected && <button className="btn-secondary" style={{ fontSize: "0.75rem" }} onClick={() => setOpen((o) => !o)}>{open ? "Hide" : "Edit keys"}</button>}
      </div>

      {view.connected && (
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.8rem", cursor: "pointer" }}>
          <input type="checkbox" checked={view.enabled} onChange={(e) => void save({ [id]: { enabled: e.target.checked } })} />
          Accept payments with {title}
        </label>
      )}

      {open && (
        <div style={{ display: "grid", gap: 10 }}>
          {fields.map((f) => f.options ? (
            <label key={f.key} style={lbl}>{f.label}
              <select className="input" value={vals[f.key] ?? ""} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })}>{f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
            </label>
          ) : (
            <label key={f.key} style={lbl}>{f.label}
              <input className="input" type={f.secret ? "password" : "text"} autoComplete="off" spellCheck={false} value={vals[f.key] ?? ""} placeholder={f.secret && view.hasSecret ? `${view.secretHint} (saved — leave blank to keep)` : f.placeholder} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} />
            </label>
          ))}
          <p style={hint}>{help} Secrets are stored on the server only and are never shown again.</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button className="btn-primary" disabled={busy} onClick={() => void saveAndTest()}>{busy ? "Checking…" : view.connected ? "Save & test connection" : `Connect ${title}`}</button>
            {view.connected && <button className="btn-secondary" style={{ color: "var(--red-400)" }} onClick={() => void disconnect()}>Disconnect</button>}
          </div>
        </div>
      )}
      {msg && <div role="status" style={{ fontSize: "0.8rem", color: msg.ok ? "var(--green-400)" : "var(--red-400)" }}>{msg.ok ? "✓ " : "⚠ "}{msg.text}</div>}
    </div>
  );
}

// ─── Manual payment method (COD) ─────────────────────────────────────────────

function CodCard({ view, save }: { view: GatewayView["cod"]; save: (body: Record<string, unknown>) => Promise<{ ok: boolean; d: Record<string, any> }> }) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const [label, setLabel] = useState(view.label);
  const [instructions, setInstructions] = useState(view.instructions);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const dirty = label !== view.label || instructions !== view.instructions;

  const persist = async (cod: Record<string, unknown>) => {
    setBusy(true); setMsg(null);
    const r = await save({ cod });
    setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.d.error ?? "Couldn't save." });
    setBusy(false);
  };

  return (
    <div className="card" style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <span style={{ width: 38, height: 38, borderRadius: 10, display: "grid", placeItems: "center", background: "var(--accent-glow)", color: "var(--accent-light)", fontSize: "1.1rem" }}>🔐</span>
        <div style={{ flex: 1, minWidth: 180 }}>
          <div style={{ fontWeight: 700 }}>COD — Manual Payment Method</div>
          <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>Cash on Delivery, bank transfer, UPI to your number… You confirm each payment yourself.</div>
        </div>
        <span className={`badge ${view.enabled ? "badge-success" : "badge-warning"}`}>{view.enabled ? "Enabled" : "Off"}</span>
      </div>
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.8rem", cursor: "pointer" }}>
        <input type="checkbox" checked={view.enabled} disabled={busy} onChange={(e) => void persist({ enabled: e.target.checked })} />
        Offer this method at checkout
      </label>
      <div style={{ display: "grid", gap: 10 }}>
        <label style={lbl}>Button / option name
          <input className="input" value={label} maxLength={40} placeholder="Cash on Delivery" onChange={(e) => setLabel(e.target.value)} />
        </label>
        <label style={lbl}>Instructions shown to the buyer after they place the order
          <textarea className="input" rows={4} maxLength={800} value={instructions} placeholder={"Pay by bank transfer to A/C 0000 · IFSC XXXX, or UPI: name@bank. Send the receipt to billing@yourbrand.com."} onChange={(e) => setInstructions(e.target.value)} />
        </label>
        <p style={hint}>The order appears under <b>Payments → Transactions</b> as <b>Pending</b>. When the money arrives, press <b>Mark paid</b> — course buyers get access at that moment. Pending orders aren&apos;t counted in your totals.</p>
        <div><button className="btn-primary" disabled={busy || !dirty} onClick={() => void persist({ label, instructions })}>{busy ? "Saving…" : "Save"}</button></div>
      </div>
      {msg && <div role="status" style={{ fontSize: "0.8rem", color: msg.ok ? "var(--green-400)" : "var(--red-400)" }}>{msg.ok ? "✓ " : "⚠ "}{msg.text}</div>}
    </div>
  );
}

// ─── Payments: links + transactions ──────────────────────────────────────────

interface Draft { id?: string; title: string; amount: string; currency: Currency; kind: PaymentKind; gateway: "auto" | GatewayId; description: string; successMessage: string; redirectUrl: string }
const blankDraft = (): Draft => ({ title: "", amount: "", currency: "INR", kind: "landing", gateway: "auto", description: "", successMessage: "Thank you! Your payment was received.", redirectUrl: "" });

export function PaymentsHub({ onGoIntegrations }: { onGoIntegrations?: () => void }) {
  const [links, setLinks] = useState<PayLink[]>([]);
  const [tx, setTx] = useState<Transaction[]>([]);
  const [totals, setTotals] = useState<{ count: number; byCurrency: Record<string, number> }>({ count: 0, byCurrency: {} });
  const [view, setView] = useState<GatewayView | null>(null);
  const [landingOnly, setLandingOnly] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState("");
  const [origin, setOrigin] = useState("");

  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([fetchJson("/api/settings/payments/links"), fetchJson("/api/settings/payments/transactions"), fetchJson("/api/settings/payments")]);
    if (a.ok) { setLinks(a.d.links); setLandingOnly(a.d.landingOnly !== false); }
    if (b.ok) { setTx(b.d.transactions); setTotals(b.d.totals); }
    if (c.ok) setView(c.d.settings);
  }, []);
  useEffect(() => { setOrigin(window.location.origin); void load(); }, [load]);

  const connected = view ? view.razorpay.connected || view.stripe.connected || view.paypal.connected || view.cod.enabled : true;

  const submit = async () => {
    if (!draft) return;
    setErr("");
    const body = { title: draft.title, amount: draft.amount, currency: draft.currency, kind: draft.kind, gateway: draft.gateway, description: draft.description, successMessage: draft.successMessage, redirectUrl: draft.redirectUrl };
    const r = draft.id
      ? await fetchJson(`/api/settings/payments/links/${draft.id}`, { method: "PATCH", body: JSON.stringify(body) })
      : await fetchJson("/api/settings/payments/links", { method: "POST", body: JSON.stringify(body) });
    if (!r.ok) { setErr(r.d.error ?? "Couldn't save."); return; }
    setDraft(null); void load();
  };
  const toggle = async (l: PayLink) => { await fetchJson(`/api/settings/payments/links/${l.id}`, { method: "PATCH", body: JSON.stringify({ active: !l.active }) }); void load(); };
  const remove = async (l: PayLink) => { if (!(await confirmDialog(`Delete “${l.title}”? The link will stop working.`, { title: "Delete payment link?", confirmLabel: "Delete", danger: true }))) return; await fetchJson(`/api/settings/payments/links/${l.id}`, { method: "DELETE" }); void load(); };
  const settle = async (t: Transaction, action: "paid" | "cancel") => {
    if (action === "cancel" && !(await confirmDialog(`Cancel the pending order from ${t.customerName}?`, { title: "Cancel this order?", confirmLabel: "Cancel order", cancelLabel: "Keep it", danger: true }))) return;
    if (action === "paid" && !(await confirmDialog(`Confirm you received ${formatMoney(t.amount, t.currency)} from ${t.customerName}?${t.kind === "course" ? " They will get course access." : ""}`, { title: "Mark as paid?", confirmLabel: "Yes, I received it" }))) return;
    const r = action === "paid"
      ? await fetchJson(`/api/settings/payments/transactions/${t.id}`, { method: "PATCH", body: JSON.stringify({ action: "paid" }) })
      : await fetchJson(`/api/settings/payments/transactions/${t.id}`, { method: "DELETE" });
    if (!r.ok) (await alertDialog(r.d.error ?? "Couldn't update the order."));
    void load();
  };
  const copy = async (l: PayLink) => { try { await navigator.clipboard.writeText(`${origin}/pay/${l.slug}`); setCopied(l.id); window.setTimeout(() => setCopied(""), 1500); } catch { /* blocked */ } };

  return (
    <div className="animate-fade-up" style={{ display: "grid", gap: "1rem", maxWidth: 860 }}>
      {!connected && (
        <div style={{ background: "color-mix(in srgb, var(--amber-500) 10%, transparent)", border: "1px solid color-mix(in srgb, var(--amber-500) 35%, transparent)", color: "var(--amber-300)", borderRadius: "var(--radius-md)", padding: "0.75rem 0.9rem", fontSize: "0.8rem" }}>
          ⚠ No payment gateway is connected yet, so nothing can be paid. <button className="btn-secondary" style={{ marginLeft: 8, fontSize: "0.75rem" }} onClick={onGoIntegrations}>Set up payment methods</button>
        </div>
      )}

      <div className="card" style={{ display: "grid", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            <h2 style={{ fontSize: "0.9375rem", fontWeight: 700, margin: 0 }}>Payment links</h2>
            <p style={hint}>Collect a fixed payment on a landing page. Share the link, or point a landing-page Cart button at it. Your membership and client-portal subscriptions are paid to the platform, not here.</p>
          </div>
          <button className="btn-primary" onClick={() => { setErr(""); setDraft(blankDraft()); }}>+ New payment link</button>
        </div>

        {draft && (
          <div style={{ display: "grid", gap: 10, border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: 12 }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 10 }}>
              <label style={lbl}>Title<input className="input" value={draft.title} maxLength={120} placeholder="e.g. 1:1 Strategy Call" onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
              <label style={lbl}>Amount<input className="input" type="number" min={1} step="0.01" inputMode="decimal" value={draft.amount} placeholder="499" onChange={(e) => setDraft({ ...draft, amount: e.target.value })} /></label>
              <label style={lbl}>Currency<select className="input" value={draft.currency} onChange={(e) => setDraft({ ...draft, currency: e.target.value as Currency })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></label>
              {landingOnly ? <div style={lbl}>For<span className="badge" style={{ width: "fit-content", padding: "0.45rem 0.7rem", fontSize: "0.78rem" }}>Landing page</span></div> : <label style={lbl}>For<select className="input" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as PaymentKind })}>{PAYMENT_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select></label>}
              <label style={lbl}>Gateway<select className="input" value={draft.gateway} onChange={(e) => setDraft({ ...draft, gateway: e.target.value as Draft["gateway"] })}><option value="auto">Automatic (default)</option><option value="razorpay">Razorpay only</option><option value="stripe">Stripe only</option><option value="paypal">PayPal only</option></select></label>
            </div>
            <label style={lbl}>Description (optional)<textarea className="input" rows={2} value={draft.description} maxLength={600} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 10 }}>
              <label style={lbl}>After payment, show<input className="input" value={draft.successMessage} maxLength={300} onChange={(e) => setDraft({ ...draft, successMessage: e.target.value })} /></label>
              <label style={lbl}>Then redirect to (optional, https)<input className="input" value={draft.redirectUrl} placeholder="https://…" onChange={(e) => setDraft({ ...draft, redirectUrl: e.target.value })} /></label>
            </div>
            {err && <div role="alert" style={{ color: "var(--red-400)", fontSize: "0.8rem" }}>{err}</div>}
            <div style={{ display: "flex", gap: 8 }}><button className="btn-primary" onClick={() => void submit()}>{draft.id ? "Save changes" : "Create link"}</button><button className="btn-secondary" onClick={() => setDraft(null)}>Cancel</button></div>
          </div>
        )}

        {links.length === 0 && !draft && <p style={hint}>No payment links yet.</p>}
        {links.map((l) => (
          <div key={l.id} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "10px 12px", opacity: l.active ? 1 : 0.6 }}>
            <div style={{ flex: 1, minWidth: 200 }}>
              <div style={{ fontWeight: 700, fontSize: "0.88rem" }}>{l.title} <span className="badge" style={{ fontSize: "0.62rem", marginLeft: 6 }}>{PAYMENT_KINDS.find((k) => k.id === l.kind)?.label}</span>{landingOnly && l.kind !== "landing" ? <span className="badge badge-warning" style={{ fontSize: "0.62rem", marginLeft: 6 }}>Not a landing page: no longer takes payments</span> : null}</div>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", wordBreak: "break-all" }}>{origin}/pay/{l.slug}</div>
            </div>
            <b>{formatMoney(l.amount, l.currency)}</b>
            <button className="btn-secondary" style={{ fontSize: "0.72rem" }} onClick={() => void copy(l)}>{copied === l.id ? "Copied ✓" : "Copy link"}</button>
            <a className="btn-secondary" style={{ fontSize: "0.72rem", textDecoration: "none" }} href={`/pay/${l.slug}`} target="_blank" rel="noopener noreferrer">Open ↗</a>
            <button className="btn-secondary" style={{ fontSize: "0.72rem" }} onClick={() => { setErr(""); setDraft({ id: l.id, title: l.title, amount: String(l.amount), currency: l.currency, kind: landingOnly ? "landing" : l.kind, gateway: l.gateway, description: l.description, successMessage: l.successMessage, redirectUrl: l.redirectUrl }); }}>Edit</button>
            <button className="btn-secondary" style={{ fontSize: "0.72rem" }} onClick={() => void toggle(l)}>{l.active ? "Pause" : "Activate"}</button>
            <button className="btn-secondary" style={{ fontSize: "0.72rem", color: "var(--red-400)" }} onClick={() => void remove(l)}>Delete</button>
          </div>
        ))}
      </div>

      <div className="card" style={{ display: "grid", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <div style={{ flex: 1 }}>
            <h2 style={{ fontSize: "0.9375rem", fontWeight: 700, margin: 0 }}>Transactions</h2>
            <p style={hint}>{totals.count} payment{totals.count === 1 ? "" : "s"}{Object.keys(totals.byCurrency).length ? " · " + Object.entries(totals.byCurrency).map(([c, a]) => formatMoney(a, c)).join(" + ") : ""}</p>
          </div>
          {tx.length > 0 && <a className="btn-secondary" style={{ fontSize: "0.75rem", textDecoration: "none" }} href="/api/settings/payments/transactions?format=csv">Download CSV</a>}
        </div>
        {tx.length === 0 ? <p style={hint}>Verified payments from courses and payment links appear here.</p> : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.78rem" }}>
              <thead><tr style={{ textAlign: "left", color: "var(--text-muted)" }}>{["Date", "For", "Customer", "Method", "Status", "Amount"].map((h) => <th key={h} style={{ padding: "6px 8px", fontWeight: 600 }}>{h}</th>)}</tr></thead>
              <tbody>{tx.map((t) => (
                <tr key={t.id} style={{ borderTop: "1px solid var(--border)" }}>
                  <td style={{ padding: "7px 8px", whiteSpace: "nowrap" }}>{new Date(t.createdAt).toLocaleString()}</td>
                  <td style={{ padding: "7px 8px" }}>{t.title} <span style={{ color: "var(--text-muted)" }}>· {t.kind}</span></td>
                  <td style={{ padding: "7px 8px" }}>{t.customerName}<div style={{ color: "var(--text-muted)", fontSize: "0.7rem" }}>{t.customerEmail}</div></td>
                  <td style={{ padding: "7px 8px", textTransform: t.gateway === "cod" ? "uppercase" : "capitalize" }}>{t.gateway}</td>
                  <td style={{ padding: "7px 8px", whiteSpace: "nowrap" }}>
                    {t.status === "pending" ? (
                      <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                        <span className="badge badge-warning">Pending</span>
                        <button className="btn-primary" style={{ fontSize: "0.68rem", padding: "3px 8px" }} onClick={() => void settle(t, "paid")}>Mark paid</button>
                        <button className="btn-secondary" style={{ fontSize: "0.68rem", padding: "3px 8px", color: "var(--red-400)" }} onClick={() => void settle(t, "cancel")}>Cancel</button>
                      </span>
                    ) : <span className="badge badge-success">Paid</span>}
                  </td>
                  <td style={{ padding: "7px 8px", fontWeight: 700 }}>{formatMoney(t.amount, t.currency)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
