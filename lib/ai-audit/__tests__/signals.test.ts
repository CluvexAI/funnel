import { describe, expect, it } from "vitest";
import { builtinAgent, builtinNotes, typeGuidance } from "../agent";
import { gbpFrom, keywordsFor, parseProfile, rankPositions, rankScore, reviewHealth, toCount, type Signals } from "../signals";
import { fameOf, metricsFor } from "../local";

const row = (keyword: string, title: string) => ({ input_id: keyword, title });

describe("counts and profiles", () => {
  it("reads 1,234, 12.5K and 1.2M", () => {
    expect(toCount("1,234")).toBe(1234);
    expect(toCount("12.5K")).toBe(12500);
    expect(toCount("1.2M")).toBe(1_200_000);
    expect(toCount("lots")).toBeNull();
  });
  it("takes followers and posts from an Instagram page description, and nothing from a login wall", () => {
    const page = '<meta property="og:description" content="1,234 Followers, 56 Following, 78 Posts - See photos">';
    expect(parseProfile("instagram", page)).toEqual({ followers: 1234, posts: 78 });
    expect(parseProfile("facebook", '<meta property="og:description" content="Tadka. 2.5K likes · 40 talking about this">')).toEqual({ followers: 2500, posts: null });
    expect(parseProfile("instagram", "<html><title>Login</title></html>")).toEqual({ followers: null, posts: null });
  });
});

describe("rankings", () => {
  const kws = ["restaurant in Kalyan", "best restaurant in Kalyan"];
  const rows = [row(kws[0], "Prasad Food Divine"), row(kws[0], "Tadka Family Restaurant"), row(kws[0], "Kuba"), row(kws[1], "Prasad Food Divine"), row(kws[1], "Kuba")];
  it("finds the position in each search, and null when absent", () => {
    expect(rankPositions(rows, kws, "Tadka Family Restaurant")).toEqual([{ keyword: kws[0], position: 2, total: 3 }, { keyword: kws[1], position: null, total: 2 }]);
  });
  it("scores first place everywhere as 100 and absence everywhere as 0", () => {
    expect(rankScore([{ keyword: "a", position: 1, total: 20 }, { keyword: "b", position: 1, total: 20 }])).toBe(100);
    expect(rankScore([{ keyword: "a", position: null, total: 20 }])).toBe(0);
    expect(rankScore([])).toBe(0);
    expect(rankScore([{ keyword: "a", position: 5, total: 20 }])).toBeLessThan(rankScore([{ keyword: "a", position: 2, total: 20 }]));
  });
  it("a real ranking changes the search score", () => {
    const base = { website: "", rating: 4.5, reviews: 100 };
    expect(metricsFor({ ...base, rankScore: 90 }).search).toBeGreaterThan(metricsFor({ ...base, rankScore: 5 }).search + 30);
  });
  it("builds customer searches only when there is a category and a city", () => {
    expect(keywordsFor("Restaurant", "Kalyan")[0]).toBe("restaurant in Kalyan");
    expect(keywordsFor("", "Kalyan")).toEqual([]);
  });
});

describe("Google profile", () => {
  it("reads the star split, the newest reviews and the profile basics", () => {
    const g = gbpFrom({ review_rating: "4.6", review_count: "103", reviews_per_rating: '{"1":4,"2":2,"3":8,"4":30,"5":59}', user_reviews: '[{"Rating":5,"When":"a month ago","Description":"Great food"}]', open_hours: '{"Monday":["9-5"]}', phone: "0123", website: "", categories: '["Restaurant"]' });
    expect(g).toMatchObject({ rating: 4.6, reviews: 103, found: true, hasHours: true, hasPhone: true, hasWebsite: false, categories: ["Restaurant"] });
    expect(g.recent[0]).toEqual({ rating: 5, when: "a month ago", text: "Great food" });
    expect(reviewHealth(g.histogram)).toEqual({ positive: 86, negative: 6, total: 103 });
    expect(gbpFrom(undefined).found).toBe(false);
  });
});

const biz = { name: "Tadka Family Restaurant", website: "", city: "Kalyan", category: "Restaurant", phone: "098", rating: 4.8, reviews: 53 };
const input = (signals: Signals) => {
  const metrics = metricsFor({ website: "", rating: 4.8, reviews: 53 });
  return { business: biz, scores: { overall: 20, byCategory: { "Website basics": 0, SEO: 0, "Mobile & speed": 0, Conversion: 0, "Local presence": 0 } }, findings: [], metrics, fame: fameOf(metrics), competitors: [], loss: { monthly: 80000 }, signals, sender: "Kalki" };
};

describe("analysis from the signals", () => {
  it("says plainly when the business is not found in any customer search", () => {
    const sg: Signals = { ranks: [{ keyword: "restaurant in Kalyan", position: null, total: 40 }, { keyword: "best restaurant in Kalyan", position: null, total: 40 }] };
    const out = builtinAgent(input(sg));
    expect(out.localFindings.some((f) => /not showing up/i.test(f.title))).toBe(true);
    expect(out.sectionNotes.rankings).toMatch(/Not found/);
  });
  it("reports the best position when it ranks", () => {
    const n = builtinNotes(input({ ranks: [{ keyword: "restaurant in Kalyan", position: 4, total: 40 }, { keyword: "best restaurant in Kalyan", position: null, total: 40 }] }));
    expect(n.rankings).toMatch(/1 of 2/);
    expect(n.rankings).toMatch(/#4/);
  });
  it("never invents visitors: with no owner figures it explains how to get them, with figures it uses them", () => {
    expect(builtinNotes(input({})).visitors).toMatch(/can't be measured/);
    expect(builtinNotes(input({ manual: { monthlyVisitors: 4200 } })).visitors).toMatch(/4,200/);
  });
  it("flags missing social profiles and uses follower counts when public", () => {
    expect(builtinNotes(input({})).social).toMatch(/No Facebook, Instagram/);
    expect(builtinNotes(input({ social: [{ network: "instagram", url: "https://instagram.com/x", foundOn: ["google"], followers: 1234, posts: 5 }] })).social).toMatch(/Instagram 1,234 followers/);
  });
  it("tailors the guidance to the trade", () => {
    expect(typeGuidance("Dental clinic")).toMatch(/appointment/i);
    expect(typeGuidance("Restaurant")).toMatch(/menu/i);
    expect(typeGuidance("Space rental")).toMatch(/find, trust and contact/);
  });
});

describe("short result lists", () => {
  it("do not count against a business that is simply not in a list of 6", () => {
    expect(rankScore([{ keyword: "a", position: 1, total: 40 }, { keyword: "b", position: null, total: 6 }])).toBe(100);
    expect(rankScore([{ keyword: "a", position: null, total: 6 }])).toBe(0);
  });
  it("only a meaningful list can make the 'not showing up' finding", () => {
    const sg: Signals = { ranks: [{ keyword: "a", position: 1, total: 40 }, { keyword: "b", position: null, total: 6 }, { keyword: "c", position: null, total: 7 }] };
    expect(builtinAgent(input(sg)).localFindings.some((f) => /not showing up|ranks low/i.test(f.title))).toBe(false);
  });
});

describe("the AI provider chain", () => {
  const env = (o: Record<string, string>) => o as unknown as NodeJS.ProcessEnv;
  const reply = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
  const good = JSON.stringify({
    findings: [{ severity: "critical", title: "No website", detail: "Customers cannot find you." }],
    sectionNotes: { reviews: "r", rankings: "k", social: "s", visitors: "v", seo: "" },
    insights: [], scripts: { whatsapp: "Hi {link}", call: "call", email: "mail {link}" }, proposal: "p", summary: "sum", topOpportunities: ["a"],
  });

  it("uses OpenCode when it answers, and sends the key as a Bearer token", async () => {
    const { vi } = await import("vitest");
    const f = vi.spyOn(globalThis, "fetch").mockImplementation(() => reply(200, { choices: [{ message: { content: good } }] }));
    const { runAgent } = await import("../agent");
    const out = await runAgent(input({}), env({ OPENCODE_API_KEY: "k1" }));
    expect(out.engine).toBe("opencode");
    expect(out.summary).toBe("sum");
    expect(String(f.mock.calls[0][0])).toContain("opencode.ai/zen/v1/chat/completions");
    expect((f.mock.calls[0][1] as RequestInit).headers).toMatchObject({ authorization: "Bearer k1" });
    f.mockRestore();
  });

  it("falls back to the built-in writer and says why when OpenCode has no funds", async () => {
    const { vi } = await import("vitest");
    const f = vi.spyOn(globalThis, "fetch").mockImplementation(() => reply(402, { error: { message: "Insufficient account funds" } }));
    const { runAgent } = await import("../agent");
    const out = await runAgent(input({}), env({ OPENCODE_API_KEY: "k1" }));
    expect(out.engine).toBe("builtin");
    expect(out.aiProblem).toMatch(/Insufficient account funds/);
    expect(out.localFindings.length).toBeGreaterThan(0);
    f.mockRestore();
  });

  it("tries Claude next when OpenCode fails and a Claude key exists", async () => {
    const { vi } = await import("vitest");
    const f = vi.spyOn(globalThis, "fetch").mockImplementation((u) => String(u).includes("anthropic") ? reply(200, { content: [{ type: "text", text: good }] }) : reply(429, { error: { message: "limit" } }));
    const { runAgent } = await import("../agent");
    const out = await runAgent(input({}), env({ OPENCODE_API_KEY: "k1", ANTHROPIC_API_KEY: "k2" }));
    expect(out.engine).toBe("claude");
    f.mockRestore();
  });

  it("does not call any AI without a key, and rejects an answer that is not usable JSON", async () => {
    const { vi } = await import("vitest");
    const f = vi.spyOn(globalThis, "fetch");
    const { runAgent } = await import("../agent");
    expect((await runAgent(input({}), env({}))).aiProblem).toMatch(/No AI service/);
    expect(f).not.toHaveBeenCalled();
    f.mockImplementation(() => reply(200, { choices: [{ message: { content: "sorry, no" } }] }));
    expect((await runAgent(input({}), env({ OPENCODE_API_KEY: "k1" }))).engine).toBe("builtin");
    f.mockRestore();
  });
});
