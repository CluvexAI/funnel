import { afterEach, describe, expect, it, vi } from "vitest";
import { dataForSeoConfigured, domainOf, fetchSeo, parseBacklinks, parseRanked, strengthFromRank, strengthLabel } from "../dataforseo";

const env = { DATAFORSEO_LOGIN: "login", DATAFORSEO_PASSWORD: "pass" } as unknown as NodeJS.ProcessEnv;
const ok = (result: unknown) => ({ status_code: 20000, tasks: [{ status_code: 20000, result: [result] }] });
const reply = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) } as Response);

afterEach(() => vi.restoreAllMocks());

describe("domains", () => {
  it("looks up only the business's own website", () => {
    expect(domainOf("https://www.Shop.in/menu?x=1")).toBe("shop.in");
    expect(domainOf("santoshbakery.com")).toBe("santoshbakery.com");
    for (const w of ["https://facebook.com/shop", "https://instagram.com/shop", "https://shop.business.site", "https://www.zomato.com/pune/x", "not a url", "http://127.0.0.1"]) expect(domainOf(w), w).toBeNull();
  });
  it("is off until both settings are present", () => {
    expect(dataForSeoConfigured({} as NodeJS.ProcessEnv)).toBe(false);
    expect(dataForSeoConfigured({ DATAFORSEO_LOGIN: "a" } as unknown as NodeJS.ProcessEnv)).toBe(false);
    expect(dataForSeoConfigured(env)).toBe(true);
  });
  it("scales DataForSEO's 0-1000 rank to a 0-100 domain strength", () => {
    expect(strengthFromRank(420)).toBe(42);
    expect(strengthFromRank(5000)).toBe(100);
    expect(strengthFromRank(null)).toBeNull();
    expect(strengthLabel(70)).toBe("Strong");
    expect(strengthLabel(10)).toBe("Very weak");
  });
});

describe("parsing DataForSEO answers", () => {
  it("reads ranked keywords, best position first", () => {
    const r = parseRanked({
      total_count: 120, metrics: { organic: { pos_1: 2, pos_2_3: 3, pos_4_10: 10, count: 120, etv: 812.6 } },
      items: [
        { keyword_data: { keyword: "bakery pune", keyword_info: { search_volume: 1900 } }, ranked_serp_element: { serp_item: { rank_group: 7 } } },
        { keyword_data: { keyword: "santosh bakery", keyword_info: { search_volume: 880 } }, ranked_serp_element: { serp_item: { rank_group: 1 } } },
        { keyword_data: {}, ranked_serp_element: { serp_item: { rank_group: 2 } } },
      ],
    });
    expect(r.totalKeywords).toBe(120);
    expect(r.top.map((k) => [k.keyword, k.position])).toEqual([["santosh bakery", 1], ["bakery pune", 7]]);
    expect(r).toMatchObject({ inTop3: 5, inTop10: 15, estimatedTraffic: 813 });
    expect(parseRanked(null)).toMatchObject({ totalKeywords: null, top: [] });
  });
  it("reads backlinks and the domain strength", () => {
    expect(parseBacklinks({ rank: 330, backlinks: 1500, referring_main_domains: 80, referring_domains: 95, backlinks_spam_score: 4 })).toEqual({ backlinks: 1500, referringDomains: 80, domainStrength: 33, spamScore: 4 });
    expect(parseBacklinks(null)).toEqual({ backlinks: null, referringDomains: null, domainStrength: null, spamScore: null });
  });
});

describe("fetchSeo", () => {
  it("does nothing without settings or without an own domain, and never calls the API", async () => {
    const f = vi.spyOn(globalThis, "fetch");
    expect(await fetchSeo("https://shop.in", {} as NodeJS.ProcessEnv)).toBeNull();
    expect(await fetchSeo("https://facebook.com/shop", env)).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });
  it("sends the login as Basic auth and merges both answers; a repeat lookup is served from the cache", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockImplementation((u) => String(u).includes("ranked_keywords")
      ? reply(ok({ total_count: 40, items: [] }))
      : reply(ok({ rank: 250, backlinks: 10, referring_main_domains: 4 })));
    const a = await fetchSeo("https://cachedshop.in/", env, 1);
    expect(a).toMatchObject({ domain: "cachedshop.in", totalKeywords: 40, backlinks: 10, domainStrength: 25, problems: [] });
    expect((f.mock.calls[0][1] as RequestInit).headers).toMatchObject({ authorization: `Basic ${Buffer.from("login:pass").toString("base64")}` });
    await fetchSeo("https://cachedshop.in/", env, 2);
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("reports an unverified account as a problem for the reseller, and does not cache it", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockImplementation(() => reply({ status_code: 40104, status_message: "Please verify your account before using the API.", tasks: null }));
    const a = await fetchSeo("https://unverified.in", env, 1);
    expect(a?.totalKeywords).toBeNull();
    expect(a?.problems.join(" ")).toMatch(/verify your account/);
    await fetchSeo("https://unverified.in", env, 2);
    expect(f).toHaveBeenCalledTimes(4);
  });
});
