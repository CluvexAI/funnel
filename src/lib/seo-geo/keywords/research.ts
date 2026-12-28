// Keyword Research data (server only): ideas for a keyword with volume, difficulty, cost per click, competition, intent and monthly searches, from the same
// keyword data account the keyword plan uses (DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD in .env.local, never sent to the browser). Without it, the page shows ideas
// with no numbers. Results are cached for 7 days per search, so asking again costs nothing.

import { dfsFetch, dataConfigured, explainRefusal } from "../providers/transport";
import type { KwIntent } from "./plan";
import { countryByCode, type IdeaRow, type Source } from "./research-shared";

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const INTENTS: readonly KwIntent[] = ["transactional", "commercial", "informational", "navigational", "local"];

/** Reads the items of any of the three answers (suggestions, ideas, related). An item carries its data directly or inside `keyword_data`. Exported for tests. */
export function parseIdeas(result: unknown): IdeaRow[] {
  const items = Array.isArray(obj(result).items) ? (obj(result).items as unknown[]) : [];
  const rows: IdeaRow[] = [];
  for (const raw of items) {
    const it = obj(raw), kd = Object.keys(obj(it.keyword_data)).length ? obj(it.keyword_data) : it;
    const term = typeof kd.keyword === "string" ? kd.keyword.trim().toLowerCase() : "";
    if (!term) continue;
    const info = obj(kd.keyword_info), props = obj(kd.keyword_properties), intent = obj(kd.search_intent_info).main_intent;
    const monthly = (Array.isArray(info.monthly_searches) ? info.monthly_searches : [])
      .map((m) => ({ year: num(obj(m).year), month: num(obj(m).month), volume: num(obj(m).search_volume) }))
      .filter((m): m is { year: number; month: number; volume: number } => m.year !== null && m.month !== null && m.volume !== null)
      .sort((a, b) => a.year - b.year || a.month - b.month).slice(-12);
    rows.push({ term, volume: num(info.search_volume), difficulty: num(props.keyword_difficulty), cpc: num(info.cpc), competition: num(info.competition), intent: INTENTS.includes(intent as KwIntent) ? (intent as KwIntent) : null, ...(monthly.length ? { monthly } : {}) });
  }
  return rows;
}

/** Joins lists, keeping the first row of each keyword (a row with numbers beats one without). */
export function mergeIdeas(lists: IdeaRow[][], limit: number): IdeaRow[] {
  const by = new Map<string, IdeaRow>();
  for (const r of lists.flat()) {
    const have = by.get(r.term);
    if (!have || (have.volume === null && r.volume !== null)) by.set(r.term, r);
  }
  return [...by.values()].slice(0, limit);
}

const cache = new Map<string, { at: number; rows: IdeaRow[] }>();
const WEEK = 7 * 24 * 60 * 60_000;
export const clearResearchCache = () => cache.clear();
const keyOf = (i: { keyword: string; country: string; source: Source; limit: number }) => `${i.keyword.trim().toLowerCase()}|${countryByCode(i.country).location}|${i.source}|${i.limit}`;
/** The saved answer for this exact search, if it is under a week old. Reading it costs nothing. */
export function cachedResearch(input: { keyword: string; country: string; source: Source; limit: number }, now = Date.now()): IdeaRow[] | null {
  const hit = cache.get(keyOf(input));
  return hit && now - hit.at < WEEK ? hit.rows : null;
}

const ENDPOINT = "/v3/dataforseo_labs/google";
async function call(path: string, body: Json, env: NodeJS.ProcessEnv, fetcher: typeof fetch): Promise<{ rows: IdeaRow[]; problem: string }> {
  const res = await dfsFetch({ path: `${ENDPOINT}/${path}/live`, body: [body], timeoutMs: 40_000, env, fetcher });
  const d = obj(await res.json().catch(() => null));
  const task = obj(Array.isArray(d.tasks) ? d.tasks[0] : null);
  if (num(d.status_code) !== 20000 || num(task.status_code) !== 20000) {
    const code = num(task.status_code) ?? num(d.status_code), said = String(task.status_message ?? d.status_message ?? "");
    return { rows: [], problem: explainRefusal(code, said, env) || `The keyword data service answered ${res.status}.` };
  }
  return { rows: parseIdeas(Array.isArray(task.result) ? task.result[0] : null), problem: "" };
}

export interface Research { rows: IdeaRow[]; problem: string; cached: boolean }

export async function researchKeywords(input: { keyword: string; country: string; source: Source; limit: number }, env: NodeJS.ProcessEnv = process.env, now = Date.now(), fetcher: typeof fetch = fetch): Promise<Research> {
  if (!dataConfigured(env)) return { rows: [], problem: "No keyword data account is set up.", cached: false };
  const keyword = input.keyword.trim().toLowerCase();
  const c = countryByCode(input.country);
  const key = keyOf(input);
  const hit = cache.get(key);
  if (hit && now - hit.at < WEEK) return { rows: hit.rows, problem: "", cached: true };
  const where = { location_code: c.location, language_code: "en" };
  const phrase = (limit: number) => call("keyword_suggestions", { keyword, ...where, limit, include_seed_keyword: true }, env, fetcher);
  const category = (limit: number) => call("keyword_ideas", { keywords: [keyword], ...where, limit }, env, fetcher);
  const related = (limit: number) => call("related_keywords", { keyword, ...where, limit, depth: 2, include_seed_keyword: true }, env, fetcher);
  try {
    const parts = input.source === "phrase" ? [await phrase(input.limit)] : input.source === "category" ? [await category(input.limit)] : input.source === "related" ? [await related(input.limit)]
      : await Promise.all([phrase(Math.ceil(input.limit * 0.6)), category(Math.ceil(input.limit * 0.6))]);
    const rows = mergeIdeas(parts.map((p) => p.rows), input.limit);
    const problem = parts.find((p) => p.problem)?.problem ?? "";
    if (!rows.length) return { rows: [], problem, cached: false };
    cache.set(key, { at: now, rows });
    return { rows, problem: "", cached: false };
  } catch { return { rows: [], problem: "Could not reach the keyword data service.", cached: false }; }
}
