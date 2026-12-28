// Keyword Research: reading the three kinds of answer, merging, the cache, filters, grouping, sorting and the CSV.

import { beforeEach, describe, expect, it } from "vitest";
import { cachedResearch, clearResearchCache, mergeIdeas, parseIdeas, researchKeywords } from "../research";
import { filterRows, groupSimilar, ideasCsv, sortRows, NO_FILTERS, unitsFor, difficultyBand, guideIntent, type IdeaRow } from "../research-shared";

const row = (term: string, o: Partial<IdeaRow> = {}): IdeaRow => ({ term, volume: null, difficulty: null, cpc: null, competition: null, intent: null, ...o });
const info = (volume: number, extra: Record<string, unknown> = {}) => ({ search_volume: volume, cpc: 1.5, competition: 0.11, ...extra });

describe("parseIdeas", () => {
  it("reads items that carry their data directly, or inside keyword_data", () => {
    const rows = parseIdeas({ items: [
      { keyword: "Digital Marketing", keyword_info: info(201000, { monthly_searches: [{ year: 2026, month: 2, search_volume: 5 }, { year: 2026, month: 1, search_volume: 4 }] }), keyword_properties: { keyword_difficulty: 74 }, search_intent_info: { main_intent: "informational" } },
      { keyword_data: { keyword: "digital marketing jobs", keyword_info: info(18100), keyword_properties: { keyword_difficulty: 9 } } },
    ] });
    expect(rows.map((r) => r.term)).toEqual(["digital marketing", "digital marketing jobs"]);
    expect(rows[0]).toMatchObject({ volume: 201000, difficulty: 74, cpc: 1.5, competition: 0.11, intent: "informational" });
    expect(rows[0].monthly?.map((m) => m.month)).toEqual([1, 2]);
    expect(rows[1].intent).toBeNull();
  });
  it("keeps a missing number as null, never zero", () => {
    const [r] = parseIdeas({ items: [{ keyword: "x y", keyword_info: {} }] });
    expect(r).toMatchObject({ volume: null, difficulty: null, cpc: null, competition: null });
    expect(parseIdeas(null)).toEqual([]);
  });
});

describe("mergeIdeas", () => {
  it("keeps one row per keyword and prefers the one with numbers", () => {
    const m = mergeIdeas([[row("a"), row("b", { volume: 5 })], [row("a", { volume: 9 }), row("b")]], 10);
    expect(m).toHaveLength(2);
    expect(m.find((r) => r.term === "a")?.volume).toBe(9);
    expect(m.find((r) => r.term === "b")?.volume).toBe(5);
  });
  it("stops at the limit", () => { expect(mergeIdeas([[row("a"), row("b"), row("c")]], 2)).toHaveLength(2); });
});

describe("researchKeywords", () => {
  beforeEach(() => clearResearchCache());
  const env = { DATAFORSEO_LOGIN: "u", DATAFORSEO_PASSWORD: "p" } as unknown as NodeJS.ProcessEnv;
  const answer = (items: unknown[]) => ({ status_code: 20000, tasks: [{ status_code: 20000, result: [{ items }] }] });
  const fake = (calls: string[]) => (async (url: string | URL | Request) => { calls.push(String(url)); return new Response(JSON.stringify(answer([{ keyword: "seo", keyword_info: info(100) }])), { status: 200 }); }) as typeof fetch;

  it("says so when no account is set up", async () => {
    const r = await researchKeywords({ keyword: "seo", country: "US", source: "auto", limit: 150 }, {} as NodeJS.ProcessEnv);
    expect(r.rows).toEqual([]); expect(r.problem).toMatch(/no keyword data account/i);
  });
  it("asks the right endpoint for each source, and caches the answer", async () => {
    const calls: string[] = [];
    const f = fake(calls);
    await researchKeywords({ keyword: "seo", country: "IN", source: "category", limit: 150 }, env, 1, f);
    expect(calls[0]).toContain("keyword_ideas/live");
    await researchKeywords({ keyword: "seo", country: "IN", source: "related", limit: 150 }, env, 1, f);
    expect(calls[1]).toContain("related_keywords/live");
    const auto = await researchKeywords({ keyword: "seo", country: "IN", source: "auto", limit: 150 }, env, 1, f);
    expect(calls.slice(2).some((c) => c.includes("keyword_suggestions"))).toBe(true);
    expect(auto.cached).toBe(false);
    const again = await researchKeywords({ keyword: "SEO", country: "IN", source: "auto", limit: 150 }, env, 2, f);
    expect(again.cached).toBe(true);
    expect(calls).toHaveLength(4);
    expect(cachedResearch({ keyword: "seo", country: "IN", source: "auto", limit: 150 }, 3)).not.toBeNull();
    expect(cachedResearch({ keyword: "seo", country: "US", source: "auto", limit: 150 }, 3)).toBeNull();
  });
  it("reports the service's own problem", async () => {
    const f = (async () => new Response(JSON.stringify({ status_code: 20000, tasks: [{ status_code: 40501, status_message: "Invalid Field: 'location_code'." }] }), { status: 200 })) as typeof fetch;
    const r = await researchKeywords({ keyword: "seo", country: "US", source: "phrase", limit: 150 }, env, 1, f);
    expect(r.rows).toEqual([]); expect(r.problem).toContain("location_code");
  });
});

describe("table helpers", () => {
  const rows = [row("a", { volume: 100, difficulty: 20, intent: "commercial" }), row("b", { volume: 5000, difficulty: 80, intent: "informational" }), row("c"), row("d", { volume: 100, difficulty: 40 })];
  it("filters, and a limit never lets through a keyword with no number", () => {
    expect(filterRows(rows, { ...NO_FILTERS, minVolume: 1000 }).map((r) => r.term)).toEqual(["b"]);
    expect(filterRows(rows, { ...NO_FILTERS, maxDifficulty: 30 }).map((r) => r.term)).toEqual(["a"]);
    expect(filterRows(rows, { ...NO_FILTERS, intents: ["commercial"] }).map((r) => r.term)).toEqual(["a"]);
    expect(filterRows(rows, { ...NO_FILTERS, text: "C" }).map((r) => r.term)).toEqual(["c"]);
    expect(filterRows(rows, NO_FILTERS)).toHaveLength(4);
  });
  it("sorts with missing numbers last in both directions", () => {
    expect(sortRows(rows, "volume", "desc").map((r) => r.term)).toEqual(["b", "a", "d", "c"]);
    expect(sortRows(rows, "volume", "asc").map((r) => r.term)).toEqual(["a", "d", "b", "c"]);
  });
  it("groups keywords that share a reported volume", () => {
    const g = groupSimilar(sortRows(rows, "volume", "desc"));
    expect(g.map((x) => x.lead.term)).toEqual(["b", "a", "c"]);
    expect(g[1].similar.map((r) => r.term)).toEqual(["d"]);
  });
  it("writes a CSV that a spreadsheet will not run as a formula", () => {
    const csv = ideasCsv([row("=cmd()", { volume: 1 }), row('say "hi", now', { cpc: 2.5 })]);
    expect(csv.split("\n")[1].startsWith("'=cmd()")).toBe(true);
    expect(csv).toContain('"say ""hi"", now"');
    expect(csv.split("\n")[0]).toBe("Keyword,Monthly volume,Difficulty,CPC (USD),Competition,Intent");
  });
  it("prices by the size of the list, bands difficulty and maps intents for the guide", () => {
    expect([150, 300, 500].map(unitsFor)).toEqual([1, 2, 3]);
    expect([null, 10, 30, 50, 70].map(difficultyBand)).toEqual(["none", "easy", "fair", "hard", "extreme"]);
    expect([guideIntent("transactional"), guideIntent("commercial"), guideIntent("informational"), guideIntent(null)]).toEqual(["buying", "comparing", "learning", "learning"]);
  });
});
