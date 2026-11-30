// Money keywords: ideas without invented numbers, intent, the money score, one page per topic, mapping to pages, exports, and reading the data service.
import { describe, expect, it } from "vitest";
import { fetchSuggestions, parseSuggestions } from "../live";
import { buildPlan, clusterTerms, generateIdeas, intentOf, moneyScore, planCsv, planMarkdown } from "../plan";

const BASE = { seeds: ["root canal treatment"], services: ["dental implants"], city: "Pune", audience: "families", brand: "Smile Dental", competitors: ["https://www.rivaldental.com"] };

describe("ideas", () => {
  it("builds searches from the services, place and audience, with no duplicates and a sensible size", () => {
    const ideas = generateIdeas(BASE);
    expect(ideas).toContain("root canal treatment in pune");
    expect(ideas).toContain("dental implants near me");
    expect(ideas).toContain("root canal treatment for families");
    expect(ideas).toContain("smile dental vs rivaldental");
    expect(new Set(ideas).size).toBe(ideas.length);
    expect(ideas.length).toBeLessThanOrEqual(120);
    expect(generateIdeas({ ...BASE, seeds: [], services: [] }).every((i) => i.startsWith("smile dental"))).toBe(true);
  });
  it("labels every idea as not measured and gives it no score or volume", () => {
    const plan = buildPlan(BASE);
    expect(plan.measured).toBe(false);
    expect(plan.rows.every((r) => r.score === null && r.volume === null && r.note === "Idea: volume not measured")).toBe(true);
    expect(plan.notes.join(" ")).toMatch(/volume was not measured/);
    expect(plan.money.length).toBeGreaterThan(0);
    expect(plan.money.every((r) => r.bucket === "money")).toBe(true);
  });
});

describe("intent", () => {
  it("tells buying, local, comparing, learning and brand searches apart", () => {
    const o = { city: "Pune", brand: "Smile Dental" };
    expect(intentOf("root canal cost", o)).toBe("transactional");
    expect(intentOf("dentist in pune", o)).toBe("local");
    expect(intentOf("dentist near me", o)).toBe("local");
    expect(intentOf("best dentist", o)).toBe("commercial");
    expect(intentOf("what is a root canal", o)).toBe("informational");
    expect(intentOf("smile dental reviews", o)).toBe("navigational");
    expect(intentOf("smile dental vs rival", o)).toBe("commercial");
    expect(intentOf("how much does a dentist in pune cost", o)).toBe("informational");
  });
});

describe("money score", () => {
  const set = { maxVolume: 10000, maxCpc: 10 };
  const row = { intent: "transactional" as const, volume: 1000, cpc: 5, difficulty: 20, fit: 1 };
  it("is null without a measured volume and never zero by default for missing cost or difficulty", () => {
    expect(moneyScore({ ...row, volume: null }, set)).toBeNull();
    expect(moneyScore({ ...row, cpc: null, difficulty: null }, set)).toBeGreaterThan(0);
  });
  it("rewards buying intent, volume, value and low difficulty, and gives brand terms nothing", () => {
    const base = moneyScore(row, set)!;
    expect(moneyScore({ ...row, intent: "informational" }, set)!).toBeLessThan(base);
    expect(moneyScore({ ...row, volume: 100 }, set)!).toBeLessThan(base);
    expect(moneyScore({ ...row, difficulty: 80 }, set)!).toBeLessThan(base);
    expect(moneyScore({ ...row, fit: 0.5 }, set)!).toBeLessThan(base);
    expect(moneyScore({ ...row, intent: "navigational" }, set)).toBe(0);
  });
  it("penalises hard terms more for a weak domain", () => {
    const hard = { ...row, difficulty: 60 };
    expect(moneyScore(hard, set, 10)!).toBeLessThan(moneyScore(hard, set, 70)!);
    expect(moneyScore({ ...row, difficulty: 30 }, set, 10)).toBe(moneyScore({ ...row, difficulty: 30 }, set, 70));
  });
});

describe("with measured data", () => {
  const data = [
    { term: "root canal treatment in pune", volume: 1000, cpc: 4, difficulty: 25, intent: "local" as const },
    { term: "root canal cost", volume: 3000, cpc: 6, difficulty: 35, intent: "transactional" as const },
    { term: "what is a root canal", volume: 9000, cpc: 0.5, difficulty: 15, intent: "informational" as const },
    { term: "unrelated pizza recipe", volume: 50000, cpc: 1, difficulty: 10, intent: "informational" as const },
  ];
  const pages = [{ url: "https://smile.example/root-canal", title: "Root canal treatment" }, { url: "https://smile.example/implants", title: "Dental implants" }];
  it("scores measured rows, ranks money searches by score, and drops off-topic terms", () => {
    const plan = buildPlan({ ...BASE, data, pages });
    expect(plan.measured).toBe(true);
    expect(plan.rows.some((r) => r.term.includes("pizza"))).toBe(false);
    const scored = plan.rows.filter((r) => r.score !== null);
    expect(scored.length).toBe(3);
    expect(plan.money.every((r) => r.score !== null)).toBe(true);
    expect(plan.money[0].term).toBe("root canal cost");
    expect(plan.rows.find((r) => r.term === "what is a root canal")!.bucket).toBe("longtail");
  });
  it("maps a search to the page that already answers it, or says to create one, and a question to the FAQ", () => {
    const plan = buildPlan({ ...BASE, data, pages });
    const cost = plan.rows.find((r) => r.term === "root canal cost")!;
    expect(cost).toMatchObject({ page: "https://smile.example/root-canal", action: "optimise" });
    expect(plan.rows.find((r) => r.term === "what is a root canal")).toMatchObject({ action: "faq" });
    expect(plan.rows.find((r) => r.term === "dental implants near me")).toMatchObject({ page: "https://smile.example/implants" });
    const none = buildPlan({ ...BASE, data });
    expect(none.rows.find((r) => r.term === "root canal cost")!.action).toBe("create");
    expect(none.notes.join(" ")).toMatch(/Scan the website first/);
  });
  it("flags two pages that compete for one topic", () => {
    const twin = [...pages, { url: "https://smile.example/root-canal-2", title: "Root canal treatment guide" }];
    const plan = buildPlan({ ...BASE, data, pages: twin });
    expect(plan.clusters.some((c) => c.competing.length === 2)).toBe(true);
    expect(plan.notes.join(" ")).toMatch(/compete/);
  });
});

describe("one page per topic", () => {
  it("groups searches that are one topic and keeps different topics apart", () => {
    const m = clusterTerms(["root canal cost", "root canal price", "cost of root canal", "dental implants", "dental implants near me"]);
    expect(m.get("root canal price")).toBe(m.get("root canal cost"));
    expect(m.get("dental implants near me")).toBe(m.get("dental implants"));
    expect(m.get("dental implants")).not.toBe(m.get("root canal cost"));
  });
});

describe("exports", () => {
  it("writes a CSV with quoted fields and a Markdown plan that says when volume was not measured", () => {
    const plan = buildPlan(BASE);
    const csv = planCsv(plan);
    expect(csv.split("\n")[0]).toBe("keyword,group,bucket,intent,volume,cpc,difficulty,score,page,action,note");
    expect(csv).toContain('"root canal treatment in pune"');
    expect(planMarkdown("smile.example", plan, "2026-11-18")).toMatch(/Ideas only: volume not measured/);
  });
});

describe("the data service", () => {
  it("reads items with the data inside keyword_data or directly, and leaves missing numbers empty", () => {
    const rows = parseSuggestions({ items: [
      { keyword_data: { keyword: "Root Canal Cost", keyword_info: { search_volume: 1900, cpc: 3.2 }, keyword_properties: { keyword_difficulty: 41 }, search_intent_info: { main_intent: "transactional" } } },
      { keyword: "root canal pain", keyword_info: { search_volume: 700 }, search_intent_info: { main_intent: "weird" } },
      { keyword_info: {} },
    ] });
    expect(rows).toEqual([
      { term: "root canal cost", volume: 1900, cpc: 3.2, difficulty: 41, intent: "transactional" },
      { term: "root canal pain", volume: 700, cpc: null, difficulty: null, intent: null },
    ]);
    expect(parseSuggestions(null)).toEqual([]);
  });
  it("does nothing without an account, reports a refusal, and caches a good answer", async () => {
    expect((await fetchSuggestions("a", undefined, {} as NodeJS.ProcessEnv)).problem).toMatch(/No keyword data account/);
    const env = { DATAFORSEO_LOGIN: "u", DATAFORSEO_PASSWORD: "p" } as unknown as NodeJS.ProcessEnv;
    let calls = 0;
    const ok = (async () => { calls++; return new Response(JSON.stringify({ status_code: 20000, tasks: [{ status_code: 20000, result: [{ items: [{ keyword: "x term", keyword_info: { search_volume: 5 } }] }] }] })); }) as unknown as typeof fetch;
    const a = await fetchSuggestions("seed one", { location: 2356, language: "en" }, env, 1000, ok);
    const b = await fetchSuggestions("seed one", { location: 2356, language: "en" }, env, 2000, ok);
    expect(a.rows).toHaveLength(1);
    expect(b.cached).toBe(true);
    expect(calls).toBe(1);
    const bad = (async () => new Response(JSON.stringify({ status_code: 40101, status_message: "Authentication failed" }))) as unknown as typeof fetch;
    expect((await fetchSuggestions("seed two", { location: 2356, language: "en" }, env, 1000, bad)).problem).toMatch(/Authentication failed/);
  });
});
