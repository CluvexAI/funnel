"use client";

// A calendar to choose the offer's valid-from date and end date (Indian calendar days). Click a day for the start, then a day for the end; the days in between
// are highlighted. The offer opens at the start time on the first day (00:00 unless you change it) and closes at midnight at the end of the last day.

import { useMemo, useState } from "react";
import { cmpDay, monthGrid, pickDay, sameDay, startOfDay, startTimeOf, withStartTime, ymdOf, type Pick, type Ymd } from "@/lib/offers/dates";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEK = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const label = (d: Ymd) => `${DOW[new Date(Date.UTC(d.y, d.m - 1, d.d)).getUTCDay()]}, ${d.d} ${MONTHS[d.m - 1].slice(0, 3)} ${d.y}`;

export function DateRangeCalendar({ startsAt, endsAt, onChange }: { startsAt: number; endsAt: number; onChange: (v: { startsAt: number; endsAt: number }) => void }) {
  const start = ymdOf(startsAt);
  const end = ymdOf(endsAt - 1);
  const [view, setView] = useState({ y: start.y, m: start.m });
  const [awaitEnd, setAwaitEnd] = useState(false);
  const today = useMemo(() => ymdOf(Date.now()), []);
  const grid = useMemo(() => monthGrid(view.y, view.m), [view]);
  const days = Math.round((startOfDay(end) - startOfDay(start)) / 86_400_000) + 1;

  const move = (by: number) => setView((v) => { const t = v.y * 12 + (v.m - 1) + by; return { y: Math.floor(t / 12), m: (t % 12) + 1 }; });
  const click = (day: Ymd) => {
    const next = pickDay({ startsAt, endsAt, awaitEnd } as Pick, day);
    setAwaitEnd(next.awaitEnd);
    onChange({ startsAt: next.startsAt, endsAt: next.endsAt });
  };

  const chip = (active: boolean): React.CSSProperties => ({ flex: 1, minWidth: 150, border: `1px solid ${active ? "var(--accent)" : "var(--border)"}`, borderRadius: 10, padding: "8px 10px", background: "var(--bg-elevated, transparent)" });

  return (
    <div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        <div style={chip(!awaitEnd)}>
          <div style={{ fontSize: "0.66rem", fontWeight: 700, color: "var(--text-muted)" }}>OFFER VALID FROM</div>
          <div data-testid="start-label" style={{ fontSize: "0.86rem", fontWeight: 700 }}>{label(start)}</div>
        </div>
        <div style={chip(awaitEnd)}>
          <div style={{ fontSize: "0.66rem", fontWeight: 700, color: "var(--text-muted)" }}>END DATE</div>
          <div data-testid="end-label" style={{ fontSize: "0.86rem", fontWeight: 700 }}>{label(end)}</div>
        </div>
      </div>
      <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginBottom: 6 }}>{awaitEnd ? "Now click the end date." : "Click a day to start a new range, then click the end date."} {days} day{days === 1 ? "" : "s"} selected.</div>

      <div style={{ border: "1px solid var(--border)", borderRadius: 12, padding: 10 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
          <button type="button" className="btn-secondary" aria-label="Previous month" onClick={() => move(-1)} style={{ padding: "2px 10px" }}>‹</button>
          <b style={{ fontSize: "0.9rem" }}>{MONTHS[view.m - 1]} {view.y}</b>
          <button type="button" className="btn-secondary" aria-label="Next month" onClick={() => move(1)} style={{ padding: "2px 10px" }}>›</button>
        </div>
        <div role="grid" aria-label={`${MONTHS[view.m - 1]} ${view.y}`} style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2, textAlign: "center" }}>
          {WEEK.map((w) => <div key={w} role="columnheader" style={{ fontSize: "0.66rem", color: "var(--text-muted)", padding: "4px 0" }}>{w}</div>)}
          {grid.flat().map(({ day, inMonth }) => {
            const isStart = sameDay(day, start), isEnd = sameDay(day, end);
            const inRange = cmpDay(day, start) >= 0 && cmpDay(day, end) <= 0;
            const edge = isStart || isEnd;
            return (
              <button
                key={`${day.y}-${day.m}-${day.d}`} type="button" role="gridcell"
                aria-label={label(day)} aria-pressed={edge} data-day={`${day.y}-${String(day.m).padStart(2, "0")}-${String(day.d).padStart(2, "0")}`}
                onClick={() => click(day)}
                style={{
                  height: 34, border: sameDay(day, today) && !edge ? "1px solid var(--accent)" : "1px solid transparent", cursor: "pointer", fontSize: "0.82rem",
                  borderRadius: edge ? 8 : inRange ? 0 : 8,
                  background: edge ? "var(--accent)" : inRange ? "color-mix(in srgb, var(--accent) 22%, transparent)" : "transparent",
                  color: edge ? "var(--on-accent, #fff)" : inMonth ? "var(--text-primary)" : "var(--text-muted)", fontWeight: edge ? 800 : 500, opacity: inMonth ? 1 : 0.5,
                }}
              >{day.d}</button>
            );
          })}
        </div>
      </div>

      <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, fontSize: "0.78rem", fontWeight: 600 }}>
        Opens at
        <input className="input" type="time" aria-label="Start time" value={startTimeOf(startsAt)} onChange={(e) => onChange({ startsAt: withStartTime(startsAt, e.target.value), endsAt })} style={{ width: 120, fontSize: "0.8rem" }} />
        <span style={{ fontWeight: 400, color: "var(--text-muted)", fontSize: "0.72rem" }}>on the first day. It closes at midnight at the end of the end date.</span>
      </label>
    </div>
  );
}
