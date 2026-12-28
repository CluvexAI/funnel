// SEO workspace projects, per reseller workspace (ambientDoc): one project is one website being worked on. It holds the name, the website's host and the owner's
// ranking log. Scans, keywords and the guide stay keyed by host (see store.ts, playbook/store.ts), so a project only groups them. Hosts that already have scans
// become projects on first read, so nothing the owner did before disappears.

import { randomBytes } from "node:crypto";
import { normalizePublicUrl } from "@/lib/net/safe-fetch";
import { ambientDoc } from "@/lib/workspace-context";
import { listScans } from "./store";

export interface RankEntry { id: string; keyword: string; /** 1 to 100, or null = not in the top 100. */ position: number | null; /** YYYY-MM-DD */ date: string; page: string }
/** One reading of a site's backlinks (from the market-data service), kept so the change over time can be shown. One per day: a second reading the same day replaces the first. */
export interface BacklinkSnap { date: string; rank: number | null; backlinks: number | null; referringDomains: number | null; brokenBacklinks: number | null; newBacklinks: number | null; lostBacklinks: number | null; spamScore: number | null }
export type Every = "off" | "daily" | "weekly" | "monthly";
/** Automatic checks of one project. Everything is off until the owner turns it on, and spending is capped per month: when the cap (or the credits) run out the checks pause and say why. */
export interface AutoChecks {
  ranks: Every; backlinks: Every; ai: Every;
  /** Search Console reading on a timetable. It costs no credits (Google's own API), so the cap does not apply to it. */
  gsc: Every;
  /** Credits the automatic checks of this project may use in a calendar month. */
  monthlyCap: number;
  last: { ranks?: number; backlinks?: number; ai?: number; gsc?: number };
  /** Credits used by automatic checks in `month` (YYYY-MM). */
  spent: { month: string; credits: number };
  /** Why the checks are paused, or why the last one failed. Empty when all is well. */
  note: string;
}
/** One day's Search Console reading: totals over the period and the best queries and pages. Real clicks and impressions from Google, not estimates. */
export interface GscRow { key: string; clicks: number; impressions: number; ctr: number; position: number }
export interface GscSnap { date: string; days: number; clicks: number; impressions: number; ctr: number; position: number | null; queries: GscRow[]; pages: GscRow[] }
/** `userId` is whose Google grant reads it, so a timetable can go on without anyone signed in. */
export interface GscLink { siteUrl: string; snaps: GscSnap[]; userId?: string }
export const EMPTY_AUTO: AutoChecks = { ranks: "off", backlinks: "off", ai: "off", gsc: "off", monthlyCap: 30, last: {}, spent: { month: "", credits: 0 }, note: "" };
export const MAX_MONTHLY_CAP = 500;
export interface Project { id: string; name: string; host: string; createdAt: number; ranks: RankEntry[]; backlinks?: BacklinkSnap[]; auto?: AutoChecks; gsc?: GscLink }
interface Db { version: 1; projects: Project[]; /** Hosts the owner deleted: their scans do not bring the project back. */ hidden: string[] }

const io = ambientDoc("seo-geo-projects", "SEO_GEO_PROJECTS_PATH", "seo-geo-projects.json");
export const MAX_PROJECTS = 30;
export const MAX_RANKS = 2000;

const id = (p: string) => `${p}_${randomBytes(5).toString("hex")}`;
export const hostOf = (h: string): string => h.trim().toLowerCase().replace(/^www\./, "");
const clean = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const day = (v: unknown): string => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : new Date().toISOString().slice(0, 10));

const read = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, hidden: Array.isArray(raw?.hidden) ? raw!.hidden.filter((h): h is string => typeof h === "string") : [], projects: Array.isArray(raw?.projects) ? raw!.projects.filter((p) => p && typeof p.id === "string" && typeof p.host === "string").map((p) => ({ ...p, ranks: Array.isArray(p.ranks) ? p.ranks : [] })) : [] };
};

/** The host in a typed website address ("https://www.Example.com/shop" → "example.com"), or null when it is not a public website. */
export function hostFromInput(input: string): string | null {
  try { return hostOf(normalizePublicUrl(input).hostname); } catch { return null; }
}

/** Projects, oldest first. A host that has scans but no project gets one. */
export function listProjects(): Project[] {
  const db = read();
  let changed = false;
  for (const s of listScans().slice().reverse()) {
    const h = hostOf(s.host);
    if (!h || s.mode === "draft" || db.projects.some((p) => p.host === h) || db.hidden.includes(h) || db.projects.length >= MAX_PROJECTS) continue;
    db.projects.push({ id: id("prj"), name: h, host: h, createdAt: s.createdAt, ranks: [] });
    changed = true;
  }
  if (changed) io.write(db);
  return db.projects.slice().sort((a, b) => a.createdAt - b.createdAt);
}
export const getProject = (pid: string): Project | undefined => listProjects().find((p) => p.id === pid);

export type Result<T> = { ok: true; value: T } | { ok: false; error: string; code: "invalid" | "not_found" | "limit" | "exists" };

export function createProject(input: { name?: unknown; url?: unknown }, now = Date.now()): Result<Project> {
  const host = hostFromInput(typeof input.url === "string" ? input.url : "");
  if (!host) return { ok: false, error: "Enter a public website address, like www.example.com.", code: "invalid" };
  const existing = listProjects();
  if (existing.some((p) => p.host === host)) return { ok: false, error: "That website already has a project.", code: "exists" };
  if (existing.length >= MAX_PROJECTS) return { ok: false, error: `You can keep up to ${MAX_PROJECTS} projects. Delete one first.`, code: "limit" };
  const db = read();
  const p: Project = { id: id("prj"), name: clean(input.name, 60) || host, host, createdAt: now, ranks: [] };
  db.hidden = db.hidden.filter((h) => h !== host);
  db.projects.push(p);
  io.write(db);
  return { ok: true, value: p };
}

export function renameProject(pid: string, name: unknown): Result<Project> {
  const n = clean(name, 60);
  if (!n) return { ok: false, error: "Give the project a name.", code: "invalid" };
  listProjects();
  const db = read();
  const p = db.projects.find((x) => x.id === pid);
  if (!p) return { ok: false, error: "That project was not found.", code: "not_found" };
  p.name = n;
  io.write(db);
  return { ok: true, value: p };
}

/** Removes the project and its ranking log. Scans and keywords of that website are kept, so adding the website again brings them back. */
export function deleteProject(pid: string): boolean {
  listProjects();
  const db = read();
  const gone = db.projects.find((p) => p.id === pid);
  if (!gone) return false;
  db.projects = db.projects.filter((p) => p.id !== pid);
  db.hidden = [...new Set([...db.hidden, gone.host])].slice(-200);
  io.write(db);
  return true;
}

export function addRank(pid: string, input: { keyword?: unknown; position?: unknown; date?: unknown; page?: unknown }): Result<Project> {
  const keyword = clean(input.keyword, 120).toLowerCase();
  if (!keyword) return { ok: false, error: "Enter the keyword.", code: "invalid" };
  const raw = input.position;
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : null;
  if (n !== null && (!Number.isInteger(n) || n < 1 || n > 100)) return { ok: false, error: "Position is a whole number from 1 to 100. Leave it empty if the site is not in the top 100.", code: "invalid" };
  listProjects();
  const db = read();
  const p = db.projects.find((x) => x.id === pid);
  if (!p) return { ok: false, error: "That project was not found.", code: "not_found" };
  const date = day(input.date);
  // One reading per keyword per day: a second one for the same day replaces the first.
  p.ranks = p.ranks.filter((r) => !(r.keyword === keyword && r.date === date));
  p.ranks.push({ id: id("rk"), keyword, position: n, date, page: clean(input.page, 200) });
  p.ranks = p.ranks.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).slice(-MAX_RANKS);
  io.write(db);
  return { ok: true, value: p };
}

export function removeRank(pid: string, entryId: string): Result<Project> {
  listProjects();
  const db = read();
  const p = db.projects.find((x) => x.id === pid);
  if (!p) return { ok: false, error: "That project was not found.", code: "not_found" };
  const n = p.ranks.length;
  p.ranks = p.ranks.filter((r) => r.id !== entryId);
  if (p.ranks.length === n) return { ok: false, error: "That reading was not found.", code: "not_found" };
  io.write(db);
  return { ok: true, value: p };
}

const EVERY: readonly Every[] = ["off", "daily", "weekly", "monthly"];
/** The automatic-check settings of a project, rebuilt from known fields. Which intervals each check allows: ranks off/daily/weekly, backlinks off/monthly, AI off/weekly/monthly. */
export function cleanAuto(raw: unknown): AutoChecks {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const pick = (v: unknown, allowed: readonly Every[]): Every => (allowed.includes(v as Every) ? (v as Every) : "off");
  const when = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined);
  const last = (o.last && typeof o.last === "object" ? o.last : {}) as Record<string, unknown>;
  const spent = (o.spent && typeof o.spent === "object" ? o.spent : {}) as Record<string, unknown>;
  const cap = Number(o.monthlyCap);
  return {
    ranks: pick(o.ranks, ["off", "daily", "weekly"]), backlinks: pick(o.backlinks, ["off", "monthly"]), ai: pick(o.ai, ["off", "weekly", "monthly"]), gsc: pick(o.gsc, ["off", "daily", "weekly"]),
    monthlyCap: Number.isFinite(cap) ? Math.min(MAX_MONTHLY_CAP, Math.max(1, Math.round(cap))) : EMPTY_AUTO.monthlyCap,
    last: { ranks: when(last.ranks), backlinks: when(last.backlinks), ai: when(last.ai), gsc: when(last.gsc) },
    spent: { month: typeof spent.month === "string" && /^\d{4}-\d{2}$/.test(spent.month) ? spent.month : "", credits: typeof spent.credits === "number" && spent.credits >= 0 ? Math.round(spent.credits) : 0 },
    note: typeof o.note === "string" ? o.note.slice(0, 200) : "",
  };
}

/** Changes the automatic-check settings. `patch` may change the intervals and the cap (what the owner sets); the history (last runs, spend, note) is only changed by `track`. */
export function updateAuto(pid: string, patch: { ranks?: unknown; backlinks?: unknown; ai?: unknown; gsc?: unknown; monthlyCap?: unknown }): Result<Project> {
  listProjects();
  const db = read();
  const p = db.projects.find((x) => x.id === pid);
  if (!p) return { ok: false, error: "That project was not found.", code: "not_found" };
  const cur = cleanAuto(p.auto);
  const next = cleanAuto({ ...cur, ...Object.fromEntries(Object.entries(patch).filter(([k]) => ["ranks", "backlinks", "ai", "gsc", "monthlyCap"].includes(k))) });
  // Turning something on (or raising the cap) clears an old pause so the checks can start again.
  if (JSON.stringify([cur.ranks, cur.backlinks, cur.ai, cur.gsc, cur.monthlyCap]) !== JSON.stringify([next.ranks, next.backlinks, next.ai, next.gsc, next.monthlyCap])) next.note = "";
  p.auto = next;
  io.write(db);
  return { ok: true, value: p };
}

/** Records what an automatic check did: when it ran, the credits it used (counted in its month) and a note. Used by the scheduler only. */
export function trackAuto(pid: string, kind: "ranks" | "backlinks" | "ai" | "gsc", at: number, credits: number, note: string): void {
  listProjects();
  const db = read();
  const p = db.projects.find((x) => x.id === pid);
  if (!p) return;
  const a = cleanAuto(p.auto), month = new Date(at).toISOString().slice(0, 7);
  a.last[kind] = at;
  a.spent = a.spent.month === month ? { month, credits: a.spent.credits + credits } : { month, credits };
  a.note = note.slice(0, 200);
  p.auto = a;
  io.write(db);
}
/** Sets only the note (a pause or a problem) without counting a run. */
export function noteAuto(pid: string, note: string): void {
  listProjects();
  const db = read();
  const p = db.projects.find((x) => x.id === pid);
  if (!p) return;
  p.auto = { ...cleanAuto(p.auto), note: note.slice(0, 200) };
  io.write(db);
}

export const MAX_GSC_SNAPS = 60;
/** Links the project to a Search Console property and/or adds a reading (one per day; a second the same day replaces the first). */
export function saveGsc(pid: string, siteUrl: string, snap?: GscSnap, userId?: string): Result<Project> {
  listProjects();
  const db = read();
  const p = db.projects.find((x) => x.id === pid);
  if (!p) return { ok: false, error: "That project was not found.", code: "not_found" };
  const keep = p.gsc && p.gsc.siteUrl === siteUrl ? p.gsc.snaps : [];
  p.gsc = { siteUrl: siteUrl.slice(0, 300), snaps: snap ? [...keep.filter((x) => x.date !== snap.date), snap].sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-MAX_GSC_SNAPS) : keep, userId: userId ?? (p.gsc && p.gsc.siteUrl === siteUrl ? p.gsc.userId : undefined) };
  io.write(db);
  return { ok: true, value: p };
}

export const MAX_BACKLINK_SNAPS = 60;
export function addBacklinkSnapshot(pid: string, snap: Omit<BacklinkSnap, "date">, date = new Date().toISOString().slice(0, 10)): Result<Project> {
  listProjects();
  const db = read();
  const p = db.projects.find((x) => x.id === pid);
  if (!p) return { ok: false, error: "That project was not found.", code: "not_found" };
  p.backlinks = [...(p.backlinks ?? []).filter((b) => b.date !== date), { date, ...snap }].sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-MAX_BACKLINK_SNAPS);
  io.write(db);
  return { ok: true, value: p };
}

export interface RankRow { keyword: string; latest: number | null; previous: number | null | undefined; change: number | null; date: string; history: { date: string; position: number | null }[] }

/** One row per keyword: the latest reading, the one before it, and the change (positive = moved up). */
export function rankRows(ranks: RankEntry[]): RankRow[] {
  const by = new Map<string, RankEntry[]>();
  for (const r of ranks) by.set(r.keyword, [...(by.get(r.keyword) ?? []), r]);
  return [...by.entries()].map(([keyword, list]) => {
    const s = list.slice().sort((a, b) => (a.date < b.date ? -1 : 1));
    const last = s[s.length - 1], prev = s.length > 1 ? s[s.length - 2] : undefined;
    // A move needs two readings; "not in the top 100" counts as 101 so a site that enters the list shows as a rise.
    const change = prev ? (prev.position ?? 101) - (last.position ?? 101) : null;
    return { keyword, latest: last.position, previous: prev ? prev.position : undefined, change, date: last.date, history: s.map((x) => ({ date: x.date, position: x.position })) };
  }).sort((a, b) => (a.latest ?? 101) - (b.latest ?? 101));
}
