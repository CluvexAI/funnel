// Campaign schedules, like Snov.io's "New schedule": a name, a time zone, and for each weekday whether the campaign may run and between which times.
// A campaign that uses a schedule sends emails and creates LinkedIn to-dos only inside it, in that time zone (daylight saving included, because the
// zone is a real one such as Asia/Kolkata, not a fixed offset). Pure: safe to import from browser code.

import type { Schedule, ScheduleDay } from "./model";

/** Monday first, as in the dialog. */
export const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export const STEP_MIN = 30; // times are chosen in half hours
export const DEFAULT_START = 9 * 60;
export const DEFAULT_END = 18 * 60;

export const defaultDays = (): ScheduleDay[] => DAY_NAMES.map((_, i) => ({ enabled: i < 5, start: DEFAULT_START, end: DEFAULT_END }));

export function validTimezone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz || tz.length > 60) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}

/** "9:00 AM", and 1440 as "12:00 AM (end of day)". */
export function timeLabel(min: number): string {
  if (min >= 1440) return "12:00 AM (end of day)";
  const h = Math.floor(min / 60), m = min % 60;
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
export const TIME_OPTIONS: number[] = Array.from({ length: 24 * 60 / STEP_MIN + 1 }, (_, i) => i * STEP_MIN);

/** The schedule as typed in the dialog, cleaned: a name, a real time zone, seven days with start and end on the half hour, and at least one day on. */
export function cleanSchedule(raw: unknown): { ok: true; name: string; timezone: string; days: ScheduleDay[] } | { ok: false; error: string } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const name = (typeof r.name === "string" ? r.name : "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!name) return { ok: false, error: "Give the schedule a name." };
  if (!validTimezone(r.timezone)) return { ok: false, error: "Choose a time zone from the list." };
  const given = Array.isArray(r.days) ? r.days : [];
  const days: ScheduleDay[] = [];
  for (let i = 0; i < 7; i++) {
    const d = (given[i] && typeof given[i] === "object" ? given[i] : {}) as Record<string, unknown>;
    const enabled = d.enabled === true;
    const round = (v: unknown, fallback: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(1440, Math.max(0, Math.round(n / STEP_MIN) * STEP_MIN)) : fallback; };
    const start = round(d.start, DEFAULT_START), end = round(d.end, DEFAULT_END);
    if (enabled && end <= start) return { ok: false, error: `${DAY_NAMES[i]}: the end time must be after the start time.` };
    days.push({ enabled, start, end });
  }
  if (!days.some((d) => d.enabled)) return { ok: false, error: "Turn on at least one day." };
  return { ok: true, name, timezone: r.timezone as string, days };
}

// ── Evaluation ───────────────────────────────────────────────────────────────

const partsFmt = new Map<string, Intl.DateTimeFormat>();
const dayFmt = new Map<string, Intl.DateTimeFormat>();
const fmt = (cache: Map<string, Intl.DateTimeFormat>, tz: string, make: () => Intl.DateTimeFormat) => { let f = cache.get(tz); if (!f) { f = make(); cache.set(tz, f); } return f; };

/** The weekday (0 = Monday) and minutes since midnight in that time zone at this moment. */
export function localParts(t: number, tz: string): { dow: number; minutes: number } {
  const f = fmt(partsFmt, tz, () => new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }));
  const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  const dow = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.weekday);
  return { dow: dow < 0 ? 0 : dow, minutes: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}

/** The calendar day (YYYY-MM-DD) in that time zone: what "today" means for a daily limit. */
export function dayKeyTz(t: number, tz: string): string {
  return fmt(dayFmt, tz, () => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" })).format(new Date(t));
}

export function inSchedule(t: number, s: Pick<Schedule, "timezone" | "days">, bounds: { startAt?: number; endAt?: number } = {}): boolean {
  if (bounds.startAt && t < bounds.startAt) return false;
  if (bounds.endAt && t > bounds.endAt) return false;
  const { dow, minutes } = localParts(t, s.timezone);
  const d = s.days[dow];
  return !!d?.enabled && minutes >= d.start && minutes < d.end;
}

/** The next time the schedule opens after `t`, on a quarter hour so every time zone lands on its real opening time. */
export function nextInSchedule(t: number, s: Pick<Schedule, "timezone" | "days">, bounds: { startAt?: number; endAt?: number } = {}): number {
  const q = 15 * 60000;
  for (let i = 1; i <= 96 * 8; i++) { const c = Math.floor(t / q) * q + i * q; if (inSchedule(c, s, bounds)) return c; }
  return t + 24 * 3600000;
}

// ── For the screen ───────────────────────────────────────────────────────────

/** "Mon-Fri 9:00 AM to 6:00 PM" or "Mon, Wed 9:00 AM to 6:00 PM; Fri 9:00 AM to 1:00 PM". */
export function describeSchedule(s: Pick<Schedule, "days">): string {
  const groups = new Map<string, string[]>();
  s.days.forEach((d, i) => { if (d.enabled) { const k = `${timeLabel(d.start)} to ${timeLabel(d.end)}`; groups.set(k, [...(groups.get(k) ?? []), DAY_NAMES[i].slice(0, 3)]); } });
  return [...groups.entries()].map(([k, days]) => `${days.join(",") === "Mon,Tue,Wed,Thu,Fri" ? "Mon-Fri" : days.join(", ")} ${k}`).join("; ") || "No days on";
}

/** Every time zone this runtime knows, labelled like "(GMT+05:30) Asia/Kolkata" and ordered from west to east. */
export function timezoneList(now = Date.now()): { id: string; label: string; offset: number }[] {
  const known: string[] = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : ["UTC"];
  // ICU lists some zones under their old names (Asia/Calcutta, Asia/Katmandu...). People look for the current ones, so those are listed instead.
  const OLD: Record<string, string> = { "Asia/Calcutta": "Asia/Kolkata", "Asia/Katmandu": "Asia/Kathmandu", "Asia/Rangoon": "Asia/Yangon", "Asia/Saigon": "Asia/Ho_Chi_Minh", "Europe/Kiev": "Europe/Kyiv" };
  const ids = known.map((id) => (OLD[id] && validTimezone(OLD[id]) ? OLD[id] : id));
  const all = [...new Set(ids.includes("UTC") ? ids : [...ids, "UTC"])];
  return all.map((id) => {
    let name = "GMT";
    try { name = new Intl.DateTimeFormat("en-US", { timeZone: id, timeZoneName: "longOffset" }).formatToParts(new Date(now)).find((p) => p.type === "timeZoneName")?.value ?? "GMT"; } catch { /* keep GMT */ }
    const m = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(name);
    const offset = m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) : 0;
    const hh = `${m ? m[1] : "+"}${String(m ? Number(m[2]) : 0).padStart(2, "0")}:${m?.[3] ?? "00"}`;
    return { id, label: `(GMT${hh}) ${id}`, offset };
  }).sort((a, b) => a.offset - b.offset || (a.id < b.id ? -1 : 1));
}
