// Keyword Research. POST {keyword, country?, city?, source?, limit?}: ideas for one keyword with volume, difficulty, cost per click, competition and intent.
// A lookup is throttled and charged before the work (5 credits per 150 ideas) and refunded if it fails; a repeat of the same search within a week is free.
// Without a keyword data account it answers with plain ideas that have no numbers, and says so.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { generateIdeas, intentOf } from "@/lib/seo-geo/keywords/plan";
import { cachedResearch, researchKeywords } from "@/lib/seo-geo/keywords/research";
import { LIMITS, SOURCES, COUNTRIES, countryByCode, unitsFor, type IdeaRow, type Source } from "@/lib/seo-geo/keywords/research-shared";
import { keywordDataConfigured } from "@/lib/seo-geo/keywords/live";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

const recent: number[] = [];
const MAX_PER_MINUTE = 8;
const clean = (s: string, max: number) => s.replace(/[<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export const GET = ownerRoute(async () => {
  await connection();
  return done({ dataAvailable: keywordDataConfigured(), countries: COUNTRIES.map((c) => ({ code: c.code, name: c.name, flag: c.flag })), limits: LIMITS, sources: SOURCES });
}, ["admin", "reseller"]);

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const keyword = clean(str(r.body.keyword), 80);
  if (keyword.length < 2) return failure({ error: "Enter a keyword to research.", code: "invalid", status: 400 });
  const city = clean(str(r.body.city), 60);
  const query = city && !keyword.toLowerCase().includes(city.toLowerCase()) ? `${keyword} ${city}` : keyword;
  const country = countryByCode(str(r.body.country)).code;
  const source = (SOURCES.some((s) => s.id === r.body.source) ? r.body.source : "auto") as Source;
  const limit = (LIMITS as readonly number[]).includes(Number(r.body.limit)) ? Number(r.body.limit) : 150;

  // Ideas with no numbers: what the page can still show when the data service is not connected or refuses the account.
  const plainIdeas = (note: string) => {
    const ideas: IdeaRow[] = generateIdeas({ seeds: [query], services: [], city: "", audience: "", brand: "", competitors: [] }).map((term) => ({ term: term.toLowerCase(), volume: null, difficulty: null, cpc: null, competition: null, intent: intentOf(term) }));
    // Intent is read from the wording of the keyword (no data service needed); the numbers cannot be, so they stay empty rather than guessed.
    return done({ query, country, configured: false, rows: ideas, seed: null, cached: false, notes: [note, "Intent is a guess from the words of each keyword. Volume, difficulty, cost per click and competition need the data service."] });
  };
  if (!keywordDataConfigured()) return plainIdeas("Keyword data is not connected, so these are ideas without volume, difficulty or cost per click. Add DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD (or TREG_API_TOKEN) to the server settings to measure them.");

  const saved = cachedResearch({ keyword: query, country, source, limit });
  if (saved) return done({ query, country, configured: true, rows: saved, seed: saved.find((x) => x.term === query.toLowerCase()) ?? null, cached: true, notes: [] });

  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= MAX_PER_MINUTE) return failure({ error: "Too many keyword lookups at once. Wait a minute and try again.", code: "throttled", status: 429 });
  recent.push(now);
  let cached = false;
  const out = await metered(currentWorkspace(), "seo-geo-keywords", async () => {
    const got = await researchKeywords({ keyword: query, country, source, limit });
    cached = got.cached;
    if (!got.rows.length) throw new Error(got.problem || "The keyword data service found nothing for this search.");
    return got.rows;
  }, { units: unitsFor(limit) }).catch((e: unknown) => ({ ok: false as const, status: 422 as const, code: "data" as const, error: e instanceof Error ? e.message : "The keyword data could not be fetched." }));
  // The data service refused or could not be reached: the credits were refunded, and the page still gets ideas, with the reason in plain words.
  if (!out.ok && out.code === "data") return plainIdeas(`${out.error} Showing ideas without numbers, and nothing was charged.`);
  if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
  const seed = out.value.find((x) => x.term === query.toLowerCase()) ?? null;
  return done({ query, country, configured: true, rows: out.value, seed, cached, notes: [] });
}, ["admin", "reseller"]);
