// Google Search Console, read-only: the real clicks, impressions and average positions Google reports for a website, saved on the project, and the best queries
// added to its ranking log. It uses the Google grant the signed-in user already has (google/access.ts) and needs that grant to include the Search Console read
// permission (webmasters.readonly); without it, every call says so instead of failing in a confusing way. Run on request by the signed-in user: there is no
// background sync, because a background job has no signed-in user to borrow the grant from. Requests are made one at a time with a 20 second limit.

import { addRank, getProject, saveGsc, type GscRow, type GscSnap, type Result, type Project } from "./projects";

export const GSC_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
const API = "https://www.googleapis.com/webmasters/v3";
/** Search Console's newest data is about two days old. */
const LAG_DAYS = 2;

export const hasGscScope = (scopes: readonly string[]): boolean => scopes.some((s) => s === GSC_SCOPE || s === "https://www.googleapis.com/auth/webmasters");

export class GscError extends Error { constructor(message: string, readonly code: "scope" | "access" | "no_site" | "service") { super(message); this.name = "GscError"; } }

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const num = (v: unknown, d = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;

export interface Site { siteUrl: string; permission: string }

/** The properties the account can read. A property the user can only see as "unverified" is left out: Google refuses its data. Exported for tests. */
export function parseSites(json: unknown): Site[] {
  const list = Array.isArray(obj(json).siteEntry) ? (obj(json).siteEntry as unknown[]) : [];
  return list.map((e) => ({ siteUrl: String(obj(e).siteUrl ?? ""), permission: String(obj(e).permissionLevel ?? "") })).filter((s) => s.siteUrl && s.permission !== "siteUnverifiedUser");
}

/** Picks the property for a host: the domain property (sc-domain:) first, then the https and http versions, with and without www. null when none matches. */
export function matchSite(sites: Site[], host: string): Site | null {
  const h = host.toLowerCase().replace(/^www\./, "");
  const wanted = [`sc-domain:${h}`, `https://${h}/`, `https://www.${h}/`, `http://${h}/`, `http://www.${h}/`];
  for (const w of wanted) { const hit = sites.find((s) => s.siteUrl.toLowerCase() === w); if (hit) return hit; }
  return null;
}

/** Reads the rows of a searchAnalytics answer. Exported for tests. */
export function parseRows(json: unknown): GscRow[] {
  const rows = Array.isArray(obj(json).rows) ? (obj(json).rows as unknown[]) : [];
  return rows.map((r) => {
    const o = obj(r);
    return { key: Array.isArray(o.keys) ? String(o.keys[0] ?? "") : "", clicks: num(o.clicks), impressions: num(o.impressions), ctr: round(num(o.ctr), 4), position: round(num(o.position), 1) };
  }).filter((r) => r.key || r.impressions > 0);
}

async function call(token: string, url: string, init: RequestInit, fetcher: typeof fetch): Promise<unknown> {
  let res: Response;
  try { res = await fetcher(url, { ...init, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, cache: "no-store", signal: AbortSignal.timeout(20_000) }); }
  catch { throw new GscError("Google Search Console could not be reached. Try again in a minute.", "service"); }
  if (res.status === 401) throw new GscError("The Google connection has expired. Sign in with Google again.", "access");
  if (res.status === 403) throw new GscError("Google refused access to Search Console. Reconnect Google and allow Search Console, and check the account owns this website there.", "scope");
  if (!res.ok) throw new GscError(`Google Search Console answered ${res.status}.`, "service");
  return res.json().catch(() => ({}));
}

export const listSites = async (token: string, fetcher: typeof fetch = fetch): Promise<Site[]> => parseSites(await call(token, `${API}/sites`, { method: "GET" }, fetcher));

const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);
async function query(token: string, siteUrl: string, body: Json, fetcher: typeof fetch): Promise<GscRow[]> {
  return parseRows(await call(token, `${API}/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, { method: "POST", body: JSON.stringify(body) }, fetcher));
}

/** `userId` is whose Google grant this reading used; it is kept on the project so a timetable can read again later with no one signed in. */
export interface SyncOptions { days?: number; fetcher?: typeof fetch; now?: number; importRanks?: boolean; userId?: string }
export interface SyncReport { siteUrl: string; snap: GscSnap; imported: number }

/** Reads the last `days` days (default 28) for the project's website, saves the reading on the project and adds its best queries to the ranking log. */
export async function syncSearchConsole(projectId: string, token: string, scopes: readonly string[], opts: SyncOptions = {}): Promise<SyncReport> {
  const project = getProject(projectId);
  if (!project) throw new GscError("That project was not found.", "no_site");
  if (!hasGscScope(scopes)) throw new GscError("The Google connection does not include Search Console yet. Reconnect Google and tick Search Console when Google asks.", "scope");
  const fetcher = opts.fetcher ?? fetch, now = opts.now ?? Date.now();
  const days = Math.min(90, Math.max(7, Math.round(opts.days ?? 28)));

  const linked = project.gsc?.siteUrl;
  let siteUrl = linked ?? "";
  if (!siteUrl) {
    const site = matchSite(await listSites(token, fetcher), project.host);
    if (!site) throw new GscError(`${project.host} is not a property in this Google account's Search Console. Add and verify it there first.`, "no_site");
    siteUrl = site.siteUrl;
  }
  const range = { startDate: ymd(now - (days + LAG_DAYS) * 86_400_000), endDate: ymd(now - LAG_DAYS * 86_400_000) };
  const [totals, queries, pages] = await Promise.all([
    query(token, siteUrl, { ...range, rowLimit: 1 }, fetcher),
    query(token, siteUrl, { ...range, dimensions: ["query"], rowLimit: 100 }, fetcher),
    query(token, siteUrl, { ...range, dimensions: ["page"], rowLimit: 25 }, fetcher),
  ]);
  const t = totals[0];
  const snap: GscSnap = { date: ymd(now), days, clicks: t?.clicks ?? 0, impressions: t?.impressions ?? 0, ctr: t?.ctr ?? 0, position: t ? t.position : null, queries: queries.slice(0, 25), pages: pages.slice(0, 25) };
  const saved: Result<Project> = saveGsc(projectId, siteUrl, snap, opts.userId);
  if (!saved.ok) throw new GscError(saved.error, "no_site");

  // The best queries go into the ranking log as today's readings: Google's own average position, rounded, for queries seen at least 5 times. Beyond page 10 it is "not in the top 100".
  let imported = 0;
  if (opts.importRanks !== false) {
    for (const q of queries.filter((r) => r.impressions >= 5).slice(0, 50)) {
      const pos = Math.round(q.position);
      const r = addRank(projectId, { keyword: q.key, position: pos >= 1 && pos <= 100 ? pos : null, date: snap.date, page: "" });
      if (r.ok) imported++;
    }
  }
  return { siteUrl, snap, imported };
}
