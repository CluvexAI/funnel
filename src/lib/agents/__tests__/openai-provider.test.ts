// An agent can run on OpenAI as well as Claude: set per agent, its own key, its own model, and shown in the registry.

import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "agent-openai-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json");
const was = { a: process.env.ANTHROPIC_API_KEY, o: process.env.OPENAI_API_KEY, b: process.env.OPENAI_BASE_URL, m: process.env.OPENAI_DEFAULT_MODEL };
process.env.ANTHROPIC_API_KEY = "shared-anthropic-key";
process.env.OPENAI_API_KEY = "sk-openai-shared-0000";
delete process.env.OPENAI_BASE_URL;
delete process.env.OPENAI_DEFAULT_MODEL;
afterAll(() => { for (const [k, v] of [["ANTHROPIC_API_KEY", was.a], ["OPENAI_API_KEY", was.o], ["OPENAI_BASE_URL", was.b], ["OPENAI_DEFAULT_MODEL", was.m]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });

const K = await import("../keys");
const P = await import("../provider");
const store = await import("../store");
const { registrySummary } = await import("../admin");

const admin = { id: "a1", email: "admin@example.com" };
const A = "ai-ads-promote";

describe("the OpenAI provider", () => {
  it("is chosen per agent; Claude stays the default", () => {
    expect(K.providerFor(A)).toBe("claude");
    expect(K.setAgentProvider(A, "gemini", admin)).toMatchObject({ ok: false, status: 400 });
    expect(K.setAgentProvider(A, "openai", admin).ok).toBe(true);
    expect(K.providerFor(A)).toBe("openai");
    expect(K.providerFor("ai-ads-create-ad")).toBe("claude");
    expect(K.keyStatus(A)).toMatchObject({ provider: "openai", providerLabel: "OpenAI", sharedEnv: "OPENAI_API_KEY", source: "shared" });
    expect(K.agentApiKey(A)).toBe("sk-openai-shared-0000");
  });

  it("never asks OpenAI for a Claude model", () => {
    expect(K.openaiModel("claude-sonnet-5-5", "gpt-4o-mini")).toBe("gpt-4o-mini");
    expect(K.openaiModel("gpt-4o", "gpt-4o-mini")).toBe("gpt-4o");
    expect(K.openaiModel("—", "gpt-4o-mini")).toBe("gpt-4o-mini");
    expect(K.openaiSettings()).toEqual({ baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" });
  });

  it("uses the classic fields for GPT-4 models and the new ones for GPT-5 and o-series", () => {
    const body = { system: "Be brief.", messages: [{ role: "user", content: "Hi" }], max_tokens: 300, temperature: 0.7 };
    expect(P.toChatRequest(body, "gpt-4o", true)).toMatchObject({ max_tokens: 300, temperature: 0.7 });
    const n = P.toChatRequest(body, "gpt-5-mini", true) as Record<string, unknown>;
    expect(n.max_completion_tokens).toBe(300);
    expect("max_tokens" in n || "temperature" in n).toBe(false);
    expect((P.toChatRequest(body, "o3", true) as Record<string, unknown>).max_completion_tokens).toBe(300);
    expect(P.toChatRequest(body, "local-model")).toMatchObject({ max_tokens: 300 });
  });

  it("sends the agent's request to OpenAI and gives the answer back in the shape agents read", async () => {
    const seen: { url: string; auth: string; body: Record<string, unknown> }[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url: unknown, init?: RequestInit) => {
      seen.push({ url: String(url), auth: String((init?.headers as Record<string, string>)?.authorization), body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ choices: [{ message: { content: "Hello from OpenAI" } }], usage: { prompt_tokens: 11, completion_tokens: 4 } }), { status: 200 });
    }) as typeof fetch;
    try {
      const res = await P.modelFetch(A)("https://api.anthropic.com/v1/messages", { method: "POST", body: JSON.stringify({ model: "claude-sonnet-5-5", system: "Be brief.", max_tokens: 200, messages: [{ role: "user", content: "Hi" }] }) });
      const j = (await res.json()) as { content: { text: string }[]; usage: { input_tokens: number; output_tokens: number } };
      expect(j.content[0].text).toBe("Hello from OpenAI");
      expect(j.usage).toEqual({ input_tokens: 11, output_tokens: 4 });
    } finally { globalThis.fetch = real; }
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe("https://api.openai.com/v1/chat/completions");
    expect(seen[0].auth).toBe("Bearer sk-openai-shared-0000");
    expect(seen[0].body).toMatchObject({ model: "gpt-4o-mini", max_tokens: 200 });
  });

  it("shows every agent's provider and model in the registry", () => {
    const rows = registrySummary().agents;
    const promote = rows.find((r) => r.slug === A)!;
    expect(promote).toMatchObject({ provider: "openai", providerLabel: "OpenAI" });
    const create = rows.find((r) => r.slug === "ai-ads-create-ad")!;
    expect(create).toMatchObject({ provider: "claude", providerLabel: "Anthropic (Claude)" });
    expect(create.model).toMatch(/^claude/);
    for (const r of rows) {
      if (r.cls === "C") expect(r.model, r.slug).toBe("");
      expect(["claude", "openai", "lmstudio"]).toContain(r.provider);
    }
  });
});
