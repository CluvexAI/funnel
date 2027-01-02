// Visits to a published website, counted per day. Only a number per site and day is kept: no cookie, no address, nothing about the visitor.

import { ambientDoc } from "@/lib/workspace-context";

const io = ambientDoc("website-views", "WEBSITE_VIEWS_STORE_PATH", "website-views.json");
const KEEP_DAYS = 90;

interface Db { version: 1; sites: Record<string, Record<string, number>> }
export interface DayViews { day: string; views: number }

const load = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, sites: raw?.sites && typeof raw.sites === "object" ? (raw.sites as Db["sites"]) : {} };
};

/** The calendar day in India, where the platform's days start and end. */
export const dayOf = (at: number): string => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(at);

export function countView(siteId: string, now = Date.now()): void {
  const db = load();
  const days = db.sites[siteId] ?? {};
  const today = dayOf(now);
  days[today] = (days[today] ?? 0) + 1;
  const oldest = dayOf(now - (KEEP_DAYS - 1) * 86_400_000);
  for (const d of Object.keys(days)) if (d < oldest) delete days[d];
  db.sites[siteId] = days;
  io.write(db);
}

/** The last `count` days, newest first, with 0 for a day nobody came. */
export function viewsFor(siteId: string, count = 30, now = Date.now()): DayViews[] {
  const days = load().sites[siteId] ?? {};
  return Array.from({ length: count }, (_, i) => dayOf(now - i * 86_400_000)).map((day) => ({ day, views: days[day] ?? 0 }));
}

export function removeViews(siteId: string): void {
  const db = load();
  if (!(siteId in db.sites)) return;
  delete db.sites[siteId];
  io.write(db);
}

const WINDOW_MS = 60_000;
const recent = new Map<string, number[]>();
export const resetViewLimitsForTests = (): void => recent.clear();
/** One visitor can't inflate a count: 20 visits a minute per address and site. Held in memory only. */
export function allowView(key: string, now = Date.now()): boolean {
  if (recent.size > 5000) recent.clear();
  const hits = (recent.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (hits.length >= 20) { recent.set(key, hits); return false; }
  hits.push(now);
  recent.set(key, hits);
  return true;
}
