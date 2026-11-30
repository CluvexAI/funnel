// Measured keyword data from DataForSEO (server-only), used to put volume, cost per click, difficulty and intent on the keyword plan. Settings (never sent to
// the browser): DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD in .env.local, the same account the AI audit uses. Without them the plan still works as ideas.
// The response is read defensively: a field that is missing stays null instead of becoming zero. Results are cached for 7 days per seed and market.

import { dataForSeoConfigured } from "@/lib/ai-audit/dataforseo";
import type { KwIntent, Measured } from "./plan";

export interface Market { location: number; language: string }
export const DEFAULT_MARKET: Market = { location: Number(process.env.DATAFORSEO_LOCATION_CODE) > 0 ? Number(process.env.DATAFORSEO_LOCATION_CODE) : 2356, language: "en" };
export type Row = { term: string } & Measured;

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const INTENTS: readonly KwIntent[] = ["transactional", "commercial", "informational", "navigational", "local"];

/** Reads the keyword suggestions response. Items may carry their data directly or inside `keyword_data`. Exported for tests. */
export function parseSuggestions(result: unknown): Row[] {
  const items = Array.isArray(obj(result).items) ? (obj(result).items as unknown[]) : [];
  const rows: Row[] = [];
  for (const raw of items) {
    const it = obj(raw), kd = Object.keys(obj(it.keyword_data)).length ? obj(it.keyword_data) : it;
    const term = typeof kd.keyword === "string" ? kd.keyword.trim().toLowerCase() : "";
    if (!term) continue;
    const info = obj(kd.keyword_info), props = obj(kd.keyword_properties), intent = obj(kd.search_intent_info).main_intent;
    const cpc = num(info.cpc), volume = num(info.search_volume), difficulty = num(props.keyword_difficulty);
    rows.push({ term, volume, cpc, difficulty, intent: INTENTS.includes(intent as KwIntent) ? (intent as KwIntent) : null });
  }
  return rows;
}

const cache = new Map<string, { at: number; rows: Row[] }>();
const WEEK = 7 * 24 * 60 * 60_000;

export async function fetchSuggestions(seed: string, market: Market = DEFAULT_MARKET, env: NodeJS.ProcessEnv = process.env, now = Date.now(), fetcher: typeof fetch = fetch): Promise<{ rows: Row[]; problem: string; cached: boolean }> {
  if (!dataForSeoConfigured(env)) return { rows: [], problem: "No keyword data account is set up.", cached: false };
  const key = `${seed.toLowerCase()}|${market.location}|${market.language}`;
  const hit = cache.get(key);
  if (hit && now - hit.at < WEEK) return { rows: hit.rows, problem: "", cached: true };
  const auth = Buffer.from(`${env.DATAFORSEO_LOGIN!.trim()}:${env.DATAFORSEO_PASSWORD!.trim()}`).toString("base64");
  try {
    const res = await fetcher("https://api.dataforseo.com/v3/dataforseo_labs/google/keyword_suggestions/live", {
      method: "POST", headers: { authorization: `Basic ${auth}`, "content-type": "application/json" }, cache: "no-store", signal: AbortSignal.timeout(30_000),
      body: JSON.stringify([{ keyword: seed, location_code: market.location, language_code: market.language, limit: 100, include_seed_keyword: true }]),
    });
    const d = obj(await res.json().catch(() => null));
    const task = obj(Array.isArray(d.tasks) ? d.tasks[0] : null);
    if (num(d.status_code) !== 20000 || num(task.status_code) !== 20000) return { rows: [], problem: String(task.status_message ?? d.status_message ?? `The keyword data service answered ${res.status}.`), cached: false };
    const rows = parseSuggestions(Array.isArray(task.result) ? task.result[0] : null);
    cache.set(key, { at: now, rows });
    return { rows, problem: "", cached: false };
  } catch { return { rows: [], problem: "Could not reach the keyword data service.", cached: false }; }
}

export const keywordDataConfigured = (env: NodeJS.ProcessEnv = process.env): boolean => dataForSeoConfigured(env);
