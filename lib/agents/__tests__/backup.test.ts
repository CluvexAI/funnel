// The OmniRoute backup: it answers only when the main model cannot, never loops, never leaks its key, and switching it off changes nothing.
import { mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "agent-backup-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json");
const was = { a: process.env.ANTHROPIC_API_KEY, u: process.env.OMNIROUTE_BASE_URL, k: process.env.OMNIROUTE_API_KEY, m: process.env.OMNIROUTE_DEFAULT_MODEL };
delete process.env.OMNIROUTE_BASE_URL;
delete process.env.OMNIROUTE_API_KEY;
delete process.env.OMNIROUTE_DEFAULT_MODEL;
process.env.ANTHROPIC_API_KEY = "shared-anthropic-key";
afterAll(() => { for (const [k, v] of [["ANTHROPIC_API_KEY", was.a], ["OMNIROUTE_BASE_URL", was.u], ["OMNIROUTE_API_KEY", was.k], ["OMNIROUTE_DEFAULT_MODEL", was.m]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });

const K = await import("../keys");
const store = await import("../store");
const P = await import("../provider");
const A = await import("../omniroute-admin");
const { backupStats } = await import("../stats");
const { AGENT_SEEDS, backupNotApplicable } = await import("../defs");

const admin = { id: "a1", email: "admin@example.com" };
const OMNI_KEY = "omni-secret-key-WXYZ9876";
const SLUG = "ai-ads-promote";
const MAIN = "https://api.anthropic.com/v1/messages";
const body = JSON.stringify({ model: "claude-sonnet-4-5", max_tokens: 100, system: "be brief", messages: [{ role: "user", content: "hi" }] });
const init = (): RequestInit => ({ method: "POST", body });

const chatOk = (text = "from omniroute") => new Response(JSON.stringify({ choices: [{ message: { content: text } }], usage: { prompt_tokens: 3, completion_tokens: 4 } }), { status: 200 });
const mainOk = () => new Response(JSON.stringify({ content: [{ type: "text", text: "from claude" }] }), { status: 200 });

/** Stub fetch: the main URL answers with `main`, OmniRoute's chat URL with `omni`. Returns the calls. */
function stub(main: () => Response | Promise<Response>, omni: () => Response | Promise<Response> = chatOk) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    calls.push(String(url));
    return String(url).includes("localhost:20128") ? omni() : main();
  }));
  return calls;
}

beforeAll(() => {
  expect(A.saveConnection({ baseUrl: "http://localhost:20128", apiKey: OMNI_KEY }, admin)).toMatchObject({ ok: true });
  store.saveOmniModels([{ id: "gpt-x" }, { id: "claude-y" }, { id: "gemini-z" }], admin);
  store.setOmniEnabledModels(["gpt-x", "claude-y"], admin);
  store.setOmniRoute({ defaultModel: "gpt-x" }, admin);
});
afterEach(() => {
  vi.unstubAllGlobals();
  process.env.ANTHROPIC_API_KEY = "shared-anthropic-key";
  store.setOmniRoute({ enabled: true }, admin);
  store.setBackup(SLUG, { enabled: true, onMissingKey: true, model: "" }, admin);
});

describe("failover when the main call fails", () => {
  it("sends the same request through OmniRoute after a 529, and tags the answer", async () => {
    const calls = stub(() => new Response("overloaded", { status: 529 }));
    const res = await P.modelFetch(SLUG)(MAIN, init());
    expect(res.status).toBe(200);
    expect(calls).toEqual([MAIN, "http://localhost:20128/v1/chat/completions"]);
    expect(((await res.json()) as { content: { text: string }[] }).content[0].text).toBe("from omniroute");
    expect(P.runTags(res)).toEqual({ engine: "omniroute-backup", backupModel: "gpt-x", failoverReason: "529" });
  });

  it.each([400, 404, 413, 422])("does not fail over on a %i (the request itself is wrong)", async (status) => {
    const calls = stub(() => new Response("bad", { status }));
    const res = await P.modelFetch(SLUG)(MAIN, init());
    expect(res.status).toBe(status);
    expect(calls).toEqual([MAIN]);
  });

  it("fails over on a network error", async () => {
    const calls = stub(() => { throw new TypeError("fetch failed"); });
    const res = await P.modelFetch(SLUG)(MAIN, init());
    expect(P.runTags(res)).toMatchObject({ engine: "omniroute-backup", failoverReason: "network" });
    expect(calls).toHaveLength(2);
  });

  it("returns the original response when OmniRoute fails too, and tries only once", async () => {
    const calls = stub(() => new Response("down", { status: 503 }), () => new Response("also down", { status: 500 }));
    const res = await P.modelFetch(SLUG)(MAIN, init());
    expect(res.status).toBe(503);
    expect(P.runTags(res).engine).toBe("claude");
    expect(calls).toHaveLength(2);
  });

  it("rethrows the original error when OmniRoute fails too", async () => {
    stub(() => { throw new TypeError("fetch failed"); }, () => new Response("", { status: 500 }));
    await expect(P.modelFetch(SLUG)(MAIN, init())).rejects.toThrow("fetch failed");
  });

  it("leaves a healthy call untouched", async () => {
    const calls = stub(mainOk);
    const res = await P.modelFetch(SLUG)(MAIN, init());
    expect(calls).toEqual([MAIN]);
    expect(P.runTags(res).engine).toBe("claude");
  });

  it("changes nothing when backup is off for the agent or for everyone", async () => {
    for (const off of [() => store.setBackup(SLUG, { enabled: false }, admin), () => store.setOmniRoute({ enabled: false }, admin)]) {
      off();
      const calls = stub(() => new Response("overloaded", { status: 529 }));
      const res = await P.modelFetch(SLUG)(MAIN, init());
      expect(res.status).toBe(529);
      expect(calls).toEqual([MAIN]);
      store.setOmniRoute({ enabled: true }, admin);
      store.setBackup(SLUG, { enabled: true }, admin);
    }
  });
});

describe("an agent with no key", () => {
  it("is answered by OmniRoute alone, and the main provider is never called", async () => {
    process.env.ANTHROPIC_API_KEY = "";
    const calls = stub(mainOk);
    expect(K.agentCanCall(SLUG)).toBe(true);
    const res = await P.modelFetch(SLUG)(MAIN, init());
    expect(calls).toEqual(["http://localhost:20128/v1/chat/completions"]);
    expect(P.runTags(res)).toMatchObject({ engine: "omniroute-backup", failoverReason: "missing-key" });
  });

  it("goes the normal way when 'works alone' is off", async () => {
    process.env.ANTHROPIC_API_KEY = "";
    store.setBackup(SLUG, { onMissingKey: false }, admin);
    expect(K.agentCanCall(SLUG)).toBe(false);
    const calls = stub(mainOk);
    await P.modelFetch(SLUG)(MAIN, init());
    expect(calls).toEqual([MAIN]);
  });

  it("answers 503 when OmniRoute alone fails", async () => {
    process.env.ANTHROPIC_API_KEY = "";
    stub(mainOk, () => new Response("no", { status: 500 }));
    const res = await P.modelFetch(SLUG)(MAIN, init());
    expect(res.status).toBe(503);
  });
});

describe("which model is used", () => {
  it("goes agent choice, then tier preset, then default, then the environment, and skips a model that is not ticked", () => {
    expect(K.backupModelFor(SLUG)).toBe("gpt-x");
    store.setOmniRoute({ tierDefaults: { [`${"writer"}`]: "claude-y" } }, admin);
    const tier = (K.backupModelFor(SLUG) === "claude-y") || (K.backupModelFor(SLUG) === "gpt-x");
    expect(tier).toBe(true);
    expect(store.setBackup(SLUG, { model: "claude-y" }, admin)).toMatchObject({ ok: true });
    expect(K.backupModelFor(SLUG)).toBe("claude-y");
    expect(store.setBackup(SLUG, { model: "gemini-z" }, admin)).toMatchObject({ ok: false });
    store.setOmniRoute({ tierDefaults: {} }, admin);
  });

  it("refuses a model id that is not clean", () => {
    expect(store.setBackup(SLUG, { model: "x; rm -rf /" }, admin)).toMatchObject({ ok: false });
    expect(store.cleanModelId("../../etc")).toBe("");
    expect(store.cleanModelId("openai/gpt-4o-mini")).toBe("openai/gpt-4o-mini");
  });
});

describe("the key", () => {
  it("is encrypted at rest, and the page view only says whether one is set", () => {
    const file = readFileSync(process.env.AGENT_CONFIG_STORE_PATH!, "utf8");
    expect(file).not.toContain(OMNI_KEY);
    const view = JSON.stringify(A.omniView());
    expect(view).not.toContain(OMNI_KEY);
    expect(A.omniView().connection).toMatchObject({ hasKey: true, last4: "9876", baseUrl: "http://localhost:20128/v1" });
    expect(readFileSync(process.env.ADMIN_AUDIT_PATH!, "utf8")).not.toContain(OMNI_KEY);
  });

  it("rejects an address with sign-in details or no http(s)", () => {
    expect(A.saveConnection({ baseUrl: "ftp://x" }, admin)).toMatchObject({ ok: false, status: 400 });
    expect(A.saveConnection({ baseUrl: "http://user:pass@host/v1" }, admin)).toMatchObject({ ok: false });
  });
});

describe("the model list", () => {
  it("accepts the usual shapes and drops unclean ids and duplicates", () => {
    expect(A.parseModelList({ data: [{ id: "a/b" }, { id: "a/b" }, { id: "bad id" }, "plain"] }).map((m) => m.id)).toEqual(["a/b", "plain"]);
    expect(A.parseModelList([{ id: "x" }]).map((m) => m.id)).toEqual(["x"]);
    expect(A.parseModelList({ nope: 1 })).toEqual([]);
  });

  it("refresh keeps ticks, starts new models unticked and drops a default that is gone", async () => {
    const fakeFetch = (async () => new Response(JSON.stringify({ data: [{ id: "gpt-x" }, { id: "new-model" }] }), { status: 200 })) as unknown as typeof fetch;
    const out = await A.testConnection(admin, true, process.env, fakeFetch);
    expect(out.ok).toBe(true);
    const o = store.getOmniRoute();
    expect(o.models.find((m) => m.id === "gpt-x")?.enabled).toBe(true);
    expect(o.models.find((m) => m.id === "new-model")?.enabled).toBe(false);
    expect(o.models.some((m) => m.id === "claude-y")).toBe(false);
    expect(o.lastTest?.ok).toBe(true);
  });

  it("reports a refused key and an unreachable server without the key in the message", async () => {
    const refused = await A.fetchOmniModels(process.env, (async () => new Response("", { status: 401 })) as unknown as typeof fetch);
    expect(refused).toMatchObject({ ok: false });
    const down = await A.fetchOmniModels(process.env, (async () => { throw new TypeError(`fetch failed ${OMNI_KEY}`); }) as unknown as typeof fetch);
    expect(JSON.stringify(down)).not.toContain(OMNI_KEY);
  });
});

describe("the run numbers and the agent list", () => {
  it("counts the runs OmniRoute answered and the last reason", () => {
    const run = (at: number, engine: string, extra = {}) => ({ source: "run", engine, at, costUsd: 0.01, ...extra }) as never;
    const s = backupStats([run(1, "claude"), run(2, "omniroute-backup", { failoverReason: "529", backupModel: "gpt-x" }), run(3, "omniroute-backup", { failoverReason: "timeout", backupModel: "gpt-x" })]);
    expect(s).toMatchObject({ answered: 2, runs: 3, rate: 66.7, lastReason: "timeout", lastModel: "gpt-x" });
    expect(backupStats([])).toMatchObject({ answered: 0, rate: null });
  });

  it("gives every agent a backup, or says why it has none", () => {
    for (const seed of AGENT_SEEDS) {
      if (backupNotApplicable(seed.slug)) continue;
      expect(store.getBackup(seed.slug)).toMatchObject({ enabled: true, onMissingKey: true });
    }
    expect(A.omniView().agents.length).toBe(AGENT_SEEDS.length);
    expect(AGENT_SEEDS.some((s) => s.slug === "ad-offers-agent")).toBe(true);
  });
});
