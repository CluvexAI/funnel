// Offer dates: generate the "valid from" and the end date from a number of days, in Indian time (IST), and check a window. Pure and client-safe.
// An offer that "runs 4 days from 18 Nov" is valid from 18 Nov 00:00 and closes at midnight at the end of 21 Nov (22 Nov 00:00), which is what the page says:
// "Offer closes 21st Nov at midnight (IST)".

const IST_MS = 5.5 * 3_600_000;
const DAY = 86_400_000;

/** 00:00 IST of the day a moment falls in. */
export const istDayStart = (t: number): number => Math.floor((t + IST_MS) / DAY) * DAY - IST_MS;

export type StartFrom = "now" | "today" | "tomorrow";

/** A window of `days` whole days: from now (or from the start of today / tomorrow in IST), ending at midnight at the end of the last day. */
export function generateWindow(days: number, from: StartFrom = "today", now = Date.now()): { startsAt: number; endsAt: number } {
  const n = Math.min(365, Math.max(1, Math.round(Number(days)) || 1));
  const day0 = istDayStart(now);
  const startsAt = from === "now" ? now : from === "tomorrow" ? day0 + DAY : day0;
  // The last day is the n-th day counted from the day the offer starts, so "4 days from 18 Nov" ends at the end of 21 Nov.
  return { startsAt, endsAt: istDayStart(startsAt) + n * DAY };
}

/** Why a window cannot be used, in plain words, or "". */
export function windowProblem(startsAt: number, endsAt: number): string {
  if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt)) return "Choose both dates.";
  if (endsAt <= startsAt) return "The end date must be after the date the offer is valid from.";
  if (endsAt - startsAt > 366 * DAY) return "An offer can run for one year at most.";
  return "";
}

/** The number of days a window covers, counted by Indian calendar days (the last moment before the end belongs to the last day). */
export const windowDays = (startsAt: number, endsAt: number): number => Math.max(1, Math.floor((endsAt - 1 + IST_MS) / DAY) - Math.floor((startsAt + IST_MS) / DAY) + 1);

// ── Calendar helpers (Indian calendar days) ──────────────────────────────────

export interface Ymd { y: number; m: number; d: number } // m is 1..12

/** The Indian calendar day a moment falls in. */
export const ymdOf = (t: number): Ymd => { const x = new Date(t + IST_MS); return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate() }; };
/** 00:00 IST of a calendar day. */
export const startOfDay = ({ y, m, d }: Ymd): number => Date.UTC(y, m - 1, d) - IST_MS;
/** The moment an offer ending on this day closes: midnight at the end of the day. */
export const endOfDay = (day: Ymd): number => startOfDay(day) + DAY;
export const sameDay = (a: Ymd, b: Ymd): boolean => a.y === b.y && a.m === b.m && a.d === b.d;
/** -1, 0 or 1 */
export const cmpDay = (a: Ymd, b: Ymd): number => startOfDay(a) - startOfDay(b) < 0 ? -1 : sameDay(a, b) ? 0 : 1;

/** The six weeks (Monday first) shown for a month: each cell is a day and whether it belongs to the month. */
export function monthGrid(year: number, month: number): { day: Ymd; inMonth: boolean }[][] {
  const first = Date.UTC(year, month - 1, 1);
  const lead = (new Date(first).getUTCDay() + 6) % 7; // Monday = 0
  const weeks: { day: Ymd; inMonth: boolean }[][] = [];
  for (let w = 0; w < 6; w++) {
    const row: { day: Ymd; inMonth: boolean }[] = [];
    for (let i = 0; i < 7; i++) {
      const dt = new Date(first + (w * 7 + i - lead) * DAY);
      row.push({ day: { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() }, inMonth: dt.getUTCMonth() + 1 === month });
    }
    weeks.push(row);
  }
  return weeks;
}

export interface Pick { startsAt: number; endsAt: number; /** true after the first click of a pair: the next click is the end date. */ awaitEnd: boolean }

/** A click on a day. The first click sets the valid-from day (keeping its time of day); the second sets the end day. A second click before the start starts again from that day. */
export function pickDay(cur: Pick, day: Ymd): Pick {
  const startDay = ymdOf(cur.startsAt);
  if (!cur.awaitEnd || cmpDay(day, startDay) < 0) {
    const timeOfDay = cur.startsAt - startOfDay(startDay);
    return { startsAt: startOfDay(day) + timeOfDay, endsAt: endOfDay(day), awaitEnd: true };
  }
  return { startsAt: cur.startsAt, endsAt: endOfDay(day), awaitEnd: false };
}

/** The same start day at another time of day ("HH:MM", Indian time). */
export function withStartTime(startsAt: number, hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return startsAt;
  return startOfDay(ymdOf(startsAt)) + (Number(m[1]) * 60 + Number(m[2])) * 60_000;
}
export const startTimeOf = (startsAt: number): string => { const mins = Math.round((startsAt - startOfDay(ymdOf(startsAt))) / 60_000); return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`; };
