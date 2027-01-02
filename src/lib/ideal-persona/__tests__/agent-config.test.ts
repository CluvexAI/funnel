// The Ideal Customer Persona agents are registered in the Agent Configuration Center (Admin > AI agents), and its settings apply.

import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "icp-agents-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json");
const was = process.env.OPENAI_API_KEY;
process.env.OPENAI_API_KEY = "sk-test-icp-0000";
afterAll(() => { if (was === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = was; });

const store = await import("@/lib/agents/store");
const keys = await import("@/lib/agents/keys");
const { AGENT_SEEDS } = await import("@/lib/agents/defs");
const { ICP_AGENTS } = await import("../slugs");
const { makeIcpGenerator } = await import("../openai");
const { openIcpCall } = await import("../agent-config");
const { askAgent } = await import("../agent");

const admin = { id: "a1", email: "admin@example.com" };
const SLUGS = Object.values(ICP_AGENTS);
const env = { OPENAI_API_KEY: "sk-test-icp-0000" } as unknown as NodeJS.ProcessEnv;
const okFetch = (log: { body?: string }[]) => async (_u: string, init: RequestInit) => {
  log.push({ body: String(init.body) });
  return new Response(JSON.stringify({ choices: [{ message: { content: '{"a":1}' } }], usage: { prompt_tokens: 7, completion_tokens: 3 } }), { status: 200 });
};
const req = (agent?: string) => ({ system: "SYS", prompt: "Write", schemaHint: "{a}", maxTokens: 500, agent });

describe("ICP agents in the Agent Configuration Center", () => {
  it("are registered, wired, and use OpenAI", () => {
    for (const slug of SLUGS) {
      const seed = AGENT_SEEDS.find((s) => s.slug === slug);
      expect(seed, slug).toBeTruthy();
      expect(seed?.wired).toBe(true);
      expect(keys.providerFor(slug)).toBe("openai");
    }
  });

  it("have a real model, so the long-task runner does not treat them as rules agents", () => {
    for (const slug of SLUGS) {
      expect(AGENT_SEEDS.find((x) => x.slug === slug)?.model).toBe("gpt-4o");
      expect(store.getAgent(slug)?.cls).toBe("B");
    }
  });

  it("give the report writer a prompt without the analysis writer's JSON and no-web rules", async () => {
    const { systemFor } = await import("../report");
    const sent = openIcpCall(ICP_AGENTS.report, { maxTokens: 16_000, action: "write_analysis", env }).system(systemFor("evaluation", "search"));
    expect(sent).toContain("# ICP report writer"); // its own skill is attached
    expect(sent).not.toMatch(/JSON only|no web access|cannot browse/i);
  });

  it("upgrade an already stored seed that has no model", async () => {
    const fs = await import("node:fs");
    const file = process.env.AGENT_CONFIG_STORE_PATH as string;
    const db = JSON.parse(fs.readFileSync(file, "utf8"));
    for (const v of db.versions) if (v.agent === ICP_AGENTS.persona && v.author === "seed") v.model = "—";
    delete db.flags.icpModel;
    fs.writeFileSync(file, JSON.stringify(db));
    expect(store.liveVersion(ICP_AGENTS.persona)?.model).toBe("gpt-4o");
  });

  it("use the shared OpenAI key when the agent has none of its own", () => {
    expect(keys.agentApiKey(ICP_AGENTS.persona)).toBe("sk-test-icp-0000");
  });

  it("apply the admin's published model, limit and instructions, and log the run", async () => {
    expect(store.updateAgentSettings(ICP_AGENTS.analysis, { owner: "Priya" }, admin).ok).toBe(true);
    expect(store.saveDraft(ICP_AGENTS.analysis, { model: "gpt-4o-mini", maxTokens: 300, instructions: "Always write in British English." }, admin).ok).toBe(true);
    const published = store.publishDraft(ICP_AGENTS.analysis, admin, "test");
    expect(published.ok, JSON.stringify(published)).toBe(true);
    const sent: { body?: string }[] = [];
    const gen = makeIcpGenerator({ env, fetcher: okFetch(sent) });
    const r = await gen<{ a: number }>(req(ICP_AGENTS.analysis), () => ({ a: 0 }));
    expect(r.provider).toBe("openai");
    const body = JSON.parse(sent[0].body ?? "{}");
    expect(body.model).toBe("gpt-4o-mini");
    expect(body.max_completion_tokens).toBe(300); // min(500, the admin's 300)
    expect(body.messages[0].content).toContain("SYS");
    expect(body.messages[0].content).toContain("British English");
    const runs = store.listRuns(ICP_AGENTS.analysis);
    expect(runs.some((x) => x.engine === "openai" && x.ok)).toBe(true);
  });

  it("stop when the admin pauses the agent, with nothing sent to OpenAI", async () => {
    expect(store.setAgentStatus(ICP_AGENTS.persona, "paused", admin).ok).toBe(true);
    const sent: { body?: string }[] = [];
    const gen = makeIcpGenerator({ env, fetcher: okFetch(sent) });
    await expect(gen(req(ICP_AGENTS.persona), () => ({}))).rejects.toMatchObject({ code: "paused" });
    expect(sent).toHaveLength(0);
    expect(openIcpCall(ICP_AGENTS.persona, { maxTokens: 100, action: "write_persona", env }).stopped).toBe(true);
    expect(store.setAgentStatus(ICP_AGENTS.persona, "active", admin).ok).toBe(true);
  });

  it("the analyst reads its key, model and prompt from its settings", async () => {
    const sent: { body?: string }[] = [];
    const fetcher = async (_u: string, init: RequestInit) => { sent.push({ body: String(init.body) }); return new Response(JSON.stringify({ choices: [{ message: { content: "Hello" } }] }), { status: 200 }); };
    const call = openIcpCall(ICP_AGENTS.analyst, { maxTokens: 1200, action: "answer", env });
    const out = await askAgent([{ role: "user", content: "Who buys?" }], [], { env: {} as NodeJS.ProcessEnv, fetcher, call });
    expect(out.reply).toBe("Hello");
    expect(JSON.parse(sent[0].body ?? "{}").model).toBe(call.model);
  });

  it("the analyst chat moves to the Decision chain when OpenAI is out of quota, and rests the model", async () => {
    const { vi } = await import("vitest");
    const { clearCooldowns } = await import("@/lib/agents/decision");
    clearCooldowns();
    const wasAnthropic = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = "sk-ant-test-0000"; // a second provider with a key: what the chain moves to
    vi.stubGlobal("fetch", vi.fn(async (url: string) => String(url).includes("anthropic.com")
      ? new Response(JSON.stringify({ content: [{ type: "text", text: "Claude answered" }], usage: { input_tokens: 4, output_tokens: 5 } }), { status: 200 })
      : new Response("quota", { status: 429 })));
    try {
      const call = openIcpCall(ICP_AGENTS.analyst, { maxTokens: 1200, action: "answer", env });
      const withRescue = { ...call, rescue: async (r: { system: string; user: string; maxTokens: number; reason: string; mainModel: string }) => {
        const out = await call.backup({ system: r.system, user: r.user, maxTokens: r.maxTokens }, r.reason, r.mainModel);
        return out ? { ...out, engine: out.via === "omniroute" ? ("omniroute-backup" as const) : ("provider-backup" as const) } : null;
      } };
      const openaiFetch = async () => new Response("quota", { status: 429 });
      const out = await askAgent([{ role: "user", content: "Who buys?" }], [], { env: {} as NodeJS.ProcessEnv, fetcher: openaiFetch, call: withRescue });
      expect(out.reply).toBe("Claude answered");
      expect(out.model).toBe("claude-sonnet-5-5");
      expect(call.resting(call.model)).toBe(true); // the next question goes straight to Claude
      const runs = store.listRuns(ICP_AGENTS.analyst);
      expect(runs.some((x) => x.engine === "provider-backup" && x.ok && x.failoverReason === "busy")).toBe(true);
    } finally { vi.unstubAllGlobals(); clearCooldowns(); if (wasAnthropic === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = wasAnthropic; }
  });

  it("without an agent named, the old path still works", async () => {
    const sent: { body?: string }[] = [];
    const gen = makeIcpGenerator({ env, fetcher: okFetch(sent) });
    const r = await gen<{ a: number }>(req(), () => ({ a: 0 }));
    expect(r.provider).toBe("openai");
  });
});
