// AI Visibility runs: each engine's answer is read safely, the business is judged linked / named / absent from the answer text and its cited sites (a look-alike
// domain or an address in the text is not a mention), competitors named are listed, engines that gave no answer are not counted, a failed answer is reported by itself
// and the runs land in the guide's own data so the existing visibility numbers read them. Nothing touches the network: a fake fetcher answers.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "seo-ai-run-"));
process.env.SEO_GEO_PLAYBOOK_PATH = path.join(dir, "playbooks.json");
process.env.SEO_GEO_USAGE_PATH = path.join(dir, "usage.json");

import { brandNames, judgeAnswer, MAX_ANSWERS_PER_RUN, mentions, planAiRun, runAiRun, stemOf } from "../ai-visibility";
import { visibility } from "../playbook/extras";
import { getPlaybook, setData, setProfile } from "../playbook/store";
import { fetchAiAnswer, markdownToText, parseAiAnswer } from "../providers/ai-answers";
import { usageSummary } from "../usage";

const ENV = { DATAFORSEO_LOGIN: "login@example.com", DATAFORSEO_PASSWORD: "s3cret-pass" } as unknown as NodeJS.ProcessEnv;
const NOENV = {} as unknown as NodeJS.ProcessEnv;
const HOST = "zionbeauty.in";

function task(result: unknown, opts: { cost?: number; code?: number; message?: string } = {}): Response {
  return new Response(JSON.stringify({ status_code: 20000, tasks: [{ status_code: opts.code ?? 20000, status_message: opts.message ?? "Ok.", cost: opts.cost ?? 0.004, result: [result] }] }), { status: 200 });
}
const scraper = (markdown: string, ...urls: string[]) => task({ markdown, sources: urls.map((url) => ({ url })) });
const google = (markdown: string | null, ...urls: string[]) => task({ items: [{ type: "organic", domain: "x.com" }, ...(markdown === null ? [] : [{ type: "ai_overview", markdown, references: urls.map((url) => ({ url })) }])] });

let calls: { url: string; body: Record<string, unknown> }[] = [];
const fake = (make: (engine: string, body: Record<string, unknown>) => Response): typeof fetch =>
  (async (url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body))[0] as Record<string, unknown>;
    calls.push({ url: String(url), body });
    const u = String(url);
    return make(u.includes("chat_gpt") ? "chatgpt" : u.includes("gemini") ? "gemini" : "google", body);
  }) as typeof fetch;

const seed = (host: string, prompts: string[], competitors: string[] = []) => {
  setProfile(host, "", competitors);
  setData(host, "prompts", prompts.map((q, i) => ({ id: `pr_prompt${i}xx`, q, tag: "discovery" })));
};
beforeEach(() => { calls = []; });

describe("reading an engine's answer", () => {
  it("takes ChatGPT's text and its cited sites, without citation marks", () => {
    const a = parseAiAnswer({ markdown: "Try **Zion Beauty** [1](https://zionbeauty.in/a) or [Rival](https://rival.com/x). ![logo](https://x.com/i.png)", sources: [{ url: "https://www.zionbeauty.in/a?utm=1#top" }, { url: "ftp://bad.com/x" }, { url: "not a url" }, { url: "https://rival.com/x" }] }, "chatgpt");
    expect(a.answered).toBe(true);
    expect(a.text).toBe("Try Zion Beauty  or Rival.");
    expect(a.domains).toEqual(["zionbeauty.in", "rival.com"]);
  });

  it("finds Google's AI Overview among the results and reads no overview as no answer", () => {
    const a = parseAiAnswer({ items: [{ type: "ai_overview", markdown: "Best is Zion Beauty.", references: [{ url: "https://zionbeauty.in/" }, { url: "https://www.google.com/goto?url=x" }], items: [{ references: [{ url: "https://blog.rival.com/p" }] }] }] }, "google");
    expect(a.domains).toEqual(["zionbeauty.in", "blog.rival.com"]);
    expect(parseAiAnswer({ items: [{ type: "organic", domain: "x.com" }] }, "google")).toMatchObject({ answered: false, text: "" });
    expect(parseAiAnswer(undefined, "chatgpt").answered).toBe(false);
  });

  it("strips formatting and citation pills but keeps link labels", () => {
    expect(markdownToText("## Top\n- **Zion** [site](https://a.com) [1](https://b.com) [a.com](https://a.com)")).toBe("Top\nZion site  ");
  });
});

describe("judging an answer", () => {
  const names = brandNames(HOST, "Zion Beauty");
  const base = { answered: true, urls: [] as string[] };

  it("links when a cited page is on the site, even if the name is not in the prose", () => {
    expect(judgeAnswer({ ...base, text: "Several studios.", domains: ["blog.zionbeauty.in"] }, HOST, names, []).outcome).toBe("linked");
  });
  it("names when the prose says the business, in any case and across line breaks", () => {
    expect(judgeAnswer({ ...base, text: "Many pick zion\nbeauty for brides.", domains: ["rival.com"] }, HOST, names, []).outcome).toBe("mentioned");
  });
  it("is absent when neither, and a look-alike domain or an address in the text is not a mention", () => {
    expect(judgeAnswer({ ...base, text: "Visit https://zionbeauty.in today. Also notzionbeauty.in.", domains: ["notzionbeauty.in"] }, HOST, names, []).outcome).toBe("absent");
  });
  it("lists the competitors an answer names or cites", () => {
    const j = judgeAnswer({ ...base, text: "Glow Studio is popular.", domains: ["kapoorsalon.com"] }, HOST, names, ["Glow Studio", "kapoorsalon.com", "Other Salon"]);
    expect(j.named).toEqual(["Glow Studio", "kapoorsalon.com"]);
  });
  it("does not count very short or whole-word-breaking names", () => {
    expect(mentions("Zionist views", "Zion")).toBe(false);
    expect(mentions("Zion is nice", "Zion")).toBe(true);
    expect(mentions("an ad", "ad")).toBe(false);
    expect(stemOf("www.zion-beauty.co.in")).toBe("zion-beauty");
    expect(brandNames("shop.com", "").includes("shop")).toBe(false);
  });
});

describe("planning a run", () => {
  it("refuses early: no data account, no website, no questions, no engines", () => {
    expect(planAiRun("plan-a.in", {}, NOENV)).toMatchObject({ ok: false, code: "not_configured" });
    expect(planAiRun("", {}, ENV)).toMatchObject({ ok: false, code: "invalid" });
    expect(planAiRun("plan-a.in", {}, ENV)).toMatchObject({ ok: false, code: "invalid", error: expect.stringMatching(/questions/) });
    seed("plan-a.in", ["best makeup artist in pune?"]);
    expect(planAiRun("plan-a.in", { engines: ["bing"] }, ENV)).toMatchObject({ ok: false, error: expect.stringMatching(/engine/) });
  });

  it("asks whole questions only, up to the cap, the least-run first, on every engine by default", () => {
    seed("plan-b.in", Array.from({ length: 8 }, (_, i) => `question number ${i} for the tool?`));
    setData("plan-b.in", "runs", [{ id: "rn_aaaaaaaa", date: "2026-12-01", engine: "chatgpt", promptId: "pr_prompt0xx", outcome: "absent", sources: [], named: [] }]);
    const p = planAiRun("plan-b.in", { country: "US" }, ENV);
    if (!p.ok) throw new Error(p.error);
    expect(p.plan.jobs).toHaveLength(MAX_ANSWERS_PER_RUN);
    expect(new Set(p.plan.jobs.map((j) => j.prompt.id)).size).toBe(4);
    expect(p.plan.jobs.some((j) => j.prompt.id === "pr_prompt0xx")).toBe(false);
    expect(p.plan.location).toBe(2840);
    const one = planAiRun("plan-b.in", { engines: ["gemini"], promptIds: ["pr_prompt3xx"] }, ENV);
    if (!one.ok) throw new Error(one.error);
    expect(one.plan.jobs.map((j) => [j.prompt.id, j.engine])).toEqual([["pr_prompt3xx", "gemini"]]);
  });
});

describe("running", () => {
  it("sends each engine its own request", async () => {
    await fetchAiAnswer({ engine: "chatgpt", prompt: "50% off + more?", location: 2356 }, { fetcher: fake(() => scraper("ok")), env: ENV });
    await fetchAiAnswer({ engine: "gemini", prompt: "q", location: 2356 }, { fetcher: fake(() => scraper("ok")), env: ENV });
    await fetchAiAnswer({ engine: "google", prompt: "q", location: 2356 }, { fetcher: fake(() => google("ok")), env: ENV });
    expect(calls.map((c) => c.url.replace("https://api.dataforseo.com", ""))).toEqual(["/v3/ai_optimization/chat_gpt/llm_scraper/live/advanced", "/v3/ai_optimization/gemini/llm_scraper/live/advanced", "/v3/serp/google/organic/live/advanced"]);
    expect(calls[0].body).toMatchObject({ keyword: "50%25 off %2B more?", location_code: 2356, language_code: "en" });
    expect(calls[2].body).toMatchObject({ depth: 10, load_async_ai_overview: true, resolve_goto_urls: true });
  });

  it("records a run per answer in the guide's data, and the visibility numbers read them", async () => {
    const host = "run-a.in";
    seed(host, ["best bridal makeup artist in pune?", "bridal makeup price in pune?"], ["Glow Studio"]);
    setData(host, "brief", { name: "Run A Beauty" });
    const plan = planAiRun(host, { engines: ["chatgpt", "google"] }, ENV);
    if (!plan.ok) throw new Error(plan.error);
    const f = fake((engine, b) => {
      if (engine === "google") return b.keyword === "bridal makeup price in pune?" ? google(null) : google("Choose Run A Beauty.", "https://run-a.in/bridal");
      return b.keyword === "bridal makeup price in pune?" ? scraper("Glow Studio charges the least.", "https://glowstudio.com") : scraper("Run A Beauty is popular.", "https://rival.com");
    });
    const rep = await runAiRun(plan.plan, { fetcher: f, env: ENV, now: Date.parse("2026-12-19T10:00:00Z") });
    expect(rep).toMatchObject({ recorded: 3, unanswered: 1, failed: 0 });
    const runs = getPlaybook(host).data.runs;
    expect(runs).toHaveLength(3);
    expect(runs.find((r) => r.engine === "google")).toMatchObject({ outcome: "linked", date: "2026-12-19", sources: ["run-a.in"] });
    expect(runs.filter((r) => r.engine === "chatgpt").map((r) => r.outcome).sort()).toEqual(["absent", "mentioned"]);
    expect(runs.find((r) => r.named.length)?.named).toEqual(["Glow Studio"]);
    expect(visibility(runs, getPlaybook(host).data.prompts).all).toMatchObject({ runs: 3, linked: 1, mentioned: 1, absent: 1, rate: 67 });
    expect(usageSummary(0).find((u) => u.tool === "seo-geo-ai-run")).toMatchObject({ units: 4, usd: 0.016 });
  });

  it("reports an answer that failed, and records the others", async () => {
    const host = "run-b.in";
    seed(host, ["which makeup artist should i book?"]);
    const plan = planAiRun(host, {}, ENV);
    if (!plan.ok) throw new Error(plan.error);
    const f = fake((engine) => (engine === "gemini" ? task(null, { code: 50000, message: "Internal Error." }) : engine === "google" ? google("Nothing about it.") : scraper("Nothing about it.")));
    const rep = await runAiRun(plan.plan, { fetcher: f, env: ENV });
    expect(rep).toMatchObject({ recorded: 2, failed: 1 });
    expect(rep.lines.find((l) => !l.ok)).toMatchObject({ engine: "gemini", error: expect.stringMatching(/Internal Error/) });
  });

  it("throws, and records nothing, when no engine answered (so the charge is refunded)", async () => {
    const host = "run-c.in";
    seed(host, ["is there a good makeup artist near me?"]);
    const plan = planAiRun(host, { engines: ["google"] }, ENV);
    if (!plan.ok) throw new Error(plan.error);
    await expect(runAiRun(plan.plan, { fetcher: fake(() => google(null)), env: ENV })).rejects.toThrow(/gave an answer/);
    const bad = planAiRun(host, { engines: ["chatgpt"] }, ENV);
    if (!bad.ok) throw new Error(bad.error);
    await expect(runAiRun(bad.plan, { fetcher: fake(() => new Response("{}", { status: 403 })), env: ENV })).rejects.toThrow(/refused/);
    expect(getPlaybook(host).data.runs).toHaveLength(0);
  });
});
