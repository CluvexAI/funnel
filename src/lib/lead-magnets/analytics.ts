// Real traffic numbers for Lead Magnet pages (/f/<slug>): one document per workspace (ambientDoc), written by the public view beacon and read by the
// owner's Analytics page. Only counts are kept (no visitor ids, no addresses). A day is a UTC calendar day. Leads are not stored here: they are the
// leads in the pipeline, which already record the page they came from.

import { ambientDoc } from "@/lib/workspace-context";

export const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,79}$/i;
export const KEEP_DAYS = 60;
export const LIVE_WINDOW_MS = 5 * 60_000;
const MAX_PAGES = 300;
const MAX_RECENT = 60;

export interface PageStats {
  views: number;
  /** Views per UTC day ("2026-12-01" -> 12), the last KEEP_DAYS days. */
  days: Record<string, number>;
  /** The most recent view times (ms), newest last: they answer "who is on the page right now". */
  recent: number[];
  lastViewAt: number;
}
interface Db { version: 1; pages: Record<string, PageStats> }

const io = ambientDoc("lead-magnet-analytics", "LEAD_MAGNET_ANALYTICS_STORE_PATH", "lead-magnet-analytics-store.json");

const dayOf = (t: number): string => new Date(t).toISOString().slice(0, 10);
const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

function load(): Db {
  const raw = io.read() as Partial<Db> | null;
  const pages: Record<string, PageStats> = {};
  if (raw?.pages && typeof raw.pages === "object") {
    for (const [slug, p] of Object.entries(raw.pages as Record<string, Partial<PageStats>>)) {
      if (!SLUG_RE.test(slug) || !p || typeof p !== "object") continue;
      const days: Record<string, number> = {};
      for (const [d, n] of Object.entries(p.days && typeof p.days === "object" ? p.days : {})) if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(n) && n > 0) days[d] = Math.floor(n);
      pages[slug] = {
        views: Number.isFinite(p.views) ? Math.max(0, Math.floor(p.views as number)) : 0,
        days,
        recent: (Array.isArray(p.recent) ? p.recent : []).filter((t) => Number.isFinite(t)).slice(-MAX_RECENT),
        lastViewAt: Number.isFinite(p.lastViewAt) ? (p.lastViewAt as number) : 0,
      };
    }
  }
  return { version: 1, pages };
}

/** Counts one view of a page. Returns false when the name isn't usable or the workspace already tracks as many pages as it may. */
export function recordView(slug: string, now = Date.now()): boolean {
  if (!SLUG_RE.test(slug)) return false;
  const db = load();
  if (!own(db.pages, slug) && Object.keys(db.pages).length >= MAX_PAGES) return false;
  const p = own(db.pages, slug) ? db.pages[slug] : { views: 0, days: {}, recent: [], lastViewAt: 0 };
  p.views += 1;
  const today = dayOf(now);
  p.days[today] = (p.days[today] ?? 0) + 1;
  const oldest = dayOf(now - KEEP_DAYS * 86_400_000);
  for (const d of Object.keys(p.days)) if (d < oldest) delete p.days[d];
  p.recent = [...p.recent.filter((t) => now - t <= LIVE_WINDOW_MS), now].slice(-MAX_RECENT);
  p.lastViewAt = now;
  db.pages[slug] = p;
  io.write(db);
  return true;
}

export interface PageSummary {
  slug: string;
  /** All views since tracking started. */
  views: number;
  today: number;
  last7: number;
  last30: number;
  /** Views in the last five minutes. */
  live: number;
  lastViewAt: number;
  /** Views for each of the last 14 days, oldest first (the last one is today). */
  daily: number[];
}

export function summary(now = Date.now()): PageSummary[] {
  const db = load();
  const sum = (p: PageStats, days: number): number => {
    let n = 0;
    for (let i = 0; i < days; i++) n += p.days[dayOf(now - i * 86_400_000)] ?? 0;
    return n;
  };
  return Object.entries(db.pages)
    .map(([slug, p]) => ({
      slug,
      views: p.views,
      today: p.days[dayOf(now)] ?? 0,
      last7: sum(p, 7),
      last30: sum(p, 30),
      live: p.recent.filter((t) => now - t <= LIVE_WINDOW_MS).length,
      lastViewAt: p.lastViewAt,
      daily: Array.from({ length: 14 }, (_, i) => p.days[dayOf(now - (13 - i) * 86_400_000)] ?? 0),
    }))
    .sort((a, b) => b.lastViewAt - a.lastViewAt);
}
