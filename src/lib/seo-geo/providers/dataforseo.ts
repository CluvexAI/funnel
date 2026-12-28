// The one place the SEO tool talks to DataForSEO for live market data (server only). Account: DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD in .env.local, never sent to
// the browser and never put in an error message. Every call goes through dfsPost, which reads DataForSEO's answer defensively and reports what the call cost, so
// the cost can be recorded in one place (usage.ts). A field that is missing stays null instead of becoming zero.
// Endpoint names and answer shapes follow open-seo (MIT, see ../NOTICE.md): serp/google/organic, backlinks/summary.

import { dataConfigured, dfsFetch, explainRefusal } from "./transport";

type Json = Record<string, unknown>;
export type Fetcher = typeof fetch;
export interface CallOptions { fetcher?: Fetcher; env?: NodeJS.ProcessEnv; /** DataForSEO answers a valid search with no results as a task error; read that as an empty answer. */ emptyOk?: boolean; /** Live AI answers can take up to two minutes; everything else keeps the default 45 seconds. */ timeoutMs?: number }

const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const NO_RESULTS = 40102;

export class DataForSeoError extends Error {
  constructor(message: string, readonly code: number | null = null) { super(message); this.name = "DataForSeoError"; }
}

export const providerConfigured = (env: NodeJS.ProcessEnv = process.env): boolean => dataConfigured(env);

/** Sends one task and returns its result list and what it cost in US dollars. Throws DataForSeoError with a readable message when the account or the request is refused. */
export async function dfsPost(path: string, payload: unknown, opts: CallOptions = {}): Promise<{ result: unknown[]; costUsd: number }> {
  const env = opts.env ?? process.env;
  if (!providerConfigured(env)) throw new DataForSeoError("Keyword and ranking data is not connected. Add DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD (or TREG_API_TOKEN) to .env.local.");
  let res: Response;
  try {
    res = await dfsFetch({ path, body: payload, timeoutMs: opts.timeoutMs ?? 45_000, env, fetcher: opts.fetcher });
  } catch {
    throw new DataForSeoError("The ranking data service could not be reached. Try again in a minute.");
  }
  if (res.status === 401 || res.status === 403) throw new DataForSeoError("The ranking data account was refused. Check DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD.", res.status);
  const d = obj(await res.json().catch(() => null));
  const task = obj(Array.isArray(d.tasks) ? d.tasks[0] : null);
  const code = num(task.status_code) ?? num(d.status_code);
  const costUsd = num(task.cost) ?? num(d.cost) ?? 0;
  if (code === NO_RESULTS && opts.emptyOk) return { result: [], costUsd };
  if (code !== 20000) {
    const said = typeof task.status_message === "string" ? task.status_message : typeof d.status_message === "string" ? d.status_message : "";
    const plain = explainRefusal(code, "", env);
    throw new DataForSeoError(plain || (said ? `The ranking data service said: ${said.slice(0, 160)}` : `The ranking data service answered ${res.status}.`), code);
  }
  return { result: Array.isArray(task.result) ? task.result : [], costUsd };
}

// ── Google positions ────────────────────────────────────────────────────────────────────────────────────────────────

export const hostKey = (h: string): string => h.trim().toLowerCase().replace(/^www\./, "");
/** True for the site itself and its subdomains. "notexample.com" is not "example.com". */
export const sameSite = (domain: unknown, host: string): boolean => {
  if (typeof domain !== "string") return false;
  const d = hostKey(domain), h = hostKey(host);
  return !!d && !!h && (d === h || d.endsWith(`.${h}`));
};

export interface Position { position: number | null; page: string; title: string }

/** The best (highest) organic result of `host` in a Google results page. Maps, ads and answer boxes are not organic results and are skipped. Exported for tests. */
export function parsePosition(result: unknown, host: string): Position {
  const items = Array.isArray(obj(result).items) ? (obj(result).items as unknown[]) : [];
  let best: Position & { at: number } = { position: null, page: "", title: "", at: Infinity };
  for (const raw of items) {
    const it = obj(raw);
    if (it.type !== "organic" || !sameSite(it.domain, host)) continue;
    const at = num(it.rank_group) ?? num(it.rank_absolute);
    if (at === null || at < 1 || at >= best.at) continue;
    best = { position: at, page: typeof it.url === "string" ? it.url.slice(0, 300) : "", title: typeof it.title === "string" ? it.title.slice(0, 160) : "", at };
  }
  return { position: best.position, page: best.page, title: best.title };
}

export interface PositionQuery { keyword: string; host: string; location: number; language?: string; depth?: number; device?: "desktop" | "mobile" }

/** Where `host` ranks on Google for a keyword, looking down to `depth` results (10 to 100; DataForSEO bills each 10 results). null = not found in that depth. */
export async function checkPosition(q: PositionQuery, opts: CallOptions = {}): Promise<Position & { costUsd: number }> {
  const depth = Math.min(100, Math.max(10, Math.round((q.depth ?? 100) / 10) * 10));
  const device = q.device ?? "desktop";
  const { result, costUsd } = await dfsPost("/v3/serp/google/organic/live/advanced", [{ keyword: q.keyword, location_code: q.location, language_code: q.language ?? "en", device, os: device === "desktop" ? "windows" : "android", depth }], { ...opts, emptyOk: true });
  return { ...parsePosition(result[0], q.host), costUsd };
}

// ── Backlinks ───────────────────────────────────────────────────────────────────────────────────────────────────────

export interface BacklinkSummary { rank: number | null; backlinks: number | null; referringDomains: number | null; brokenBacklinks: number | null; newBacklinks: number | null; lostBacklinks: number | null; spamScore: number | null }

/** Reads the backlinks summary of one site. Exported for tests. */
export function parseBacklinkSummary(result: unknown): BacklinkSummary {
  const r = obj(result);
  return { rank: num(r.rank), backlinks: num(r.backlinks), referringDomains: num(r.referring_domains), brokenBacklinks: num(r.broken_backlinks), newBacklinks: num(r.new_backlinks), lostBacklinks: num(r.lost_backlinks), spamScore: num(r.backlinks_spam_score) };
}

export async function fetchBacklinkSummary(host: string, opts: CallOptions = {}): Promise<BacklinkSummary & { costUsd: number }> {
  const { result, costUsd } = await dfsPost("/v3/backlinks/summary/live", [{ target: hostKey(host), include_subdomains: true }], opts);
  if (!result.length) throw new DataForSeoError("No backlink data was found for this website yet.");
  return { ...parseBacklinkSummary(result[0]), costUsd };
}
