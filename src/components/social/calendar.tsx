"use client";

// Social Media app > Planner > Calendar: a month grid of the brand's posts. A post opens in the composer; an empty day starts a new post.

import { useCallback, useEffect, useState } from "react";
import type { SocialPost } from "@/lib/social/shared";
import { api } from "./api";
import { useSocial } from "./context";
import { STATUS_LABEL, card, muted } from "./ui";

const STATUS_COLOR: Record<SocialPost["status"], string> = { draft: "#94A3B8", pending_approval: "#EAB308", scheduled: "#38BDF8", publishing: "#A78BFA", published: "#22C55E", failed: "#EF4444", cancelled: "#64748B" };
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** The days shown for a month: whole weeks, Monday first. */
export function monthGrid(year: number, month: number): Date[] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const cells = Math.ceil((lead + days) / 7) * 7;
  return Array.from({ length: cells }, (_, i) => new Date(year, month, 1 - lead + i));
}

const key = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

export function CalendarView() {
  const { brand, openComposer, postsVersion } = useSocial();
  const [mounted, setMounted] = useState(false);
  const [cursor, setCursor] = useState({ y: 2026, m: 0 });
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [error, setError] = useState("");

  // The month shown first comes from the clock, so it is set after mount (the server render must not depend on it).
  useEffect(() => { const n = new Date(); setCursor({ y: n.getFullYear(), m: n.getMonth() }); setMounted(true); }, []);

  const load = useCallback(async () => {
    if (!brand || !mounted) return;
    const days = monthGrid(cursor.y, cursor.m);
    const sp = new URLSearchParams({ from: String(days[0].getTime()), to: String(days[days.length - 1].getTime() + 86_399_000) });
    const r = await api.postsAll(brand.id, sp);
    if (r.ok) { setPosts(r.data.items); setError(""); } else setError(r.error);
  }, [brand, mounted, cursor]);

  useEffect(() => { void load(); }, [load, postsVersion]);

  const days = monthGrid(cursor.y, cursor.m);
  const byDay = new Map<string, SocialPost[]>();
  for (const p of posts) {
    const t = p.publishedAt ?? p.scheduledAt ?? p.createdAt;
    const k = key(new Date(t));
    byDay.set(k, [...(byDay.get(k) ?? []), p].sort((a, b) => (a.scheduledAt ?? a.createdAt) - (b.scheduledAt ?? b.createdAt)));
  }
  const move = (n: number) => setCursor((c) => { const d = new Date(c.y, c.m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
  const title = new Date(cursor.y, cursor.m, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const today = mounted ? key(new Date()) : "";

  return (
    <div style={{ ...card, padding: "0.8rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 8, flexWrap: "wrap" }}>
        <b style={{ fontSize: "1rem" }} aria-live="polite">{title}</b>
        <div style={{ display: "flex", gap: 6 }}>
          <button type="button" className="btn-secondary" aria-label="Previous month" onClick={() => move(-1)}>‹</button>
          <button type="button" className="btn-secondary" onClick={() => { const n = new Date(); setCursor({ y: n.getFullYear(), m: n.getMonth() }); }}>Today</button>
          <button type="button" className="btn-secondary" aria-label="Next month" onClick={() => move(1)}>›</button>
        </div>
      </div>
      {error ? <p role="alert" style={{ color: "#EF4444", margin: "0 0 8px" }}>{error}</p> : null}
      <div style={{ overflowX: "auto" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(110px, 1fr))", gap: 1, background: "var(--border)", border: "1px solid var(--border)", borderRadius: 10, overflow: "hidden", minWidth: 770 }}>
          {WEEKDAYS.map((d) => <div key={d} style={{ background: "var(--bg-panel)", padding: "6px 8px", ...muted, fontWeight: 600 }}>{d}</div>)}
          {days.map((d) => {
            const list = byDay.get(key(d)) ?? [];
            const inMonth = d.getMonth() === cursor.m;
            return (
              <div key={key(d)} onClick={() => { if (!list.length) openComposer(null); }} style={{ background: "var(--bg-panel)", minHeight: 96, padding: 6, opacity: inMonth ? 1 : 0.45, cursor: list.length ? "default" : "pointer" }}>
                <div style={{ fontSize: "0.76rem", fontWeight: key(d) === today ? 700 : 500, color: key(d) === today ? "var(--accent)" : "var(--text-muted)", marginBottom: 4 }}>{d.getDate()}</div>
                <div style={{ display: "grid", gap: 3 }}>
                  {list.slice(0, 3).map((p) => (
                    <button key={p.id} type="button" title={`${STATUS_LABEL[p.status]}: ${p.caption}`} onClick={(e) => { e.stopPropagation(); if (p.status !== "published" && p.status !== "publishing") openComposer(p); }}
                      style={{ textAlign: "left", fontSize: "0.72rem", padding: "2px 6px", borderRadius: 6, border: "none", cursor: "pointer", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--text-primary)", background: `color-mix(in srgb, ${STATUS_COLOR[p.status]} 22%, transparent)`, borderLeft: `3px solid ${STATUS_COLOR[p.status]}` }}>
                      {p.caption || "(media)"}
                    </button>
                  ))}
                  {list.length > 3 ? <span style={{ ...muted, fontSize: "0.7rem" }}>+{list.length - 3} more</span> : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
