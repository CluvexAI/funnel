"use client";

// Settings → Calendar: Integrations (connect your calendars), Global Settings (event statuses) and
// Notification Emails (the templates sent for each booking event).

import { useCallback, useEffect, useMemo, useState } from "react";
import { SEND_TO, TEMPLATE_VARIABLES, integrationStatus, type CalendarProvider, type EmailTemplate, type EventStatus, type IntegrationState, type OutboxItem, type SendTo } from "@/lib/booking/shared";
import { confirmDialog } from "@/components/ui/dialogs";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const fetchJson = async (url: string, init?: RequestInit) => {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const d: Json = await res.json().catch(() => ({}));
  return { ok: res.ok && d.ok !== false, d };
};

const lbl: React.CSSProperties = { display: "grid", gap: 5, fontSize: "0.78rem", fontWeight: 700, color: "var(--text-label)" };
const hint: React.CSSProperties = { fontSize: "0.74rem", color: "var(--text-muted)", lineHeight: 1.5, margin: 0, fontWeight: 400 };
const SUBTABS = ["Integrations", "Global Settings", "Notification Emails"] as const;
type SubTab = (typeof SUBTABS)[number];

interface SettingsData { statuses: EventStatus[]; teamEmail: string; businessName: string; emails: EmailTemplate[]; integrations: Partial<Record<CalendarProvider, IntegrationState>> }
interface CalLite { id: string; slug: string; title: string; active: boolean }

export function CalendarSettingsPanel() {
  const [tab, setTab] = useState<SubTab>("Integrations");
  const [data, setData] = useState<SettingsData | null>(null);
  const [feedUrl, setFeedUrl] = useState("");
  const [cals, setCals] = useState<CalLite[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const r = await fetchJson("/api/booking/settings");
    if (r.ok) { setData(r.d.settings); setFeedUrl(r.d.feedUrl); setCals(r.d.calendars); } else setError("Couldn't load calendar settings.");
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (error) return <p style={{ color: "var(--red-400)" }}>{error}</p>;
  if (!data) return <p style={{ color: "var(--text-muted)" }}>Loading…</p>;

  return (
    <div className="animate-fade-up" style={{ display: "grid", gap: "1.25rem", maxWidth: 940 }}>
      <div style={{ display: "flex", gap: "1.5rem", borderBottom: "1px solid var(--border)", flexWrap: "wrap" }} role="tablist" aria-label="Calendar settings">
        {SUBTABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} style={{ background: "none", border: 0, borderBottom: `2px solid ${tab === t ? "var(--white)" : "transparent"}`, color: "var(--white)", fontWeight: 800, fontSize: "0.9rem", padding: "0.7rem 0.1rem", marginBottom: -1, cursor: "pointer", fontFamily: "inherit" }}>{t}</button>
        ))}
      </div>
      {tab === "Integrations" && <Integrations feedUrl={feedUrl} cals={cals} integrations={data.integrations ?? {}} reload={load} />}
      {tab === "Global Settings" && <GlobalSettings data={data} onSaved={setData} />}
      {tab === "Notification Emails" && <NotificationEmails data={data} onChange={(emails) => setData({ ...data, emails })} />}
    </div>
  );
}

// ─── Integrations ────────────────────────────────────────────────────────────

function ago(t: number): string {
  const m = Math.max(0, Math.round((Date.now() - t) / 60_000));
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
}

function Integrations({ feedUrl, cals, integrations, reload }: { feedUrl: string; cals: CalLite[]; integrations: Partial<Record<CalendarProvider, IntegrationState>>; reload: () => Promise<void> }) {
  const [origin, setOrigin] = useState("");
  const anyWaiting = (["google", "outlook", "apple"] as CalendarProvider[]).some((p) => integrationStatus(integrations[p]) === "waiting");
  // The provider fetches the feed on its own schedule: re-check when the owner comes back to this tab, and every 15 s while waiting.
  useEffect(() => {
    const onFocus = () => void reload();
    window.addEventListener("focus", onFocus);
    const t = anyWaiting ? window.setInterval(() => void reload(), 15_000) : undefined;
    return () => { window.removeEventListener("focus", onFocus); if (t) window.clearInterval(t); };
  }, [anyWaiting, reload]);
  const mark = async (provider: CalendarProvider, added: boolean) => { await fetchJson("/api/booking/settings/integrations", { method: "POST", body: JSON.stringify({ provider, added }) }); await reload(); };
  const [copied, setCopied] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const isLocal = /^https?:\/\/(localhost|127\.|192\.168\.|10\.)/.test(origin);
  const webcal = feedUrl.replace(/^https?:/, "webcal:");
  const copy = async (key: string, text: string) => { try { await navigator.clipboard.writeText(text); setCopied(key); window.setTimeout(() => setCopied(""), 1500); } catch { /* blocked */ } };

  const providers = [
    { key: "google" as CalendarProvider, name: "Google Calendar", sub: "Gmail · Google Workspace", icon: "📧", href: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`, action: "Add to Google Calendar",
      steps: "Opens Google Calendar and subscribes it to your bookings. Or: Other calendars → + → From URL → paste the feed link." },
    { key: "outlook" as CalendarProvider, name: "Outlook / Office 365", sub: "Outlook.com · Microsoft 365", icon: "📮", href: `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(feedUrl)}&name=${encodeURIComponent("Cluvex bookings")}`, action: "Add to Outlook",
      steps: "Opens Outlook and subscribes it to your bookings. Or: Add calendar → Subscribe from web → paste the feed link." },
    { key: "apple" as CalendarProvider, name: "Apple Calendar", sub: "iPhone · iPad · Mac", icon: "🍎", href: webcal, action: "Add to Apple Calendar",
      steps: "Opens the Calendar app to subscribe. Or: File → New Calendar Subscription → paste the feed link." },
  ];

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <div>
        <h2 style={{ fontSize: "1.05rem", fontWeight: 800, margin: 0 }}>Connect All Your Calendars Here</h2>
        <p style={{ ...hint, marginTop: 6 }}>Use multiple calendars between you and your team? Subscribe the accounts you already use so every booking shows up there automatically.</p>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
          {["GMail", "Google Workspace", "Office 365", "Outlook", "Apple"].map((n) => <span key={n} className="badge" style={{ fontSize: "0.68rem" }}>{n}</span>)}
        </div>
      </div>

      <div className="card" style={{ display: "grid", gap: 8 }}>
        <b style={{ fontSize: "0.85rem" }}>Your booking calendar feed</b>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input className="input" readOnly value={feedUrl} aria-label="Calendar feed URL" style={{ flex: 1, minWidth: 240, fontSize: "0.75rem" }} onFocus={(e) => e.currentTarget.select()} />
          <button className="btn-secondary" onClick={() => void copy("feed", feedUrl)}>{copied === "feed" ? "Copied ✓" : "Copy feed link"}</button>
        </div>
        <p style={hint}>Keep this link private — anyone with it can see your bookings. Confirmed bookings appear as events; ones waiting for approval appear as tentative.</p>
        {isLocal && <p style={{ ...hint, color: "var(--amber-300)" }}>⚠ You&apos;re on a local address ({origin}). Google and Microsoft can&apos;t reach it — this works once the app is deployed on a public domain.</p>}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(250px,1fr))", gap: "1rem" }}>
        {providers.map((p) => {
          const st = integrations[p.key];
          const status = integrationStatus(st);
          return (
            <div key={p.key} className="card" style={{ display: "grid", gap: 10, alignContent: "start" }}>
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <span style={{ fontSize: "1.6rem" }}>{p.icon}</span>
                <div style={{ flex: 1 }}><div style={{ fontWeight: 700, fontSize: "0.9rem" }}>{p.name}</div><div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{p.sub}</div></div>
                <span className={`badge ${status === "connected" ? "badge-success" : "badge-warning"}`} style={{ fontSize: "0.62rem" }}>{status === "connected" ? "Connected" : status === "waiting" ? "Waiting for sync" : "Not connected"}</span>
              </div>
              {status === "connected" && st ? <p style={{ ...hint, color: "var(--green-400)" }}>✓ {p.name} is syncing your bookings. Last synced {ago(st.lastSyncAt)}.</p>
                : status === "waiting" ? <p style={{ ...hint, color: "var(--amber-300)" }}>Added — waiting for {p.name} to fetch your bookings for the first time. This usually takes a few minutes, sometimes a few hours. This page updates by itself.</p>
                : <p style={hint}>{p.steps}</p>}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <a className={status === "none" ? "btn-primary" : "btn-secondary"} style={{ textDecoration: "none", textAlign: "center", fontSize: "0.8rem", flex: 1 }} href={p.href} target="_blank" rel="noopener noreferrer" onClick={() => void mark(p.key, true)}>{status === "none" ? p.action : "Open again"}</a>
                {status !== "none" && <button className="btn-secondary" style={{ fontSize: "0.75rem" }} onClick={() => void mark(p.key, false)}>Disconnect</button>}
              </div>
            </div>
          );
        })}
      </div>

      <p style={hint}>“Connected” means the calendar service has actually fetched your feed — it can’t be known the moment you click. This is a one-way sync: your bookings appear in your calendars. Two-way sync (hiding times you&apos;re busy in Google / Outlook from your booking page) needs Google / Microsoft app credentials and isn&apos;t connected yet — block those times in your availability hours instead.</p>

      <div className="card" style={{ display: "grid", gap: 8 }}>
        <b style={{ fontSize: "0.85rem" }}>Your booking pages</b>
        {cals.length === 0 ? <p style={hint}>No event types yet. Create one in Apps → Calendar Booking.</p> : cals.map((c) => {
          const url = `${origin}/book/${c.slug}`;
          return (
            <div key={c.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", opacity: c.active ? 1 : 0.6 }}>
              <span style={{ flex: 1, minWidth: 160, fontSize: "0.82rem" }}><b>{c.title}</b> <span style={{ color: "var(--text-muted)", wordBreak: "break-all" }}>{url}</span></span>
              <button className="btn-secondary" style={{ fontSize: "0.72rem" }} onClick={() => void copy(c.id, url)}>{copied === c.id ? "Copied ✓" : "Copy link"}</button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Shared look (matches the reference: black cards, light table) ───────────

const BLACK_CARD: React.CSSProperties = { background: "var(--c-050505)", border: "1px solid color-mix(in srgb, var(--white) 12%, transparent)", borderRadius: 16, padding: "1.25rem", boxShadow: "0 0 28px color-mix(in srgb, var(--red-500) 7%, transparent)" };
const DARK_INPUT: React.CSSProperties = { background: "var(--black)", border: "1px solid var(--zinc-700)", borderRadius: 8, padding: "0.7rem 0.9rem", color: "var(--white)", fontSize: "0.95rem", width: "100%", outline: "none", fontFamily: "inherit" };
const OUTLINE_BTN: React.CSSProperties = { background: "transparent", border: "1px solid var(--zinc-400)", borderRadius: 8, color: "var(--white)", padding: "0.45rem 0.9rem", fontWeight: 700, fontSize: "0.85rem", cursor: "pointer", fontFamily: "inherit", display: "inline-flex", alignItems: "center", gap: 6 };
const PALE_BTN: React.CSSProperties = { background: "var(--rose-100)", border: 0, borderRadius: 8, color: "var(--zinc-900)", padding: "0.6rem 1.4rem", fontWeight: 800, fontSize: "0.9rem", cursor: "pointer", fontFamily: "inherit", boxShadow: "0 0 18px color-mix(in srgb, var(--rose-100) 25%, transparent)" };

const TrashIcon = () => (
  <svg width="18" height="18" viewBox="0 0 20 20" fill="var(--red-500)" aria-hidden="true"><path d="M7 2h6l1 1h3v2H3V3h3l1-1Zm-2 5h10l-.7 10.2a1.5 1.5 0 0 1-1.5 1.4H7.2a1.5 1.5 0 0 1-1.5-1.4L5 7Zm3 2v7h1.5V9H8Zm3 0v7h1.5V9H11Z" /></svg>
);
const PencilIcon = () => (
  <svg width="18" height="18" viewBox="0 0 20 20" fill="var(--pink-200)" aria-hidden="true"><path d="M13.6 2.6a1.9 1.9 0 0 1 2.7 0l1.1 1.1a1.9 1.9 0 0 1 0 2.7L7.4 16.4 3 17l.6-4.4 10-10Z" /></svg>
);

// ─── Global settings ─────────────────────────────────────────────────────────

function GlobalSettings({ data, onSaved }: { data: SettingsData; onSaved: (d: SettingsData) => void }) {
  const [statuses, setStatuses] = useState<EventStatus[]>(data.statuses);
  const [team, setTeam] = useState(data.teamEmail);
  const [biz, setBiz] = useState(data.businessName);
  const [msg, setMsg] = useState<{ where: "status" | "notify"; ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (where: "status" | "notify") => {
    setBusy(true); setMsg(null);
    const body = where === "status" ? { statuses } : { teamEmail: team, businessName: biz };
    const r = await fetchJson("/api/booking/settings", { method: "PUT", body: JSON.stringify(body) });
    if (r.ok) { onSaved({ ...data, ...r.d.settings }); if (where === "status") setStatuses(r.d.settings.statuses); setMsg({ where, ok: true, text: "Saved." }); }
    else setMsg({ where, ok: false, text: r.d.error ?? "Couldn't save." });
    setBusy(false);
  };
  const note = (where: "status" | "notify") => msg && msg.where === where && <span role="status" style={{ fontSize: "0.82rem", color: msg.ok ? "var(--green-400)" : "var(--red-400)", marginRight: "auto" }}>{msg.ok ? "✓ " : "⚠ "}{msg.text}</span>;

  return (
    <div style={{ display: "grid", gap: "1.25rem", maxWidth: 780 }}>
      <div style={{ ...BLACK_CARD, display: "grid", gap: "0.9rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <h2 style={{ fontSize: "1.45rem", fontWeight: 800, margin: 0, flex: 1 }}>Event Status</h2>
          <button type="button" style={OUTLINE_BTN} onClick={() => setStatuses([...statuses, { id: `new_${Date.now()}`, name: "" }])}><span aria-hidden="true" style={{ fontSize: "1.1rem", lineHeight: 1 }}>+</span> Add New</button>
        </div>
        {statuses.map((s, i) => (
          <div key={s.id} style={{ display: "flex", gap: 14, alignItems: "center" }}>
            <input value={s.name} disabled={s.locked} maxLength={40} placeholder="Status name" aria-label={`Status ${i + 1}`} style={{ ...DARK_INPUT, flex: 1, opacity: 1, WebkitTextFillColor: "var(--white)" }} onChange={(e) => setStatuses(statuses.map((x) => (x.id === s.id ? { ...x, name: e.target.value } : x)))} />
            {!s.locked && <button type="button" aria-label={`Delete ${s.name || "status"}`} title="Delete" onClick={() => setStatuses(statuses.filter((x) => x.id !== s.id))} style={{ background: "none", border: 0, cursor: "pointer", padding: 4, display: "grid", placeItems: "center" }}><TrashIcon /></button>}
          </div>
        ))}
        <p style={{ ...hint, margin: 0 }}>“Confirmed” is built in; Cancelled is always available too.</p>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 12 }}>
          {note("status")}
          <button type="button" style={{ ...PALE_BTN, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={() => void save("status")}>Save</button>
        </div>
      </div>

      <div style={{ ...BLACK_CARD, display: "grid", gap: "0.9rem" }}>
        <h2 style={{ fontSize: "1.45rem", fontWeight: 800, margin: 0 }}>Notifications</h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 14 }}>
          <label style={lbl}>Team email (receives “Team User” emails)<input type="email" value={team} placeholder="you@company.com" style={DARK_INPUT} onChange={(e) => setTeam(e.target.value)} /></label>
          <label style={lbl}>Business name (used in emails)<input value={biz} maxLength={80} style={DARK_INPUT} onChange={(e) => setBiz(e.target.value)} /></label>
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 12 }}>
          {note("notify")}
          <button type="button" style={{ ...PALE_BTN, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={() => void save("notify")}>Save</button>
        </div>
      </div>
    </div>
  );
}

// ─── Notification emails ─────────────────────────────────────────────────────

const TH: React.CSSProperties = { padding: "13px 12px", fontWeight: 800, fontSize: "0.9rem", color: "var(--zinc-100)", textAlign: "left", background: "var(--c-2a2438)", whiteSpace: "nowrap" };
const TD: React.CSSProperties = { padding: "10px 12px", fontSize: "0.88rem", color: "var(--zinc-200)", borderTop: "1px solid var(--border)", borderLeft: "1px solid color-mix(in srgb, var(--white) 6%, transparent)" };

function NotificationEmails({ data, onChange }: { data: SettingsData; onChange: (e: EmailTemplate[]) => void }) {
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<EmailTemplate | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [outbox, setOutbox] = useState<OutboxItem[] | null>(null);
  const [err, setErr] = useState("");

  const rows = useMemo(() => data.emails.filter((e) => `${e.type} ${e.subject} ${e.sendTo}`.toLowerCase().includes(q.trim().toLowerCase())), [data.emails, q]);
  const replace = (t: EmailTemplate) => onChange(data.emails.map((e) => (e.id === t.id ? t : e)));
  useEffect(() => { if (!menu) return; const close = () => setMenu(null); window.addEventListener("click", close); return () => window.removeEventListener("click", close); }, [menu]);

  const toggle = async (t: EmailTemplate) => {
    const r = await fetchJson(`/api/booking/settings/emails/${t.id}`, { method: "PATCH", body: JSON.stringify({ enabled: !t.enabled }) });
    if (r.ok) replace(r.d.email); else setErr(r.d.error ?? "Couldn't update.");
  };
  const reset = async (t: EmailTemplate) => {
    if (!(await confirmDialog(`Restore the original subject and message for “${t.type}”?`))) return;
    const r = await fetchJson(`/api/booking/settings/emails/${t.id}`, { method: "POST" });
    if (r.ok) replace(r.d.email); else setErr(r.d.error ?? "Couldn't reset.");
  };
  const loadOutbox = async () => { const r = await fetchJson("/api/booking/outbox"); if (r.ok) setOutbox(r.d.outbox); };

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <div style={{ ...BLACK_CARD, display: "grid", gap: "1rem", padding: "1rem" }}>
        <label style={{ position: "relative", maxWidth: 360 }}>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="var(--zinc-400)" strokeWidth="1.8" aria-hidden="true" style={{ position: "absolute", left: 14, top: "50%", transform: "translateY(-50%)" }}><circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4 4" strokeLinecap="round" /></svg>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search emails" style={{ ...DARK_INPUT, paddingLeft: 44, borderRadius: 12, border: "1px solid var(--zinc-600)", fontSize: "1rem" }} />
        </label>
        {err && <div role="alert" style={{ color: "var(--red-400)", fontSize: "0.8rem" }}>{err}</div>}

        <div style={{ overflowX: "auto", borderRadius: 12, border: "1px solid color-mix(in srgb, var(--white) 12%, transparent)" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 780, background: "var(--c-14121c)" }}>
            <thead>
              <tr>{["Email Type", "Subject", "Send To", "Enabled", "Edited By", "Edited At", "Actions"].map((h, i) => <th key={h} style={{ ...TH, ...(i > 0 ? { borderLeft: "1px solid color-mix(in srgb, var(--white) 10%, transparent)" } : {}) }}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((t, i) => (
                <tr key={t.id} style={{ background: i % 2 ? "var(--c-1a1724)" : "var(--c-14121c)" }}>
                  <td style={{ ...TD, borderLeft: 0, minWidth: 150 }}>{t.type}</td>
                  <td style={{ ...TD, maxWidth: 210, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={t.subject}>{t.subject}</td>
                  <td style={TD}>{t.sendTo}</td>
                  <td style={TD}>
                    <button type="button" role="switch" aria-checked={t.enabled} aria-label={`${t.type} enabled`} onClick={() => void toggle(t)} style={{ width: 46, height: 22, borderRadius: 99, border: 0, background: t.enabled ? "var(--rose-200)" : "var(--zinc-700)", position: "relative", cursor: "pointer", padding: 0 }}>
                      <i style={{ position: "absolute", top: -1, left: t.enabled ? 24 : 0, width: 24, height: 24, borderRadius: "50%", background: t.enabled ? "var(--rose-400)" : "var(--gray-400)", boxShadow: "0 1px 3px color-mix(in srgb, var(--black) 30%, transparent)", transition: "left .15s" }} />
                    </button>
                  </td>
                  <td style={TD}>{t.editedBy}</td>
                  <td style={{ ...TD, whiteSpace: "nowrap" }}>{new Date(t.editedAt).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}</td>
                  <td style={{ ...TD, whiteSpace: "nowrap", position: "relative" }}>
                    <button type="button" aria-label={`Edit ${t.type}`} title="Edit" onClick={() => setEditing(t)} style={{ background: "none", border: 0, cursor: "pointer", padding: 4, verticalAlign: "middle" }}><PencilIcon /></button>
                    <button type="button" aria-label={`More actions for ${t.type}`} aria-haspopup="menu" aria-expanded={menu?.id === t.id} onClick={(e) => { e.stopPropagation(); if (menu?.id === t.id) { setMenu(null); return; } const r = e.currentTarget.getBoundingClientRect(); setMenu({ id: t.id, x: Math.max(8, r.right - 170), y: r.bottom + 4 }); }} style={{ background: "none", border: 0, cursor: "pointer", padding: "4px 8px", fontWeight: 900, color: "var(--zinc-400)", fontSize: "1.1rem", verticalAlign: "middle" }}>…</button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={7} style={{ ...TD, color: "var(--zinc-400)" }}>No emails match.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card" style={{ display: "grid", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <div style={{ flex: 1 }}><b style={{ fontSize: "0.85rem" }}>Email log</b><p style={hint}>Every email the bookings above triggered, exactly as written, with its delivery status. Emails are sent automatically; failed ones are retried up to 3 times.</p></div>
          <button className="btn-secondary" onClick={() => void loadOutbox()}>{outbox ? "Refresh" : "Show log"}</button>
        </div>
        {outbox && (outbox.length === 0 ? <p style={hint}>Nothing yet.</p> : outbox.map((o) => (
          <details key={o.id} style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "8px 10px" }}>
            <summary style={{ cursor: "pointer", fontSize: "0.8rem" }}><b>{o.subject}</b> <span style={{ color: "var(--text-muted)" }}>→ {o.to || "(no recipient — set a team email)"} · {new Date(o.createdAt).toLocaleString()}</span> <span className={`badge ${o.status === "sent" ? "badge-success" : o.status === "failed" ? "badge-danger" : "badge-neutral"}`} style={{ fontSize: "0.62rem" }}>{o.status === "logged" ? "recorded only" : o.status === "no_recipient" ? "no recipient" : o.status}</span>{o.error ? <span style={{ color: "var(--red-400)", fontSize: "0.72rem" }}> · {o.error}</span> : null}</summary>
            <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: "0.78rem", margin: "8px 0 0", color: "var(--text-secondary)" }}>{o.body}</pre>
          </details>
        )))}
      </div>

      {menu && (() => {
        const t = data.emails.find((e) => e.id === menu.id);
        return t ? (
          <div role="menu" onClick={(e) => e.stopPropagation()} style={{ position: "fixed", left: menu.x, top: menu.y, zIndex: 60, background: "var(--c-1f1b2c)", border: "1px solid color-mix(in srgb, var(--white) 14%, transparent)", borderRadius: 8, boxShadow: "0 8px 24px color-mix(in srgb, var(--black) 50%, transparent)", width: 170, overflow: "hidden" }}>
            <button role="menuitem" type="button" onClick={() => { setMenu(null); setEditing(t); }} style={MENU_ITEM}>Edit</button>
            <button role="menuitem" type="button" onClick={() => { setMenu(null); void reset(t); }} style={MENU_ITEM}>Reset to default</button>
          </div>
        ) : null;
      })()}

      {editing && <EmailEditor t={editing} onClose={() => setEditing(null)} onSaved={(t) => { replace(t); setEditing(null); }} />}
    </div>
  );
}

const MENU_ITEM: React.CSSProperties = { display: "block", width: "100%", textAlign: "left", background: "none", border: 0, padding: "10px 14px", fontSize: "0.85rem", color: "var(--zinc-100)", cursor: "pointer", fontFamily: "inherit" };

function EmailEditor({ t, onClose, onSaved }: { t: EmailTemplate; onClose: () => void; onSaved: (t: EmailTemplate) => void }) {
  const [subject, setSubject] = useState(t.subject);
  const [body, setBody] = useState(t.body);
  const [sendTo, setSendTo] = useState<SendTo>(t.sendTo);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);

  const save = async () => {
    setBusy(true); setErr("");
    const r = await fetchJson(`/api/booking/settings/emails/${t.id}`, { method: "PATCH", body: JSON.stringify({ subject, body, sendTo }) });
    if (r.ok) onSaved(r.d.email); else { setErr(r.d.error ?? "Couldn't save."); setBusy(false); }
  };
  const reset = async () => {
    if (!(await confirmDialog("Restore the original subject and message for this email?"))) return;
    const r = await fetchJson(`/api/booking/settings/emails/${t.id}`, { method: "POST" });
    if (r.ok) onSaved(r.d.email); else setErr(r.d.error ?? "Couldn't reset.");
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={`Edit ${t.type}`} onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 100, background: "color-mix(in srgb, var(--black) 70%, transparent)", display: "grid", placeItems: "center", padding: 16 }}>
      <div className="card" onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 620, maxHeight: "92vh", overflow: "auto", display: "grid", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center" }}><h3 style={{ margin: 0, flex: 1 }}>{t.type}</h3><button className="btn-ghost" onClick={onClose} aria-label="Close">✕</button></div>
        <label style={lbl}>Send to<select className="input" value={sendTo} onChange={(e) => setSendTo(e.target.value as SendTo)}>{SEND_TO.map((s) => <option key={s}>{s}</option>)}</select></label>
        <label style={lbl}>Subject<input className="input" value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} /></label>
        <label style={lbl}>Message<textarea className="input" rows={9} value={body} maxLength={5000} onChange={(e) => setBody(e.target.value)} /></label>
        <p style={hint}>Placeholders: {TEMPLATE_VARIABLES.map((v) => <code key={v} style={{ marginRight: 6 }}>{v}</code>)}</p>
        {err && <div role="alert" style={{ color: "var(--red-400)", fontSize: "0.8rem" }}>{err}</div>}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="btn-primary" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button>
          <button className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-secondary" style={{ marginLeft: "auto" }} onClick={() => void reset()}>Reset to default</button>
        </div>
      </div>
    </div>
  );
}
