// Website search data from DataForSEO (server-only): how many keywords the site ranks for in Google, its best positions, backlinks and
// a "domain strength" score. Settings (never sent to the browser): DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD in .env.local.
// DataForSEO's score is its own 0-1000 rank scaled to 0-100. It is NOT Moz's Domain Authority, so the report calls it "Domain strength".
// Each call costs a little money, so a domain is looked up at most once a day and only when the business has its own website.

export interface SeoKeyword { keyword: string; position: number; volume: number | null }

export interface SeoSignals {
  domain: string;
  /** Keywords the site ranks for in Google (India), all positions. */
  totalKeywords: number | null;
  /** Best-ranking keywords first. */
  top: SeoKeyword[];
  inTop3: number | null;
  inTop10: number | null;
  /** Estimated monthly visits from Google search (DataForSEO's estimate, not the owner's analytics). */
  estimatedTraffic: number | null;
  /** What DataForSEO charged for this lookup, in US dollars (0 when it came from the day cache). Reseller/agency only. */
  costUsd?: number;
  backlinks: number | null;
  referringDomains: number | null;
  /** 0-100, DataForSEO's rank scaled down. Not Moz Domain Authority. */
  domainStrength: number | null;
  spamScore: number | null;
  /** What could not be fetched, in words a reseller can act on. Never shown to the business owner. */
  problems: string[];
}

const API = "https://api.dataforseo.com/v3";
const LOCATION = Number(process.env.DATAFORSEO_LOCATION_CODE) > 0 ? Number(process.env.DATAFORSEO_LOCATION_CODE) : 2356; // 2356 = India

export const dataForSeoConfigured = (env: NodeJS.ProcessEnv = process.env): boolean => !!(env.DATAFORSEO_LOGIN?.trim() && env.DATAFORSEO_PASSWORD?.trim());

/** Pages that belong to a platform, not to the business: ranking data for them would describe Facebook, not the shop. */
const NOT_THEIRS = /(^|\.)(facebook|instagram|linktr|wixsite|weebly|business\.site|google|youtube|zomato|swiggy|justdial|sulekha|indiamart|tripadvisor|linkedin|x|twitter)\./i;

/** "https://www.Shop.in/menu?x=1" → "shop.in"; null when there is nothing of the business's own to look up. */
export function domainOf(website: string): string | null {
  try {
    const host = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`).hostname.toLowerCase().replace(/^www\./, "");
    if (!host.includes(".") || /^\d+\.\d+\.\d+\.\d+$/.test(host) || NOT_THEIRS.test(`${host}.`)) return null;
    return host;
  } catch { return null; }
}

/** DataForSEO rank (0-1000) → 0-100. */
export const strengthFromRank = (rank: unknown): number | null => (typeof rank === "number" && Number.isFinite(rank) && rank >= 0 ? Math.min(100, Math.round(rank / 10)) : null);

export const strengthLabel = (s: number | null): string => (s == null ? "" : s >= 60 ? "Strong" : s >= 35 ? "Average" : s >= 15 ? "Weak" : "Very weak");

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

async function post(path: string, body: unknown, auth: string): Promise<{ result: Json | null; problem: string; cost: number }> {
  try {
    const res = await fetch(`${API}${path}`, { method: "POST", headers: { authorization: `Basic ${auth}`, "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store", signal: AbortSignal.timeout(30_000) });
    const d = obj(await res.json().catch(() => null));
    if (numOrNull(d.status_code) !== 20000) return { result: null, problem: String(d.status_message ?? `HTTP ${res.status}`), cost: 0 };
    const task = obj((Array.isArray(d.tasks) ? d.tasks[0] : null));
    const cost = numOrNull(task.cost) ?? numOrNull(d.cost) ?? 0;
    if (numOrNull(task.status_code) !== 20000) return { result: null, problem: String(task.status_message ?? "The request failed."), cost };
    return { result: obj(Array.isArray(task.result) ? task.result[0] : null), problem: "", cost };
  } catch {
    return { result: null, problem: "Could not reach DataForSEO.", cost: 0 };
  }
}

/** Reads DataForSEO's ranked_keywords response. Exported for tests. */
export function parseRanked(result: Json | null): Pick<SeoSignals, "totalKeywords" | "top" | "inTop3" | "inTop10" | "estimatedTraffic"> {
  if (!result) return { totalKeywords: null, top: [], inTop3: null, inTop10: null, estimatedTraffic: null };
  const organic = obj(obj(result.metrics).organic);
  const items = Array.isArray(result.items) ? result.items : [];
  const top: SeoKeyword[] = [];
  for (const it of items) {
    const kd = obj(obj(it).keyword_data), se = obj(obj(obj(it).ranked_serp_element).serp_item);
    const keyword = typeof kd.keyword === "string" ? kd.keyword : "", position = numOrNull(se.rank_group) ?? numOrNull(se.rank_absolute);
    if (keyword && position) top.push({ keyword, position, volume: numOrNull(obj(kd.keyword_info).search_volume) });
  }
  top.sort((a, b) => a.position - b.position || (b.volume ?? 0) - (a.volume ?? 0));
  const p = (k: string) => numOrNull(organic[k]);
  const inTop3 = p("pos_1") != null || p("pos_2_3") != null ? (p("pos_1") ?? 0) + (p("pos_2_3") ?? 0) : null;
  return {
    totalKeywords: numOrNull(result.total_count) ?? p("count"),
    top: top.slice(0, 8),
    inTop3,
    inTop10: inTop3 != null && p("pos_4_10") != null ? inTop3 + (p("pos_4_10") ?? 0) : null,
    estimatedTraffic: p("etv") != null ? Math.round(p("etv") as number) : null,
  };
}

/** Reads DataForSEO's backlinks summary response. Exported for tests. */
export function parseBacklinks(result: Json | null): Pick<SeoSignals, "backlinks" | "referringDomains" | "domainStrength" | "spamScore"> {
  if (!result) return { backlinks: null, referringDomains: null, domainStrength: null, spamScore: null };
  return {
    backlinks: numOrNull(result.backlinks),
    referringDomains: numOrNull(result.referring_main_domains) ?? numOrNull(result.referring_domains),
    domainStrength: strengthFromRank(result.rank),
    spamScore: numOrNull(result.backlinks_spam_score),
  };
}

const cache = new Map<string, { at: number; value: SeoSignals }>();
const DAY = 24 * 60 * 60_000;

/** Google positions, ranked keywords, backlinks and domain strength for the business's own website. Null when not configured or no own domain. */
export async function fetchSeo(website: string, env: NodeJS.ProcessEnv = process.env, now = Date.now()): Promise<SeoSignals | null> {
  if (!dataForSeoConfigured(env)) return null;
  const domain = domainOf(website);
  if (!domain) return null;
  const hit = cache.get(domain);
  if (hit && now - hit.at < DAY) return { ...hit.value, costUsd: 0 };

  const auth = Buffer.from(`${env.DATAFORSEO_LOGIN!.trim()}:${env.DATAFORSEO_PASSWORD!.trim()}`).toString("base64");
  const [ranked, links] = await Promise.all([
    post("/dataforseo_labs/google/ranked_keywords/live", [{ target: domain, location_code: LOCATION, language_code: "en", limit: 8, order_by: ["ranked_serp_element.serp_item.rank_group,asc"] }], auth),
    post("/backlinks/summary/live", [{ target: domain, include_subdomains: true }], auth),
  ]);
  const value: SeoSignals = {
    domain, costUsd: Math.round((ranked.cost + links.cost) * 1e6) / 1e6, ...parseRanked(ranked.result), ...parseBacklinks(links.result),
    problems: [ranked.problem && `Google positions: ${ranked.problem}`, links.problem && `Backlinks: ${links.problem}`].filter(Boolean) as string[],
  };
  // A failed lookup is not remembered, so fixing the account or topping up works on the next audit.
  if (value.problems.length === 0) cache.set(domain, { at: now, value });
  return value;
}
