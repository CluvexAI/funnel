"use client";

// "New schedule": a name, a time zone from a drop-down, and for each weekday whether the campaign may run and between which times.
// A campaign that uses the schedule sends emails and creates LinkedIn to-dos only inside it, in that time zone.

import { useEffect, useMemo, useState } from "react";
import { DAY_NAMES, TIME_OPTIONS, defaultDays, timeLabel, timezoneList } from "@/lib/outreach/schedule";
import type { Schedule, ScheduleDay } from "@/lib/outreach/model";
import { hint, lab, row, type Act } from "./api";

const overlay: React.CSSProperties = { position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", zIndex: 120, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 };
const sheet: React.CSSProperties = { background: "var(--bg-panel, #fff)", color: "var(--text-primary)", border: "1px solid var(--border)", borderRadius: 14, width: "min(480px, 100%)", maxHeight: "94vh", overflowY: "auto", boxShadow: "0 20px 60px rgba(0,0,0,.45)", padding: 22 };

export function ScheduleDialog({ act, initial, onClose }: { act: Act; initial?: Schedule | null; onClose: (saved?: Schedule) => void }) {
  const [name, setName] = useState(initial?.name ?? "New schedule");
  const [timezone, setTimezone] = useState(initial?.timezone ?? "");
  const [days, setDays] = useState<ScheduleDay[]>(initial?.days ?? defaultDays());
  const [zones, setZones] = useState<ReturnType<typeof timezoneList>>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  // The zone list and the browser's own zone are read after mount, so the first render is the same on the server and in the browser.
  useEffect(() => {
    setZones(timezoneList());
    if (!initial) { try { setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"); } catch { setTimezone("UTC"); } }
  }, [initial]);
  const options = useMemo(() => (zones.some((z) => z.id === timezone) || !timezone ? zones : [{ id: timezone, label: timezone, offset: 0 }, ...zones]), [zones, timezone]);

  const set = (i: number, patch: Partial<ScheduleDay>) => setDays(days.map((d, k) => (k === i ? { ...d, ...patch } : d)));

  async function save() {
    setBusy(true); setErr("");
    const r = await act({ action: "saveSchedule", id: initial?.id, name, timezone, days });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    onClose(r.data.schedule as unknown as Schedule);
  }

  const timeSelect = (label: string, value: number, onChange: (v: number) => void, disabled: boolean, end?: boolean) => (
    <select className="input" aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} style={{ width: 128, opacity: disabled ? 0.45 : 1 }}>
      {TIME_OPTIONS.filter((m) => (end ? m > 0 : m < 1440)).map((m) => <option key={m} value={m}>{timeLabel(m)}</option>)}
    </select>
  );

  return (
    <div style={overlay} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label={initial ? "Edit schedule" : "New schedule"} style={sheet}>
        <div style={{ ...row, justifyContent: "space-between", flexWrap: "nowrap", marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: "1.3rem", fontWeight: 500 }}>{initial ? "Edit schedule" : "New schedule"}</h2>
          <button className="btn btn-ghost" aria-label="Close" onClick={() => onClose()} style={{ fontSize: "1.2rem", padding: "0 8px" }}>×</button>
        </div>
        <label style={{ display: "block", marginBottom: 14 }}>
          <span style={lab}>Schedule name</span>
          <input className="input" aria-label="Schedule name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} style={{ width: "100%", boxSizing: "border-box" }} />
        </label>
        <label style={{ display: "block", marginBottom: 16 }}>
          <span style={lab}>Time zone</span>
          <select className="input" aria-label="Time zone" value={timezone} onChange={(e) => setTimezone(e.target.value)} style={{ width: "100%" }}>
            {!timezone ? <option value="">Loading time zones…</option> : null}
            {options.map((z) => <option key={z.id} value={z.id}>{z.label}</option>)}
          </select>
        </label>
        <div style={{ display: "grid", gap: 10 }}>
          {DAY_NAMES.map((day, i) => {
            const d = days[i];
            return (
              <div key={day} style={{ display: "flex", alignItems: "center", gap: 10, justifyContent: "space-between" }}>
                <label style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 130, fontSize: "0.95rem" }}>
                  <input type="checkbox" checked={d.enabled} onChange={(e) => set(i, { enabled: e.target.checked })} style={{ width: 17, height: 17 }} /> {day}
                </label>
                <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {timeSelect(`${day} start`, d.start, (v) => set(i, { start: v, end: Math.max(d.end, v + 30) > 1440 ? 1440 : Math.max(d.end, v + 30) }), !d.enabled)}
                  <span aria-hidden style={{ opacity: 0.5 }}>—</span>
                  {timeSelect(`${day} end`, d.end, (v) => set(i, { end: v }), !d.enabled, true)}
                </span>
              </div>
            );
          })}
        </div>
        {err ? <p role="alert" style={{ ...hint, color: "#EF4444", marginTop: 12 }}>{err}</p> : null}
        <div style={{ ...row, justifyContent: "flex-end", marginTop: 18 }}>
          <button className="btn btn-secondary" onClick={() => onClose()}>Cancel</button>
          <button className="btn btn-primary" disabled={busy || !timezone || !name.trim()} onClick={save} style={{ minWidth: 110 }}>Save</button>
        </div>
      </div>
    </div>
  );
}
