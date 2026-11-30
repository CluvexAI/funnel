"use client";

// Public booking page — /book/[slug]: pick a day, pick a time, enter your details.

import { Suspense, useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { LOCATIONS, WEEKDAYS, dateInTz, formatTime, formatWhen, locationText, type PublicCalendar } from "@/lib/booking/shared";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
type Result = { startAt: number; pending: boolean; icsUrl: string; googleUrl: string };

function addMonth(m: string, delta: number): string {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function BookContent() {
  const params = useParams();
  const slug = typeof params?.slug === "string" ? params.slug : "";

  const [cal, setCal] = useState<PublicCalendar | null>(null);
  const [error, setError] = useState("");
  const [startMonth, setStartMonth] = useState("");
  const [lastMonth, setLastMonth] = useState("");
  const [month, setMonth] = useState("");
  const [days, setDays] = useState<Record<string, number>>({});
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState<number[]>([]);
  const [slot, setSlot] = useState<number | null>(null);
  const [form, setForm] = useState({ name: "", email: "", phone: "", notes: "" });
  const [formErr, setFormErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Result | null>(null);
  const [myTz, setMyTz] = useState("");

  useEffect(() => { try { setMyTz(Intl.DateTimeFormat().resolvedOptions().timeZone); } catch { /* ignore */ } }, []);

  useEffect(() => {
    if (!slug) return;
    let off = false;
    fetch(`/api/book/${encodeURIComponent(slug)}`, { cache: "no-store" }).then((r) => r.json()).then((d) => {
      if (off) return;
      if (!d.ok) { setError(d.error ?? "This booking page isn't available."); return; }
      const c: PublicCalendar = d.calendar;
      const m = dateInTz(d.now, c.timezone).slice(0, 7);
      setCal(c); setStartMonth(m); setMonth(m); setLastMonth(dateInTz(d.now + c.maxDaysAhead * 86_400_000, c.timezone).slice(0, 7));
    }).catch(() => { if (!off) setError("Something went wrong loading this page."); });
    return () => { off = true; };
  }, [slug]);

  const loadDays = useCallback(async (m: string) => {
    const r = await fetch(`/api/book/${encodeURIComponent(slug)}?month=${m}`, { cache: "no-store" }).then((x) => x.json()).catch(() => null);
    if (r?.ok) setDays(r.days);
  }, [slug]);
  useEffect(() => { if (month) void loadDays(month); }, [month, loadDays]);

  const loadSlots = useCallback(async (d: string) => {
    const r = await fetch(`/api/book/${encodeURIComponent(slug)}?date=${d}`, { cache: "no-store" }).then((x) => x.json()).catch(() => null);
    setSlots(r?.ok ? r.slots : []);
  }, [slug]);

  const pickDate = (d: string) => { setDate(d); setSlot(null); setFormErr(""); void loadSlots(d); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (slot === null) return;
    setBusy(true); setFormErr("");
    const res = await fetch(`/api/book/${encodeURIComponent(slug)}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...form, startAt: slot }) });
    const d = await res.json().catch(() => ({}));
    if (res.ok && d.ok) { setDone({ startAt: d.booking.startAt, pending: d.pending, icsUrl: d.icsUrl, googleUrl: d.googleUrl }); }
    else {
      setFormErr(d.error ?? "Couldn't book that time.");
      if (res.status === 409) { setSlot(null); void loadSlots(date); void loadDays(month); } // somebody else took it — refresh the list
    }
    setBusy(false);
  };

  const shell = (children: React.ReactNode, wide = false) => (
    <div style={{ minHeight: "100vh", background: "radial-gradient(circle at 50% -10%,#1b1440,#07060f 60%)", color: "#f3f2ff", display: "grid", placeItems: "center", padding: 16, fontFamily: "system-ui,-apple-system,Segoe UI,Roboto,sans-serif" }}>
      <div style={{ width: "100%", maxWidth: wide ? 900 : 460, background: "#0e0d1a", border: "1px solid rgba(255,255,255,.1)", borderRadius: 20, boxShadow: "0 24px 70px rgba(0,0,0,.5)", overflow: "hidden" }}>{children}</div>
    </div>
  );

  if (error) return shell(<div style={{ padding: 26, textAlign: "center" }}><h1 style={{ fontSize: 20, margin: "0 0 6px" }}>Booking unavailable</h1><p style={{ color: "#9ca3af", margin: 0 }}>{error}</p></div>);
  if (!cal) return shell(<p style={{ padding: 26, color: "#9ca3af", textAlign: "center", margin: 0 }}>Loading…</p>);

  if (done) {
    const showMine = myTz && myTz !== cal.timezone;
    return shell(
      <div style={{ padding: 26, textAlign: "center", display: "grid", gap: 10 }}>
        <div style={{ width: 56, height: 56, borderRadius: "50%", background: done.pending ? "rgba(245,158,11,.15)" : "rgba(34,197,94,.15)", color: done.pending ? "#fbbf24" : "#4ade80", display: "grid", placeItems: "center", margin: "0 auto", fontSize: 26 }}>{done.pending ? "⏳" : "✓"}</div>
        <h1 style={{ fontSize: 21, margin: 0 }}>{done.pending ? "Request sent" : "You're booked!"}</h1>
        <p style={{ color: "#c9c8e0", margin: 0 }}>{done.pending ? "You'll hear back once your request is approved." : "A confirmation is on its way to your email."}</p>
        <div style={{ background: "#161527", borderRadius: 12, padding: 14, textAlign: "left", fontSize: 14, display: "grid", gap: 4 }}>
          <b>{cal.title}</b>
          <span>📅 {formatWhen(done.startAt, cal.timezone)} <span style={{ color: "#8b8aa5" }}>({cal.timezone})</span></span>
          {showMine && <span style={{ color: "#a9a8c4" }}>Your time: {formatWhen(done.startAt, myTz)}</span>}
          <span>📍 {locationText(cal) || "—"}</span>
        </div>
        <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
          <a href={done.googleUrl} target="_blank" rel="noopener noreferrer" style={btnGhost}>Add to Google Calendar</a>
          <a href={done.icsUrl} style={btnGhost}>Download .ics</a>
        </div>
      </div>,
    );
  }

  const [y, mo] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, mo - 1, 1)).getUTCDay();
  const count = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: count }, (_, i) => i + 1)];
  const ds = (d: number) => `${month}-${String(d).padStart(2, "0")}`;
  const showMine = myTz && myTz !== cal.timezone;

  return shell(
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr)" }} className="bk-grid">
      <style>{`.bk-grid{grid-template-columns:minmax(0,300px) minmax(0,1fr)!important}.bk-side{border-right:1px solid rgba(255,255,255,.08)}@media(max-width:760px){.bk-grid{grid-template-columns:minmax(0,1fr)!important}.bk-side{border-right:0;border-bottom:1px solid rgba(255,255,255,.08)}}`}</style>
      <aside className="bk-side" style={{ padding: 24, display: "grid", gap: 8, alignContent: "start" }}>
        <div style={{ fontSize: 11, letterSpacing: ".08em", textTransform: "uppercase", color: "#34d399", fontWeight: 800 }}>Book a time</div>
        <h1 style={{ fontSize: 22, margin: 0 }}>{cal.title}</h1>
        <div style={{ color: "#a9a8c4", fontSize: 14 }}>⏱ {cal.durationMin} minutes</div>
        <div style={{ color: "#a9a8c4", fontSize: 14 }}>📍 {locationText(cal) || LOCATIONS.find((l) => l.id === cal.location)?.label}</div>
        {cal.requireApproval && <div style={{ color: "#fbbf24", fontSize: 13 }}>Bookings are confirmed after approval.</div>}
        {cal.description && <p style={{ margin: "6px 0 0", color: "#a9a8c4", fontSize: 14, lineHeight: 1.55, whiteSpace: "pre-wrap" }}>{cal.description}</p>}
        <div style={{ color: "#6b6a85", fontSize: 12, marginTop: 6 }}>Times shown in {cal.timezone}{showMine ? ` · you're in ${myTz}` : ""}</div>
      </aside>

      <section style={{ padding: 24, display: "grid", gap: 14, alignContent: "start" }}>
        {slot === null ? (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <button type="button" aria-label="Previous month" disabled={month <= startMonth} onClick={() => { setMonth(addMonth(month, -1)); setDate(""); setSlots([]); }} style={navBtn}>‹</button>
              <b style={{ flex: 1, textAlign: "center" }}>{MONTHS[mo - 1]} {y}</b>
              <button type="button" aria-label="Next month" disabled={month >= lastMonth} onClick={() => { setMonth(addMonth(month, 1)); setDate(""); setSlots([]); }} style={navBtn}>›</button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 4, textAlign: "center", fontSize: 12, color: "#8b8aa5" }}>{WEEKDAYS.map((w) => <span key={w}>{w}</span>)}</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 4 }}>
              {cells.map((d, i) => d === null ? <span key={`b${i}`} /> : (
                <button key={d} type="button" disabled={!days[ds(d)]} aria-label={`${ds(d)}${days[ds(d)] ? `, ${days[ds(d)]} times available` : ", unavailable"}`} aria-pressed={date === ds(d)} onClick={() => pickDate(ds(d))}
                  style={{ aspectRatio: "1", borderRadius: 10, border: date === ds(d) ? "1px solid #10b981" : "1px solid transparent", background: date === ds(d) ? "#10b981" : days[ds(d)] ? "rgba(16,185,129,.14)" : "transparent", color: date === ds(d) ? "#fff" : days[ds(d)] ? "#6ee7b7" : "#4b4a66", fontWeight: 700, cursor: days[ds(d)] ? "pointer" : "default", fontFamily: "inherit", fontSize: 14 }}>{d}</button>
              ))}
            </div>
            {date && (
              <div style={{ display: "grid", gap: 8 }}>
                <b style={{ fontSize: 14 }}>{new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10))))}</b>
                {slots.length === 0 ? <p style={{ color: "#9ca3af", margin: 0, fontSize: 13 }}>No times left that day.</p> : (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(110px,1fr))", gap: 6, maxHeight: 260, overflow: "auto" }}>
                    {slots.map((s) => <button key={s} type="button" onClick={() => setSlot(s)} style={{ padding: "10px 6px", borderRadius: 10, border: "1px solid rgba(16,185,129,.4)", background: "transparent", color: "#6ee7b7", fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>{formatTime(s, cal.timezone)}</button>)}
                  </div>
                )}
              </div>
            )}
            {formErr && <div role="alert" style={{ color: "#fca5a5", fontSize: 13 }}>{formErr}</div>}
          </>
        ) : (
          <form onSubmit={submit} style={{ display: "grid", gap: 10 }}>
            <button type="button" onClick={() => setSlot(null)} style={{ ...btnGhost, justifySelf: "start", padding: "6px 10px" }}>← Back</button>
            <div style={{ background: "#161527", borderRadius: 12, padding: 12, fontSize: 14 }}><b>{formatWhen(slot, cal.timezone)}</b>{showMine && <div style={{ color: "#a9a8c4", fontSize: 12 }}>Your time: {formatWhen(slot, myTz)}</div>}</div>
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Your name" aria-label="Your name" autoComplete="name" style={field} />
            <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Your email" aria-label="Your email" autoComplete="email" style={field} />
            <input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Phone (optional)" aria-label="Phone" autoComplete="tel" style={field} />
            <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Anything we should know? (optional)" aria-label="Notes" rows={3} maxLength={1000} style={{ ...field, resize: "vertical" }} />
            {formErr && <div role="alert" style={{ color: "#fca5a5", fontSize: 13 }}>{formErr}</div>}
            <button type="submit" disabled={busy} style={{ background: "linear-gradient(135deg,#10b981,#059669)", color: "#fff", border: 0, borderRadius: 12, padding: 13, fontWeight: 800, fontSize: 15, cursor: busy ? "wait" : "pointer", opacity: busy ? 0.65 : 1, fontFamily: "inherit" }}>{busy ? "Booking…" : cal.requireApproval ? "Request this time" : "Confirm booking"}</button>
          </form>
        )}
      </section>
    </div>,
    true,
  );
}

const field: React.CSSProperties = { background: "#161527", color: "#fff", border: "1px solid rgba(255,255,255,.1)", borderRadius: 10, padding: "12px 13px", fontSize: 15, outline: "none", fontFamily: "inherit" };
const btnGhost: React.CSSProperties = { background: "transparent", color: "#6ee7b7", border: "1px solid rgba(16,185,129,.4)", borderRadius: 10, padding: "9px 14px", fontWeight: 700, fontSize: 13, textDecoration: "none", cursor: "pointer", fontFamily: "inherit" };
const navBtn: React.CSSProperties = { background: "#161527", color: "#fff", border: "1px solid rgba(255,255,255,.1)", borderRadius: 8, width: 32, height: 32, cursor: "pointer", fontSize: 18, fontFamily: "inherit" };

export default function BookPage() {
  return <Suspense fallback={<div style={{ minHeight: "100vh", background: "#07060f" }} />}><BookContent /></Suspense>;
}
