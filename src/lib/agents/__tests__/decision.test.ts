// The Decision model: when an agent's main model cannot answer (quota, rate limit, refused key, timeout, server error) the call moves on to the
// next model in its chain by itself, the failed model rests for a while, and an admin can see and change all of it.

import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "agent-decision-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json");
const was = { a: process.env.ANTHROPIC_API_KEY, o: process.env.OPENAI_API_KEY, u: process.env.OMNIROUTE_BASE_URL, k: process.env.OMNIROUTE_API_KEY, m: process.env.OMNIROUTE_DEFAULT_MODEL, b: process.env.OPENAI_BASE_URL };
delete process.env.OMNIROUTE_BASE_URL; delete process.env.OMNIROUTE_API_KEY; delete process.env.OMNIROUTE_DEFAULT_MODEL; delete process.env.OPENAI_BASE_URL;
process.env.ANTHROPIC_API_KEY = "sk-ant-test-0000";
process.env.OPENAI_API_KEY = "sk-openai-test-0000";
afterAll(() => { for (const [k, v] of [["ANTHROPIC_API_KEY", was.a], ["OPENAI_API_KEY", was.o], ["OMNIROUTE_BASE_URL", was.u], ["OMNIROUTE_API_KEY", was.k], ["OMNIROUTE_DEFAULT_MODEL", was.m], ["OPENAI_BASE_URL", was.b]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });

const D = await import("../decision");
const P = await import("../provider");
const K = await import("../keys");
const store = await import("../store");

const admin = { id: "a1", email: "admin@example.com" };
const CLAUDE_AGENT = "ai-ads-promote";
const OPENAI_AGENT = "icp-persona-writer";
const MAIN = "https://api.anthropic.com/v1/messages";
const body = JSON.stringify({ model: "claude-sonnet-5-5", max_tokens: 100, system: "be brief", messages: [{ role: "user", content: "hi" }] });
const init = (): RequestInit => ({ method: "POST", body });
const claudeOk = (t = "from claude") => new Response(JSON.stringify({ content: [{ type: "text", text: t }], usage: { input_tokens: 5, output_tokens: 6 } }), { status: 200 });
const openaiOk = (t = "from openai") => new Response(JSON.stringify({ choices: [{ message: { content: t } }], usage: { prompt_tokens: 3, completion_tokens: 4 } }), { status: 200 });
const fail = (status: number) => () => new Response("nope", { status });

/** Routes fetch by URL: Anthropic and OpenAI each answer with what the test gives. Returns every call made (url and the sent model). */
function stub(on: { claude?: () => Response; openai?: () => Response }) {
  const calls: { url: string; model: string; key: string }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const sent = JSON.parse(String(init?.body ?? "{}"));
    const h = (init?.headers ?? {}) as Record<string, string>;
    const u = String(url);
    calls.push({ url: u, model: sent.model, key: h["x-api-key"] ?? h.authorization ?? "" });
    if (u.includes("anthropic.com")) return (on.claude ?? claudeOk)();
    if (u.includes("openai.com")) return (on.openai ?? openaiOk)();
    return new Response("?", { status: 500 });
  }));
  return calls;
}

beforeEach(() => { D.clearCooldowns(); });
afterEach(() => {
  vi.unstubAllGlobals();
  process.env.ANTHROPIC_API_KEY = "sk-ant-test-0000";
  process.env.OPENAI_API_KEY = "sk-openai-test-0000";
  for (const s of [CLAUDE_AGENT, OPENAI_AGENT]) store.setDecision(s, { enabled: true, mode: "auto", cooldownMin: 10 }, admin);
});

describe("cooldowns", () => {
  it("rest a model by what went wrong", () => {
    expect(D.cooldownMs("429", 10)).toBe(10 * 60_000);
    expect(D.cooldownMs("401", 10)).toBe(30 * 60_000);
    expect(D.cooldownMs("503", 10)).toBe(2 * 60_000);
    expect(D.cooldownMs("timeout", 10)).toBe(2 * 60_000);
    expect(D.cooldownMs("400", 10)).toBe(0); // a bad request is the request's fault, not the model's
    expect(D.cooldownMs("404", 10)).toBe(0);
  });

  it("expire on their own, and a refused key rests the whole provider", () => {
    D.noteFailure("openai", "gpt-4o", "429", 10, 1_000);
    expect(D.isCoolingDown("openai", "gpt-4o", 1_000 + 9 * 60_000)).toBe(true);
    expect(D.isCoolingDown("openai", "gpt-4o", 1_000 + 10 * 60_000 + 1)).toBe(false);
    expect(D.isCoolingDown("openai", "gpt-4o-mini", 2_000)).toBe(false); // another model of the same provider is not resting
    D.noteFailure("claude", "claude-sonnet-5-5", "401", 10, 5_000);
    expect(D.isCoolingDown("claude", "claude-opus-5-5", 6_000)).toBe(true);
    expect(D.clearCooldowns("claude")).toBe(1);
    expect(D.isCoolingDown("claude", "claude-sonnet-5-5", 6_000)).toBe(false);
  });
});

describe("the chain", () => {
  it("is automatic: every other provider that has a key", () => {
    expect(D.decisionSteps(CLAUDE_AGENT).map((s) => s.provider)).toEqual(["openai"]);
    expect(K.providerFor(OPENAI_AGENT)).toBe("openai");
    expect(D.decisionSteps(OPENAI_AGENT).map((s) => s.provider)).toEqual(["claude"]);
    delete process.env.OPENAI_API_KEY;
    expect(D.decisionSteps(CLAUDE_AGENT)).toEqual([]); // no key for the other provider: nothing to move to
  });

  it("skips models that are resting, and is empty when switched off", () => {
    D.noteFailure("openai", K.openaiSettings().model, "429");
    expect(D.decisionSteps(CLAUDE_AGENT)).toEqual([]);
    D.clearCooldowns();
    expect(store.setDecision(CLAUDE_AGENT, { enabled: false }, admin).ok).toBe(true);
    expect(D.decisionSteps(CLAUDE_AGENT)).toEqual([]);
  });

  it("follows the admin's own list in order, and never repeats the main model", () => {
    expect(store.setDecision(CLAUDE_AGENT, { mode: "custom", steps: [{ provider: "openai", model: "gpt-4o-mini" }, { provider: "claude", model: "claude-haiku-5-5" }, { provider: "openai", model: "gpt-4o-mini" }] }, admin).ok).toBe(true);
    expect(D.decisionSteps(CLAUDE_AGENT, "claude-sonnet-5-5").map((s) => `${s.provider}:${s.model}`)).toEqual(["openai:gpt-4o-mini", "claude:claude-haiku-5-5"]);
    expect(D.decisionSteps(CLAUDE_AGENT, "claude-haiku-5-5").map((s) => s.provider)).toEqual(["openai"]);
  });

  it("refuses a bad setting with the reason", () => {
    expect(store.setDecision(CLAUDE_AGENT, { mode: "custom", steps: [] }, admin)).toMatchObject({ ok: false });
    expect(store.setDecision(CLAUDE_AGENT, { steps: [{ provider: "gemini", model: "" }] }, admin)).toMatchObject({ ok: false });
    expect(store.setDecision(CLAUDE_AGENT, { steps: [{ provider: "openai", model: "https://evil.example/x y" }] }, admin)).toMatchObject({ ok: false });
    expect(store.setDecision(CLAUDE_AGENT, { steps: Array.from({ length: 5 }, () => ({ provider: "openai", model: "" })) }, admin)).toMatchObject({ ok: false });
    expect(store.setDecision(CLAUDE_AGENT, { cooldownMin: 0 }, admin)).toMatchObject({ ok: false });
    expect(store.setDecision("no-such-agent", { enabled: true }, admin)).toMatchObject({ ok: false, status: 404 });
    expect(store.getDecision(CLAUDE_AGENT).mode).toBe("auto"); // nothing was saved
  });
});

describe("failover through modelFetch", () => {
  it("moves a Claude agent to OpenAI when Claude is out of quota, and tags the answer", async () => {
    const calls = stub({ claude: fail(429) });
    const res = await P.modelFetch(CLAUDE_AGENT)(MAIN, init());
    expect(res.status).toBe(200);
    expect((await res.json()).content[0].text).toBe("from openai");
    expect(P.runTags(res)).toMatchObject({ engine: "provider-backup", backupModel: K.openaiSettings().model, failoverReason: "429" });
    expect(calls.map((c) => c.url.includes("anthropic") ? "claude" : "openai")).toEqual(["claude", "openai"]);
    expect(calls[1].key).toBe("Bearer sk-openai-test-0000");
  });

  it("then goes straight to OpenAI while Claude rests, without asking Claude again", async () => {
    stub({ claude: fail(429) });
    await P.modelFetch(CLAUDE_AGENT)(MAIN, init());
    const calls = stub({ claude: fail(429) });
    const res = await P.modelFetch(CLAUDE_AGENT)(MAIN, init());
    expect((await res.json()).content[0].text).toBe("from openai");
    expect(calls.every((c) => c.url.includes("openai.com"))).toBe(true);
    expect(D.coolingNow().some((c) => c.provider === "claude" && c.why === "429")).toBe(true);
  });

  it("moves an OpenAI agent to Claude, with Claude's own key and model", async () => {
    const calls = stub({ openai: fail(429) });
    const res = await P.modelFetch(OPENAI_AGENT)("https://api.openai.com/v1/chat/completions", { method: "POST", body: JSON.stringify({ model: "gpt-4o", max_tokens: 50, system: "s", messages: [{ role: "user", content: "hi" }] }) });
    expect((await res.json()).content[0].text).toBe("from claude");
    expect(P.runTags(res)).toMatchObject({ engine: "provider-backup", backupModel: "claude-sonnet-5-5" });
    const claudeCall = calls.find((c) => c.url.includes("anthropic.com"));
    expect(claudeCall?.key).toBe("sk-ant-test-0000");
    expect(claudeCall?.model).toBe("claude-sonnet-5-5");
  });

  it("tries each model once, in order, and hands back the original answer when none can answer", async () => {
    store.setDecision(CLAUDE_AGENT, { mode: "custom", steps: [{ provider: "openai", model: "gpt-4o" }, { provider: "openai", model: "gpt-4o-mini" }] }, admin);
    const calls = stub({ claude: fail(503), openai: fail(500) });
    const res = await P.modelFetch(CLAUDE_AGENT)(MAIN, init());
    expect(res.status).toBe(503);
    expect(calls.map((c) => c.model)).toEqual(["claude-sonnet-5-5", "gpt-4o", "gpt-4o-mini"]);
  });

  it("does nothing when it is switched off, and never for a request bug", async () => {
    store.setDecision(CLAUDE_AGENT, { enabled: false }, admin);
    let calls = stub({ claude: fail(429) });
    expect((await P.modelFetch(CLAUDE_AGENT)(MAIN, init())).status).toBe(429);
    expect(calls).toHaveLength(1);
    store.setDecision(CLAUDE_AGENT, { enabled: true }, admin);
    calls = stub({ claude: fail(400) });
    expect((await P.modelFetch(CLAUDE_AGENT)(MAIN, init())).status).toBe(400);
    expect(calls).toHaveLength(1);
  });

  it("covers callers that are not on modelFetch (the shared writer): backupAnswer asks the chain first", async () => {
    stub({});
    const r = await P.backupAnswer(CLAUDE_AGENT, { system: "s", user: "write", maxTokens: 100 }, "429", undefined, "claude-sonnet-5-5");
    expect(r).toMatchObject({ text: "from openai", via: "openai", reason: "429" });
  });
});
