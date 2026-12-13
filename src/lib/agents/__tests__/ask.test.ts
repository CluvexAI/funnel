// "Ask this agent": one message, the agent's own reply, from its own provider; clear reasons when there is none; logged as a test call.

import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "agent-ask-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json");
const was = { a: process.env.ANTHROPIC_API_KEY, o: process.env.OPENAI_API_KEY };
process.env.ANTHROPIC_API_KEY = "shared-anthropic-key";
process.env.OPENAI_API_KEY = "";
afterAll(() => { for (const [k, v] of [["ANTHROPIC_API_KEY", was.a], ["OPENAI_API_KEY", was.o]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });

const { askAgent, MAX_ASK_CHARS } = await import("../ask");
const store = await import("../store");
const K = await import("../keys");

const admin = { id: "a1", email: "admin@example.com" };
const A = "ai-ads-promote";

const reply = (text: string, extra: Record<string, unknown> = {}) => async () => new Response(JSON.stringify({ content: [{ type: "text", text }], usage: { input_tokens: 120, output_tokens: 30 }, ...extra }), { status: 200 });
const fail = (status: number, message: string) => async () => new Response(JSON.stringify({ error: { message } }), { status });

describe("asking an agent", () => {
  it("returns the agent's reply with the model, version, tokens and cost", async () => {
    const seen: { body: Record<string, unknown> }[] = [];
    const out = await askAgent(A, { message: "Write one offer for a dentist." }, { fetchImpl: (async (_u: unknown, init?: RequestInit) => { seen.push({ body: JSON.parse(String(init?.body)) }); return reply("Free check-up this month.")(); }) as typeof fetch });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.result).toMatchObject({ reply: "Free check-up this month.", error: "", mode: "model", provider: "claude", tokensIn: 120, tokensOut: 30, which: "live" });
    expect(out.result.costUsd).toBeGreaterThan(0);
    expect(out.result.model).toMatch(/^claude/);
    // The agent's own prompt is sent, and the user's message with it.
    expect(String(seen[0].body.system).length).toBeGreaterThan(100);
    expect(seen[0].body.messages).toEqual([{ role: "user", content: "Write one offer for a dentist." }]);
  });

  it("refuses an empty or oversized message and an unknown agent", async () => {
    expect(await askAgent(A, { message: "   " })).toMatchObject({ ok: false, status: 400 });
    expect(await askAgent(A, { message: "x".repeat(MAX_ASK_CHARS + 1) })).toMatchObject({ ok: false, status: 400 });
    expect(await askAgent("nope", { message: "hi" })).toMatchObject({ ok: false, status: 404 });
  });

  it("says why there is no reply: a refused key, an unknown model, a rate limit, a server problem", async () => {
    const ask = async (f: () => Promise<Response>) => { const o = await askAgent(A, { message: "hi" }, { fetchImpl: f as typeof fetch }); return o.ok ? o.result : null; };
    expect((await ask(fail(401, "invalid x-api-key")))?.error).toMatch(/refused the key \(401\).*invalid x-api-key/);
    expect((await ask(fail(404, "model: nope")))?.error).toMatch(/does not know that model/);
    expect((await ask(fail(429, "slow down")))?.error).toMatch(/rate or quota limit/);
    expect((await ask(fail(529, "overloaded")))?.error).toMatch(/problem on its side/);
    const none = await ask(reply(""));
    expect(none).toMatchObject({ reply: "", mode: "none" });
    expect(none?.error).toMatch(/no text/);
    const down = await ask(async () => { throw new TypeError("fetch failed"); });
    expect(down?.error).toMatch(/Could not reach Anthropic/);
  });

  it("names the missing key and the provider before calling anything", async () => {
    store.setProvider(A, "openai", admin);
    const out = await askAgent(A, { message: "hi" });
    expect(out.ok && out.result.error).toMatch(/No OpenAI key.*OPENAI_API_KEY/);
    expect(out.ok && out.result.provider).toBe("openai");
    store.setProvider(A, "claude", admin);
  });

  it("shows a rules-based agent's built-in answer, or says it has no model", async () => {
    const rules = await askAgent("ai-sales-agent", { message: "hi" });
    expect(rules.ok && rules.result).toMatchObject({ mode: "none", model: "" });
    expect(rules.ok && rules.result.error).toMatch(/runs on rules/);
  });

  it("asks the draft when there is one, the live version when told to, and logs the call as a test call", async () => {
    store.saveDraft(A, { instructions: "You write one short offer. Draft marker." } as never, admin);
    const f = reply("ok") as unknown as typeof fetch;
    const d = await askAgent(A, { message: "hi" }, { fetchImpl: f });
    expect(d.ok && d.result.which).toBe("draft");
    const l = await askAgent(A, { message: "hi" }, { fetchImpl: f, });
    expect(l.ok).toBe(true);
    const live = await askAgent(A, { message: "hi", which: "live" }, { fetchImpl: f });
    expect(live.ok && live.result.which).toBe("live");
    const runs = store.listRuns(A, 50).filter((r) => r.source === "test" && r.outcome === "ask");
    expect(runs.length).toBeGreaterThanOrEqual(3);
    expect(runs[0].input).toBe("Ask: hi");
    // never mixed into the agent's real runs
    expect(store.listRuns(A, 50).filter((r) => r.source === "run" && r.outcome === "ask")).toHaveLength(0);
    expect(K.providerFor(A)).toBe("claude");
  });
});
