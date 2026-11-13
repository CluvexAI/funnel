// A small 5-field cron (minute hour day-of-month month day-of-week), evaluated in India time (IST, UTC+5:30) because that is the
// admin team's clock. Supports numbers, "*", lists (1,15), ranges (1-5) and steps (*/10, 0-30/5). Day-of-week: 0 or 7 = Sunday.

const IST_OFFSET_MS = 330 * 60_000;

function parseField(field: string, min: number, max: number): Set<number> | null {
  const out = new Set<number>();
  for (const part of field.split(",")) {
    const m = /^(\*|\d+|\d+-\d+)(?:\/(\d+))?$/.exec(part.trim());
    if (!m) return null;
    const step = m[2] ? Number(m[2]) : 1;
    if (!Number.isInteger(step) || step < 1) return null;
    let lo: number;
    let hi: number;
    if (m[1] === "*") { lo = min; hi = max; }
    else if (m[1].includes("-")) { [lo, hi] = m[1].split("-").map(Number); }
    else { lo = Number(m[1]); hi = m[2] ? max : lo; }
    if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < min || hi > max || lo > hi) return null;
    for (let v = lo; v <= hi; v += step) out.add(v);
  }
  return out.size ? out : null;
}

interface Parsed { minute: Set<number>; hour: Set<number>; dom: Set<number>; month: Set<number>; dow: Set<number>; domAny: boolean; dowAny: boolean }

export function parseCron(expr: string): Parsed | null {
  const f = expr.trim().split(/\s+/);
  if (f.length !== 5) return null;
  const minute = parseField(f[0], 0, 59);
  const hour = parseField(f[1], 0, 23);
  const dom = parseField(f[2], 1, 31);
  const month = parseField(f[3], 1, 12);
  const dowRaw = parseField(f[4], 0, 7);
  if (!minute || !hour || !dom || !month || !dowRaw) return null;
  const dow = new Set([...dowRaw].map((d) => d % 7));
  return { minute, hour, dom, month, dow, domAny: f[2] === "*", dowAny: f[4] === "*" };
}

export const isValidCron = (expr: string): boolean => parseCron(expr) !== null;

/** Does this schedule fire in the (IST) minute that `at` falls in? */
export function cronMatches(expr: string, at: number): boolean {
  const p = parseCron(expr);
  if (!p) return false;
  const d = new Date(at + IST_OFFSET_MS);
  if (!p.minute.has(d.getUTCMinutes()) || !p.hour.has(d.getUTCHours()) || !p.month.has(d.getUTCMonth() + 1)) return false;
  const domOk = p.dom.has(d.getUTCDate());
  const dowOk = p.dow.has(d.getUTCDay());
  // Like classic cron: when both day fields are restricted, either may match.
  return p.domAny || p.dowAny ? domOk && dowOk : domOk || dowOk;
}

/** The IST minute number, used to make sure a schedule runs once per minute even if the platform tick fires twice. */
export const istMinute = (at: number): number => Math.floor((at + IST_OFFSET_MS) / 60_000);

const MINUTE = 60_000;

/** The latest minute at or before `now` (looking back `lookbackMin` minutes) in which the schedule fires; null when none. */
export function lastDue(expr: string, now: number, lookbackMin = 1440): number | null {
  if (!parseCron(expr)) return null;
  const start = Math.floor(now / MINUTE) * MINUTE;
  for (let i = 0; i <= lookbackMin; i++) {
    const t = start - i * MINUTE;
    if (cronMatches(expr, t)) return t;
  }
  return null;
}

/** The first minute after `now` in which the schedule fires (looking ahead `horizonMin` minutes, 8 days by default); null when none. */
export function nextDue(expr: string, now: number, horizonMin = 8 * 1440): number | null {
  if (!parseCron(expr)) return null;
  const start = Math.floor(now / MINUTE) * MINUTE;
  for (let i = 1; i <= horizonMin; i++) {
    const t = start + i * MINUTE;
    if (cronMatches(expr, t)) return t;
  }
  return null;
}
