// Live position checks and backlinks: the provider reads DataForSEO's answers safely, a site is matched by its host (not by a look-alike), the check adds readings to
// the project's ranking log, failures are reported per keyword, and the real cost lands in the usage ledger. Nothing here touches the network: a fake fetcher answers.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "seo-rank-check-"));
process.env.SEO_GEO_PROJECTS_PATH = path.join(dir, "projects.json");
process.env.SEO_GEO_STORE_PATH = path.join(dir, "scans.json");
process.env.SEO_GEO_USAGE_PATH = path.join(dir, "usage.json");

import { refreshBacklinks } from "../backlinks";
import { createProject, getProject, rankRows } from "../projects";
import { checkPosition, dfsPost, fetchBacklinkSummary, parseBacklinkSummary, parsePosition, sameSite } from "../providers/dataforseo";
import { MAX_KEYWORDS_PER_CHECK, planRankCheck, runRankCheck } from "../rank-check";
import { usageSummary } from "../usage";

const ENV = { DATAFORSEO_LOGIN: "login@example.com", DATAFORSEO_PASSWORD: "s3cret-pass" } as unknown as NodeJS.ProcessEnv;

function answer(result: unknown[], opts: { cost?: number; code?: number; message?: string; http?: number } = {}): Response {
  const code = opts.code ?? 20000;
  return new Response(JSON.stringify({ status_code: 20000, cost: opts.cost ?? 0.002, tasks: [{ status_code: code, status_message: opts.message ?? "Ok.", cost: opts.cost ?? 0.002, result }] }), { status: opts.http ?? 200 });
}
const serp = (...items: Record<string, unknown>[]) => answer([{ items }]);
const organic = (domain: string, rank: number, url = `https://${domain}/page`) => ({ type: "organic", domain, rank_group: rank, rank_absolute: rank + 1, url, title: `T ${rank}` });

let calls: { url: string; init: RequestInit }[] = [];
const fake = (make: (body: Record<string, unknown>) => Response): typeof fetch =>
  (async (url: string | URL | Request, init?: RequestInit) => { calls.push({ url: String(url), init: init ?? {} }); return make(JSON.parse(String(init?.body))[0]); }) as typeof fetch;

beforeEach(() => { calls = []; });

describe("matching the site in a results page", () => {
  it("takes the host and its subdomains, never a look-alike", () => {
    expect(sameSite("www.example.com", "example.com")).toBe(true);
    expect(sameSite("blog.example.com", "example.com")).toBe(true);
    expect(sameSite("notexample.com", "example.com")).toBe(false);
    expect(sameSite("example.com.evil.io", "example.com")).toBe(false);
    expect(sameSite(null, "example.com")).toBe(false);
  });

  it("takes the best organic result and skips maps, ads and answer boxes", () => {
    const got = parsePosition({ items: [
      { type: "paid", domain: "example.com", rank_group: 1 },
      { type: "local_pack", domain: "example.com", rank_group: 1 },
      organic("rival.com", 1), organic("example.com", 7, "https://example.com/b"), organic("blog.example.com", 4, "https://blog.example.com/a"),
    ] }, "example.com");
    expect(got).toMatchObject({ position: 4, page: "https://blog.example.com/a" });
  });

  it("falls back to the absolute rank, and says null when the site is not there", () => {
    expect(parsePosition({ items: [{ type: "organic", domain: "example.com", rank_group: null, rank_absolute: 9 }] }, "example.com").position).toBe(9);
    expect(parsePosition({ items: [organic("rival.com", 1)] }, "example.com").position).toBeNull();
    expect(parsePosition(null, "example.com").position).toBeNull();
    expect(parsePosition({ items: [{ type: "organic", domain: "example.com", rank_group: 0 }] }, "example.com").position).toBeNull();
  });
});

describe("the provider call", () => {
  it("sends the account as Basic auth and reads the cost", async () => {
    const f = fake(() => serp(organic("example.com", 3)));
    const got = await checkPosition({ keyword: "wedding makeup", host: "example.com", location: 2356, depth: 95 }, { fetcher: f, env: ENV });
    expect(got).toMatchObject({ position: 3, costUsd: 0.002 });
    expect(calls[0].url).toBe("https://api.dataforseo.com/v3/serp/google/organic/live/advanced");
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe(`Basic ${Buffer.from("login@example.com:s3cret-pass").toString("base64")}`);
    expect(JSON.parse(String(calls[0].init.body))[0]).toMatchObject({ keyword: "wedding makeup", location_code: 2356, depth: 100, device: "desktop" });
  });

  it("reads a search with no results as not ranking, and does not throw", async () => {
    const got = await checkPosition({ keyword: "zzzz", host: "example.com", location: 2356 }, { fetcher: fake(() => answer([], { code: 40102, message: "No Search Results." })), env: ENV });
    expect(got.position).toBeNull();
  });

  it("explains a refused request without leaking the account", async () => {
    const bad = fake(() => answer([], { code: 40501, message: "Invalid Field: 'location_code'." }));
    await expect(checkPosition({ keyword: "a", host: "example.com", location: 1 }, { fetcher: bad, env: ENV })).rejects.toThrow(/Invalid Field/);
    const refused = fake(() => new Response("{}", { status: 401 }));
    const err = await dfsPost("/v3/x", [{}], { fetcher: refused, env: ENV }).catch((e: Error) => e);
    expect((err as Error).message).toMatch(/refused/);
    expect((err as Error).message).not.toContain("s3cret-pass");
    expect((err as Error).message).not.toContain("login@example.com");
  });

  it("says plainly when no account is set up, and does not call out", async () => {
    await expect(dfsPost("/v3/x", [{}], { env: {} as unknown as NodeJS.ProcessEnv })).rejects.toThrow(/not connected/);
    expect(calls).toHaveLength(0);
  });

  it("reads the backlinks summary and leaves a missing number as null", () => {
    expect(parseBacklinkSummary({ rank: 410, backlinks: 1200, referring_domains: 88, backlinks_spam_score: 4 })).toEqual({ rank: 410, backlinks: 1200, referringDomains: 88, brokenBacklinks: null, newBacklinks: null, lostBacklinks: null, spamScore: 4 });
  });
});

describe("rank check on a project", () => {
  it("refuses early: unknown project, no data account, no keywords", () => {
    expect(planRankCheck("prj_nope", {}, ENV)).toMatchObject({ ok: false, code: "not_found" });
    const p = createProject({ url: "plan-a.example.com" });
    if (!p.ok) throw new Error("setup");
    expect(planRankCheck(p.value.id, { keywords: ["a"] }, {} as unknown as NodeJS.ProcessEnv)).toMatchObject({ ok: false, code: "not_configured" });
    expect(planRankCheck(p.value.id, {}, ENV)).toMatchObject({ ok: false, code: "invalid" });
  });

  it("takes typed keywords, cleans and dedupes them, caps the number and maps the country", () => {
    const p = createProject({ url: "plan-b.example.com" });
    if (!p.ok) throw new Error("setup");
    const many = Array.from({ length: 14 }, (_, i) => ` Keyword ${i} `);
    const plan = planRankCheck(p.value.id, { keywords: ["Wedding  Makeup", "wedding makeup", ...many], country: "US" }, ENV);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.plan.keywords).toHaveLength(MAX_KEYWORDS_PER_CHECK);
    expect(plan.plan.keywords[0]).toBe("wedding makeup");
    expect(plan.plan.country).toBe("US");
    expect(plan.plan.location).toBe(2840);
  });

  it("logs each position with its page, and records the cost", async () => {
    const p = createProject({ url: "www.run-a.example.com" });
    if (!p.ok) throw new Error("setup");
    const plan = planRankCheck(p.value.id, { keywords: ["bridal makeup", "makeup artist pune"] }, ENV);
    if (!plan.ok) throw new Error("plan");
    const f = fake((b) => (b.keyword === "bridal makeup" ? serp(organic("rival.com", 1), organic("run-a.example.com", 5, "https://run-a.example.com/bridal")) : serp(organic("rival.com", 1))));
    const rep = await runRankCheck(plan.plan, { fetcher: f, env: ENV, now: Date.parse("2026-12-19T10:00:00Z") });
    expect(rep).toMatchObject({ checked: 2, failed: 0 });
    const rows = rankRows(getProject(p.value.id)!.ranks);
    expect(rows.find((r) => r.keyword === "bridal makeup")).toMatchObject({ latest: 5, date: "2026-12-19" });
    expect(rows.find((r) => r.keyword === "makeup artist pune")?.latest).toBeNull();
    expect(getProject(p.value.id)!.ranks.find((r) => r.keyword === "bridal makeup")?.page).toBe("https://run-a.example.com/bridal");
    expect(usageSummary(0).find((u) => u.tool === "seo-geo-rank")).toMatchObject({ units: 2, usd: 0.004 });
  });

  it("reports a keyword that failed, logs the others, and shows the move since last time", async () => {
    const p = createProject({ url: "run-b.example.com" });
    if (!p.ok) throw new Error("setup");
    const plan = planRankCheck(p.value.id, { keywords: ["good one", "bad one"] }, ENV);
    if (!plan.ok) throw new Error("plan");
    const f = fake((b) => (b.keyword === "bad one" ? answer([], { code: 50000, message: "Internal Error." }) : serp(organic("run-b.example.com", 12))));
    const first = await runRankCheck(plan.plan, { fetcher: f, env: ENV, now: Date.parse("2026-12-18T10:00:00Z") });
    expect(first).toMatchObject({ checked: 1, failed: 1 });
    expect(first.lines.find((l) => !l.ok)?.error).toMatch(/Internal Error/);
    expect(getProject(p.value.id)!.ranks.map((r) => r.keyword)).toEqual(["good one"]);
    const better = fake(() => serp(organic("run-b.example.com", 8)));
    const again = planRankCheck(p.value.id, {}, ENV);
    if (!again.ok) throw new Error("plan");
    await runRankCheck(again.plan, { fetcher: better, env: ENV, now: Date.parse("2026-12-19T10:00:00Z") });
    expect(rankRows(getProject(p.value.id)!.ranks)[0]).toMatchObject({ keyword: "good one", latest: 8, previous: 12, change: 4 });
  });

  it("throws, and logs nothing, when no keyword could be looked up (so the charge is refunded)", async () => {
    const p = createProject({ url: "run-c.example.com" });
    if (!p.ok) throw new Error("setup");
    const plan = planRankCheck(p.value.id, { keywords: ["x one", "x two"] }, ENV);
    if (!plan.ok) throw new Error("plan");
    await expect(runRankCheck(plan.plan, { fetcher: fake(() => new Response("{}", { status: 403 })), env: ENV })).rejects.toThrow(/refused/);
    expect(getProject(p.value.id)!.ranks).toHaveLength(0);
  });
});

describe("backlinks", () => {
  it("saves a reading for the project, one per day, and records the cost", async () => {
    const p = createProject({ url: "links.example.com" });
    if (!p.ok) throw new Error("setup");
    const f = (links: number) => fake(() => answer([{ rank: 300, backlinks: links, referring_domains: 40, backlinks_spam_score: 3 }], { cost: 0.02 }));
    const day1 = await refreshBacklinks(p.value.id, { fetcher: f(100), env: ENV, now: Date.parse("2026-12-18T09:00:00Z") });
    expect(day1).toHaveLength(1);
    await refreshBacklinks(p.value.id, { fetcher: f(120), env: ENV, now: Date.parse("2026-12-19T09:00:00Z") });
    const same = await refreshBacklinks(p.value.id, { fetcher: f(130), env: ENV, now: Date.parse("2026-12-19T15:00:00Z") });
    expect(same.map((s) => [s.date, s.backlinks])).toEqual([["2026-12-18", 100], ["2026-12-19", 130]]);
    expect(usageSummary(0).find((u) => u.tool === "seo-geo-backlinks")).toMatchObject({ calls: 3, usd: 0.06 });
  });

  it("explains an empty answer and an unknown project", async () => {
    const p = createProject({ url: "empty.example.com" });
    if (!p.ok) throw new Error("setup");
    await expect(fetchBacklinkSummary("empty.example.com", { fetcher: fake(() => answer([])), env: ENV })).rejects.toThrow(/No backlink data/);
    await expect(refreshBacklinks("prj_nope", { env: ENV })).rejects.toThrow(/not found/);
  });
});
