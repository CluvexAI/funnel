"use client";

// Calendar Booking (owner) — Bookings list + Event types (the things people can book).

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CANCELLED, COMMON_TIMEZONES, FREEING, LOCATIONS, WEEKDAYS, blankCalendar, formatWhen,
  type Booking, type BookingCalendar, type DayHours, type EventStatus, type LocationKind,
} from "@/lib/booking/shared";
import { confirmDialog } from "@/components/ui/dialogs";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const fetchJson = async (url: string, init?: RequestInit) => {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const d: Json = await res.json().catch(() => ({}));
  return { ok: res.ok && d.ok !== false, d };
};

const lbl: React.CSSProperties = { display: "grid", gap: 5, fontSize: "0.78rem", fontWeight: 700, color: "var(--text-label)" };
const hint: React.CSSProperties = { fontSize: "0.74rem", color: "var(--text-muted)", lineHeight: 1.5, margin: 0, fontWeight: 400 };
type Row = Booking & { calendarTitle: string };

export function CalendarBookingApp() {
  const [tab, setTab] = useState<"bookings" | "events">("bookings");
  const [cals, setCals] = useState<BookingCalendar[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [statuses, setStatuses] = useState<EventStatus[]>([]);
  const [stats, setStats] = useState({ upcoming: 0, pending: 0, total: 0 });
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([fetchJson("/api/booking/calendars"), fetchJson("/api/booking/bookings"), fetchJson("/api/booking/settings")]);
    if (a.ok) setCals(a.d.calendars);
    if (b.ok) { setRows(b.d.bookings); setStats(b.d.stats); }
    if (c.ok) setStatuses(c.d.settings.statuses);
    setLoaded(true);
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <>
      <div className="page-header animate-fade-up" style={{ display: "flex", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
        <Link
          href="/apps"
          aria-label="Back to Apps"
          title="Back to Apps"
          style={{
            width: "34px",
            height: "34px",
            borderRadius: "50%",
            background: "var(--bg-elevated)",
            border: "1px solid var(--border)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "var(--text-primary)",
            fontSize: "1rem",
            flexShrink: 0,
          }}
        >
          ←
        </Link>
        <div style={{ flex: 1, minWidth: 220 }}>
          <h1 className="page-title">Calendar Booking</h1>
          <p className="page-subtitle">Let clients book time with you. Share a link, they pick a slot, you both get the details.</p>
        </div>
        <Link href="/settings#calendar" className="btn-secondary" style={{ textDecoration: "none" }}>⚙ Calendar settings</Link>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: "0.75rem", marginBottom: "1rem" }}>
        {[["Upcoming", stats.upcoming], ["Waiting for approval", stats.pending], ["All bookings", stats.total], ["Event types", cals.length]].map(([k, v]) => (
          <div key={k} className="card" style={{ padding: "0.85rem 1rem" }}><div style={{ fontSize: "1.5rem", fontWeight: 800 }}>{v}</div><div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{k}</div></div>
        ))}
      </div>

      <div style={{ display: "flex", gap: "1.5rem", borderBottom: "1px solid var(--border)", marginBottom: "1rem" }} role="tablist">
        {([["bookings", "Bookings"], ["events", "Event types"]] as const).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} style={{ background: "none", border: 0, borderBottom: `2px solid ${tab === id ? "var(--accent)" : "transparent"}`, color: tab === id ? "var(--text-primary)" : "var(--text-muted)", fontWeight: 700, fontSize: "0.88rem", padding: "0.6rem 0.1rem", cursor: "pointer", fontFamily: "inherit" }}>{label}</button>
        ))}
      </div>

      {!loaded ? <p style={{ color: "var(--text-muted)" }}>Loading…</p> : tab === "bookings"
        ? <Bookings rows={rows} cals={cals} statuses={statuses} reload={load} goEvents={() => setTab("events")} />
        : <EventTypes cals={cals} reload={load} />}
    </>
  );
}

// ─── Bookings ────────────────────────────────────────────────────────────────

function Bookings({ rows, cals, statuses, reload, goEvents }: { rows: Row[]; cals: BookingCalendar[]; statuses: EventStatus[]; reload: () => Promise<void>; goEvents: () => void }) {
  const [filter, setFilter] = useState<"upcoming" | "pending" | "past" | "all">("upcoming");
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  const [now, setNow] = useState(0);
  useEffect(() => setNow(Date.now()), []);
  const tz = (b: Row) => cals.find((c) => c.id === b.calendarId)?.timezone ?? "UTC";

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return rows.filter((b) => {
      if (t && !`${b.name} ${b.email} ${b.phone} ${b.calendarTitle}`.toLowerCase().includes(t)) return false;
      if (filter === "pending") return b.status === "pending";
      if (filter === "upcoming") return b.startAt >= now && !FREEING.has(b.status);
      if (filter === "past") return b.startAt < now;
      return true;
    }).sort((a, b) => (filter === "upcoming" || filter === "pending" ? a.startAt - b.startAt : b.startAt - a.startAt));
  }, [rows, filter, q, now]);

  const setStatus = async (b: Row, status: string) => {
    setErr("");
    const r = await fetchJson(`/api/booking/bookings/${b.id}`, { method: "PATCH", body: JSON.stringify({ status }) });
    if (!r.ok) setErr(r.d.error ?? "Couldn't change the status.");
    await reload();
  };
  const remove = async (b: Row) => { if (!(await confirmDialog(`Delete the booking for ${b.name}? This can't be undone.`))) return; await fetchJson(`/api/booking/bookings/${b.id}`, { method: "DELETE" }); await reload(); };
  const nameOf = (id: string) => (id === CANCELLED ? "Cancelled" : statuses.find((s) => s.id === id)?.name ?? id);

  if (rows.length === 0) {
    return (
      <div className="card" style={{ textAlign: "center", padding: "2.5rem 1rem", display: "grid", gap: 10, justifyItems: "center" }}>
        <div style={{ fontSize: "2rem" }}>📅</div>
        <b>No bookings yet</b>
        <p style={hint}>{cals.length ? "Share one of your booking links and appointments will show up here." : "Create an event type first, then share its booking link."}</p>
        <button className="btn-primary" onClick={goEvents}>{cals.length ? "View booking links" : "+ Create an event type"}</button>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: "0.75rem" }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {(["upcoming", "pending", "past", "all"] as const).map((f) => <button key={f} className={filter === f ? "btn-primary" : "btn-secondary"} style={{ fontSize: "0.75rem", textTransform: "capitalize" }} onClick={() => setFilter(f)}>{f}</button>)}
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍  Search name, email…" aria-label="Search bookings" style={{ marginLeft: "auto", maxWidth: 260 }} />
      </div>
      {err && <div role="alert" style={{ color: "var(--red-400)", fontSize: "0.8rem" }}>{err}</div>}
      <div className="card" style={{ padding: 0, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8rem", minWidth: 720 }}>
          <thead><tr style={{ textAlign: "left", color: "var(--text-muted)", background: "var(--bg-surface)" }}>{["When", "Who", "Event", "Status", ""].map((h) => <th key={h} style={{ padding: "10px 12px", fontWeight: 700 }}>{h}</th>)}</tr></thead>
          <tbody>
            {shown.map((b) => (
              <tr key={b.id} style={{ borderTop: "1px solid var(--border)", opacity: FREEING.has(b.status) ? 0.6 : 1 }}>
                <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>{formatWhen(b.startAt, tz(b))}</td>
                <td style={{ padding: "10px 12px" }}><b>{b.name}</b><div style={{ color: "var(--text-muted)", fontSize: "0.72rem" }}>{b.email}{b.phone ? ` · ${b.phone}` : ""}</div>{b.notes && <div style={{ color: "var(--text-muted)", fontSize: "0.72rem", maxWidth: 260 }} title={b.notes}>“{b.notes.slice(0, 80)}{b.notes.length > 80 ? "…" : ""}”</div>}</td>
                <td style={{ padding: "10px 12px" }}>{b.calendarTitle}</td>
                <td style={{ padding: "10px 12px" }}>
                  <select className="input" aria-label={`Status for ${b.name}`} value={b.status} onChange={(e) => void setStatus(b, e.target.value)} style={{ padding: "0.3rem 0.5rem", fontSize: "0.78rem" }}>
                    {!statuses.some((s) => s.id === b.status) && b.status !== CANCELLED && <option value={b.status}>{nameOf(b.status)}</option>}
                    {statuses.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    <option value={CANCELLED}>Cancelled</option>
                  </select>
                </td>
                <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>
                  {b.status === "pending" && <button className="btn-secondary" style={{ fontSize: "0.72rem", marginRight: 6 }} onClick={() => void setStatus(b, "approved")}>Approve</button>}
                  <button className="btn-ghost" aria-label={`Delete booking for ${b.name}`} style={{ color: "var(--red-400)" }} onClick={() => void remove(b)}>🗑</button>
                </td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={5} style={{ padding: 16, color: "var(--text-muted)" }}>Nothing here.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Event types ─────────────────────────────────────────────────────────────

type Draft = Omit<BookingCalendar, "id" | "slug" | "createdAt" | "updatedAt"> & { id?: string };

function EventTypes({ cals, reload }: { cals: BookingCalendar[]; reload: () => Promise<void> }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState("");
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);

  const save = async () => {
    if (!draft) return;
    setErr("");
    const { id, ...body } = draft;
    const r = id
      ? await fetchJson(`/api/booking/calendars/${id}`, { method: "PATCH", body: JSON.stringify(body) })
      : await fetchJson("/api/booking/calendars", { method: "POST", body: JSON.stringify(body) });
    if (!r.ok) { setErr(r.d.error ?? "Couldn't save."); return; }
    setDraft(null); await reload();
  };
  const toggle = async (c: BookingCalendar) => { await fetchJson(`/api/booking/calendars/${c.id}`, { method: "PATCH", body: JSON.stringify({ active: !c.active }) }); await reload(); };
  const remove = async (c: BookingCalendar) => { if (!(await confirmDialog(`Delete “${c.title}” and all of its bookings? This can't be undone.`))) return; await fetchJson(`/api/booking/calendars/${c.id}`, { method: "DELETE" }); await reload(); };
  const copy = async (c: BookingCalendar) => { try { await navigator.clipboard.writeText(`${origin}/book/${c.slug}`); setCopied(c.id); window.setTimeout(() => setCopied(""), 1500); } catch { /* blocked */ } };
  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const setDay = (i: number, patch: Partial<DayHours>) => setDraft((d) => (d ? { ...d, hours: d.hours.map((h, j) => (j === i ? { ...h, ...patch } : h)) } : d));
  const num = (v: string) => (v === "" ? 0 : Number(v));

  return (
    <div style={{ display: "grid", gap: "0.9rem" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <p style={{ ...hint, flex: 1, minWidth: 200 }}>An event type is something people can book — like a “30-min intro call”. Each gets its own link.</p>
        <button className="btn-primary" onClick={() => { setErr(""); setDraft({ ...blankCalendar() }); }}>+ New event type</button>
      </div>

      {draft && (
        <div className="card" style={{ display: "grid", gap: 12 }}>
          <h3 style={{ margin: 0, fontSize: "0.95rem" }}>{draft.id ? "Edit event type" : "New event type"}</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10 }}>
            <label style={lbl}>Title<input className="input" value={draft.title} maxLength={120} placeholder="e.g. 30-min intro call" onChange={(e) => set({ title: e.target.value })} /></label>
            <label style={lbl}>Length<select className="input" value={draft.durationMin} onChange={(e) => set({ durationMin: Number(e.target.value), slotIntervalMin: Math.min(draft.slotIntervalMin, Number(e.target.value)) || draft.slotIntervalMin })}>{[15, 20, 30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} minutes</option>)}</select></label>
            <label style={lbl}>Where<select className="input" value={draft.location} onChange={(e) => set({ location: e.target.value as LocationKind })}>{LOCATIONS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select></label>
            <label style={lbl}>Details<input className="input" value={draft.locationDetail} maxLength={300} placeholder={LOCATIONS.find((l) => l.id === draft.location)?.placeholder} onChange={(e) => set({ locationDetail: e.target.value })} /></label>
            <label style={lbl}>Time zone<select className="input" value={draft.timezone} onChange={(e) => set({ timezone: e.target.value })}>{[...new Set([draft.timezone, ...COMMON_TIMEZONES])].map((z) => <option key={z}>{z}</option>)}</select></label>
          </div>
          <label style={lbl}>Description (shown on the booking page)<textarea className="input" rows={2} value={draft.description} maxLength={1000} onChange={(e) => set({ description: e.target.value })} /></label>

          <div style={{ display: "grid", gap: 6 }}>
            <b style={{ fontSize: "0.8rem" }}>Weekly hours</b>
            {draft.hours.map((h, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <label style={{ display: "flex", alignItems: "center", gap: 6, width: 70, fontSize: "0.82rem", fontWeight: 700 }}><input type="checkbox" checked={h.enabled} onChange={(e) => setDay(i, { enabled: e.target.checked })} /> {WEEKDAYS[i]}</label>
                {h.enabled ? (
                  <>
                    <input className="input" type="time" aria-label={`${WEEKDAYS[i]} opens`} value={h.start} onChange={(e) => setDay(i, { start: e.target.value })} style={{ width: 120 }} />
                    <span style={{ color: "var(--text-muted)" }}>to</span>
                    <input className="input" type="time" aria-label={`${WEEKDAYS[i]} closes`} value={h.end} onChange={(e) => setDay(i, { end: e.target.value })} style={{ width: 120 }} />
                  </>
                ) : <span style={{ ...hint }}>Unavailable</span>}
              </div>
            ))}
          </div>

          <details>
            <summary style={{ cursor: "pointer", fontSize: "0.8rem", fontWeight: 700 }}>More options</summary>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 10, marginTop: 10 }}>
              <label style={lbl}>Buffer before (min)<input className="input" type="number" min={0} max={240} value={draft.bufferBeforeMin} onChange={(e) => set({ bufferBeforeMin: num(e.target.value) })} /></label>
              <label style={lbl}>Buffer after (min)<input className="input" type="number" min={0} max={240} value={draft.bufferAfterMin} onChange={(e) => set({ bufferAfterMin: num(e.target.value) })} /></label>
              <label style={lbl}>Minimum notice (hours)<input className="input" type="number" min={0} value={draft.minNoticeHours} onChange={(e) => set({ minNoticeHours: num(e.target.value) })} /></label>
              <label style={lbl}>Book up to (days ahead)<input className="input" type="number" min={1} max={365} value={draft.maxDaysAhead} onChange={(e) => set({ maxDaysAhead: num(e.target.value) })} /></label>
              <label style={lbl}>Start times every (min)<input className="input" type="number" min={5} max={240} value={draft.slotIntervalMin} onChange={(e) => set({ slotIntervalMin: num(e.target.value) })} /></label>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, fontSize: "0.82rem", cursor: "pointer" }}><input type="checkbox" checked={draft.requireApproval} onChange={(e) => set({ requireApproval: e.target.checked })} /> I approve each booking first (it starts as “Pending Approval”)</label>
          </details>

          {err && <div role="alert" style={{ color: "var(--red-400)", fontSize: "0.8rem" }}>{err}</div>}
          <div style={{ display: "flex", gap: 8 }}><button className="btn-primary" onClick={() => void save()}>{draft.id ? "Save changes" : "Create event type"}</button><button className="btn-secondary" onClick={() => setDraft(null)}>Cancel</button></div>
        </div>
      )}

      {cals.length === 0 && !draft && <div className="card" style={{ textAlign: "center", padding: "2rem" }}><p style={hint}>No event types yet — create your first one.</p></div>}
      {cals.map((c) => (
        <div key={c.id} className="card" style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", opacity: c.active ? 1 : 0.6 }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            <div style={{ fontWeight: 700 }}>{c.title}{c.requireApproval && <span className="badge" style={{ marginLeft: 8, fontSize: "0.62rem" }}>needs approval</span>}{!c.active && <span className="badge" style={{ marginLeft: 8, fontSize: "0.62rem" }}>paused</span>}</div>
            <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>{c.durationMin} min · {LOCATIONS.find((l) => l.id === c.location)?.label} · {c.timezone}</div>
            <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", wordBreak: "break-all" }}>{origin}/book/{c.slug}</div>
          </div>
          <button className="btn-secondary" style={{ fontSize: "0.72rem" }} onClick={() => void copy(c)}>{copied === c.id ? "Copied ✓" : "Copy link"}</button>
          <a className="btn-secondary" style={{ fontSize: "0.72rem", textDecoration: "none" }} href={`/book/${c.slug}`} target="_blank" rel="noopener noreferrer">Open ↗</a>
          <button className="btn-secondary" style={{ fontSize: "0.72rem" }} onClick={() => { setErr(""); const { createdAt: _c, updatedAt: _u, slug: _s, ...rest } = c; void _c; void _u; void _s; setDraft(rest); }}>Edit</button>
          <button className="btn-secondary" style={{ fontSize: "0.72rem" }} onClick={() => void toggle(c)}>{c.active ? "Pause" : "Activate"}</button>
          <button className="btn-secondary" style={{ fontSize: "0.72rem", color: "var(--red-400)" }} onClick={() => void remove(c)}>Delete</button>
        </div>
      ))}
    </div>
  );
}
