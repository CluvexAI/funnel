// Statistics for a chosen period (today, this week, this month, or custom dates), computed from the deals. Pure: no storage, no clock of its own.
// Dates are the viewer's local calendar days.
import type { Deal } from "./model";

export type PeriodKind = "today" | "week" | "month" | "custom";
export interface Range { from: number; to: number } // [from, to): to is exclusive

const startOfDay = (t: number): number => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const addDays = (t: number, n: number): number => { const d = new Date(t); d.setDate(d.getDate() + n); return d.getTime(); };

/** Today; this week (Monday to Sunday); this month; or custom first/last days (inclusive, local dates like "2026-11-01"). */
export function periodRange(kind: PeriodKind, now: number, custom?: { from?: string; to?: string }): Range {
  const today = startOfDay(now);
  if (kind === "today") return { from: today, to: addDays(today, 1) };
  if (kind === "week") { const monday = addDays(today, -((new Date(today).getDay() + 6) % 7)); return { from: monday, to: addDays(monday, 7) }; }
  if (kind === "month") { const d = new Date(today); return { from: new Date(d.getFullYear(), d.getMonth(), 1).getTime(), to: new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime() }; }
  const parse = (v?: string): number | null => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v ?? ""); return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : null; };
  const from = parse(custom?.from) ?? today, last = parse(custom?.to) ?? from;
  return { from: Math.min(from, last), to: addDays(Math.max(from, last), 1) };
}

const inside = (t: number, r: Range) => t >= r.from && t < r.to;
/** A deal's closing time. Deals closed before the time was recorded fall back to their last update. */
export const closedAt = (d: Deal): number => d.closedAt ?? d.updatedAt;

export interface PeriodStats {
  created: number;
  won: number; wonValue: number; averageWon: number;
  lost: number;
  winRate: number | null;
  lossReasons: { reason: string; count: number }[];
  wonByPerson: { id: string; won: number; value: number }[];
}

export function periodStats(deals: Deal[], r: Range): PeriodStats {
  const won = deals.filter((d) => d.stage === "won" && inside(closedAt(d), r));
  const lost = deals.filter((d) => d.stage === "lost" && inside(closedAt(d), r));
  const reasons = new Map<string, number>();
  for (const d of lost) { const k = d.lossReason?.trim() || "No reason given"; reasons.set(k, (reasons.get(k) ?? 0) + 1); }
  const byPerson = new Map<string, { won: number; value: number }>();
  for (const d of won) { const k = d.responsibleId ?? ""; const cur = byPerson.get(k) ?? { won: 0, value: 0 }; cur.won++; cur.value += d.value; byPerson.set(k, cur); }
  const value = won.reduce((n, d) => n + d.value, 0);
  const closed = won.length + lost.length;
  return {
    created: deals.filter((d) => inside(d.createdAt, r)).length,
    won: won.length, wonValue: value, averageWon: won.length ? Math.round(value / won.length) : 0,
    lost: lost.length, winRate: closed ? Math.round((won.length / closed) * 100) : null,
    lossReasons: [...reasons].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)),
    wonByPerson: [...byPerson].map(([id, v]) => ({ id, ...v })).sort((a, b) => b.value - a.value),
  };
}
