// How the SEO tool reaches its data: DataForSEO directly, or treg.to (the route open-seo offers when there is no DataForSEO account), with treg taking over when the
// DataForSEO account itself is refused. Refusals are explained in plain words and never contain a secret. A fake fetcher answers: no network.

import { describe, expect, it } from "vitest";
import { dfsPost, providerConfigured } from "../providers/dataforseo";
import { clearResearchCache, researchKeywords } from "../keywords/research";
import { ACCOUNT_REFUSED, dataConfigured, dfsFetch, explainRefusal } from "../providers/transport";

const DIRECT = { DATAFORSEO_LOGIN: "me@example.com", DATAFORSEO_PASSWORD: "pw-secret-1" } as unknown as NodeJS.ProcessEnv;
const TREG = { TREG_API_TOKEN: "treg-secret-2" } as unknown as NodeJS.ProcessEnv;
const BOTH = { ...DIRECT, ...TREG } as unknown as NodeJS.ProcessEnv;
const NONE = {} as unknown as NodeJS.ProcessEnv;

const ok = (items: unknown[]) => new Response(JSON.stringify({ status_code: 20000, tasks: [{ status_code: 20000, cost: 0.01, result: [{ items }] }] }), { status: 200 });
const paused = () => new Response(JSON.stringify({ status_code: 20000, tasks: [{ status_code: 40201, status_message: "We noticed some unusual activity in your DataForSEO account, so we\u2019ve temporarily paused access", result: null }] }), { status: 200 });
const kw = (term: string) => ({ keyword: term, keyword_info: { search_volume: 900, cpc: 1.2, competition: 0.3 }, keyword_properties: { keyword_difficulty: 22 } });

type Call = { url: string; headers: Record<string, string> };
function recorder(answers: (c: Call, n: number) => Response): { fetcher: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetcher = ((url: string | URL | Request, init?: RequestInit) => {
    const c: Call = { url: String(url), headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v])) };
    calls.push(c);
    return Promise.resolve(answers(c, calls.length));
  }) as typeof fetch;
  return { fetcher, calls };
}
const send = (env: NodeJS.ProcessEnv, fetcher: typeof fetch) => dfsFetch({ path: "/v3/dataforseo_labs/google/keyword_suggestions/live", body: [{ keyword: "soap" }], timeoutMs: 5000, env, fetcher });

describe("which route is used", () => {
  it("is configured with either route, and not with neither", () => {
    expect(dataConfigured(DIRECT)).toBe(true);
    expect(dataConfigured(TREG)).toBe(true);
    expect(dataConfigured(NONE)).toBe(false);
    expect(providerConfigured(TREG)).toBe(true);
  });

  it("goes straight to DataForSEO with the account login when only that is set", async () => {
    const r = recorder(() => ok([kw("soap")]));
    await send(DIRECT, r.fetcher);
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0].url).toBe("https://api.dataforseo.com/v3/dataforseo_labs/google/keyword_suggestions/live");
    expect(r.calls[0].headers.authorization).toMatch(/^Basic /);
    expect(r.calls[0].headers["x-treg-token"]).toBeUndefined();
  });

  it("goes to treg with its token, and no DataForSEO login, when only treg is set", async () => {
    const r = recorder(() => ok([kw("soap")]));
    await send(TREG, r.fetcher);
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0].url).toBe("https://treg.to/call/dataforseo/dataforseo_labs/google/keyword_suggestions/live");
    expect(r.calls[0].headers["x-treg-token"]).toBe("treg-secret-2");
    expect(r.calls[0].headers.authorization).toBeUndefined();
  });

  it("asks only DataForSEO when both are set and it answers", async () => {
    const r = recorder(() => ok([kw("soap")]));
    await send(BOTH, r.fetcher);
    expect(r.calls.map((c) => c.url.includes("treg.to"))).toEqual([false]);
  });

  it("lets treg take over when the DataForSEO account is paused, and gives treg's answer", async () => {
    const r = recorder((c) => (c.url.includes("treg.to") ? ok([kw("soap")]) : paused()));
    const res = await send(BOTH, r.fetcher);
    expect(r.calls.map((c) => c.url.includes("treg.to"))).toEqual([false, true]);
    expect(JSON.stringify(await res.json())).toContain("soap");
  });

  it("does not ask treg when DataForSEO failed for a reason that is not about the account", async () => {
    const r = recorder(() => new Response(JSON.stringify({ status_code: 20000, tasks: [{ status_code: 40501, status_message: "Invalid Field: 'x'." }] }), { status: 200 }));
    await send(BOTH, r.fetcher);
    expect(r.calls).toHaveLength(1);
    expect(ACCOUNT_REFUSED.has(40501)).toBe(false);
  });

  it("turns treg's own refusals into plain answers in DataForSEO's shape", async () => {
    const refuse = (status: number) => new Response("{}", { status, headers: { "x-treg-error": "1" } });
    const pay = await (await send(TREG, recorder(() => refuse(402)).fetcher)).json() as { tasks: { status_code: number; status_message: string }[] };
    expect(pay.tasks[0].status_code).toBe(40200);
    expect(pay.tasks[0].status_message).toMatch(/balance is empty/i);
    const bad = await (await send(TREG, recorder(() => refuse(401)).fetcher)).json() as { tasks: { status_message: string }[] };
    expect(bad.tasks[0].status_message).toMatch(/TREG_API_TOKEN/);
    // A 402 from DataForSEO itself (no treg mark) passes through untouched.
    expect((await send(TREG, recorder(() => new Response("{}", { status: 402 })).fetcher)).status).toBe(402);
  });
});

describe("what the user is told", () => {
  it("explains a paused account with what to do, and offers treg when it is not set up", () => {
    const said = explainRefusal(40201, "We noticed some unusual activity", DIRECT);
    expect(said).toMatch(/paused/i);
    expect(said).toContain("support@dataforseo.com");
    expect(said).toContain("TREG_API_TOKEN");
    expect(explainRefusal(40201, "", BOTH)).not.toContain("TREG_API_TOKEN");
    expect(explainRefusal(40101, "", DIRECT)).toMatch(/login/i);
    expect(explainRefusal(40200, "", DIRECT)).toMatch(/balance/i);
    expect(explainRefusal(40501, "Invalid Field", DIRECT)).toBe("Invalid Field");
    expect(explainRefusal(null, "", DIRECT)).toBe("");
  });

  it("never puts a password or a token in a message", () => {
    for (const code of [40201, 40101, 40200, 40501, null]) for (const env of [DIRECT, TREG, BOTH]) {
      const m = explainRefusal(code, "x", env);
      expect(m).not.toContain("pw-secret-1");
      expect(m).not.toContain("treg-secret-2");
    }
  });

  it("Keyword Research reports a paused account in plain words and returns no rows", async () => {
    clearResearchCache();
    const r = recorder(() => paused());
    const out = await researchKeywords({ keyword: "soap", country: "IN", source: "phrase", limit: 50 }, DIRECT, Date.now(), r.fetcher);
    expect(out.rows).toEqual([]);
    expect(out.problem).toMatch(/paused/i);
    expect(out.problem).toContain("support@dataforseo.com");
    expect(out.problem).not.toContain("\u2019");
  });

  it("Keyword Research gets its numbers from treg when DataForSEO is paused", async () => {
    clearResearchCache();
    const r = recorder((c) => (c.url.includes("treg.to") ? ok([kw("soap bars")]) : paused()));
    const out = await researchKeywords({ keyword: "soap", country: "IN", source: "phrase", limit: 50 }, BOTH, Date.now(), r.fetcher);
    expect(out.problem).toBe("");
    expect(out.rows[0]).toMatchObject({ term: "soap bars", volume: 900, difficulty: 22 });
  });

  it("rank and backlink calls explain a paused account the same way", async () => {
    await expect(dfsPost("/v3/serp/google/organic/live/advanced", [{}], { env: DIRECT, fetcher: recorder(() => paused()).fetcher })).rejects.toThrow(/paused/i);
    const viaTreg = recorder((c) => (c.url.includes("treg.to") ? ok([{ x: 1 }]) : paused()));
    const out = await dfsPost("/v3/serp/google/organic/live/advanced", [{}], { env: BOTH, fetcher: viaTreg.fetcher });
    expect(out.result).toHaveLength(1);
  });
});
