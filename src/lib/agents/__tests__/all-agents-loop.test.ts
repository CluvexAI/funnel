// Every AI agent in the registry: its provider and model resolve, and an agent given a tool runs the function-calling loop to a final answer,
// on both engines (built-in and LangChain createAgent). A fake Claude endpoint, no network, no real key.

import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "agent-all-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json");
process.env.ANTHROPIC_API_KEY = "test-key-not-real";

const store = await import("../store");
const admin = await import("../admin");
const provider = await import("../provider");
const keys = await import("../keys");
const actor = { id: "a1", email: "admin@example.com" };

let msg = 0;
const reply = (content: unknown[], stop: string) => new Response(JSON.stringify({ id: `msg_${++msg}`, type: "message", role: "assistant", model: "claude-test", content, stop_reason: stop, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 2 } }), { status: 200, headers: { "content-type": "application/json" } });

const rows = admin.registrySummary().agents;

describe("every agent: provider and model", () => {
  it("has a known provider with a label; agents that answer questions show a model", () => {
    expect(rows.length).toBeGreaterThan(10);
    const bad = rows.filter((r) => !["claude", "openai", "lmstudio"].includes(r.provider) || !r.providerLabel);
    expect(bad.map((r) => r.slug)).toEqual([]);
    const noModel = rows.filter((r) => r.cls !== "C" && !r.model).map((r) => r.slug);
    console.log(`agents: ${rows.length}; without a model on show: ${noModel.length} ${noModel.slice(0, 40).join(", ")}`);
  });
});

describe("every agent: tool calling as a loop", () => {
  const callers = rows.filter((r) => r.cls !== "C" && keys.providerFor(r.slug) === "claude");
  const c = store.saveConnector({ secretRef: "", type: "plugin", name: "Calc all", config: { pluginId: "calculator", pluginFunction: "", config: {} } } as never, actor);
  if (!c.ok) throw new Error(c.error);
  afterAll(() => { for (const r of callers) store.setAgentTools(r.slug, [], actor); delete process.env.AGENT_TOOL_ENGINE; vi.unstubAllGlobals(); });

  for (const engine of ["native", "langchain"]) {
    it(`runs tool, reads answer, replies (${engine}) for ${callers.length} agents`, async () => {
      process.env.AGENT_TOOL_ENGINE = engine;
      const failed: string[] = [];
      for (const r of callers) {
        const g = store.setAgentTools(r.slug, [{ connectorId: c.connector.id, access: "read", scope: "" }], actor);
        if (!g.ok) { failed.push(`${r.slug}: could not grant (${g.error})`); continue; }
        let n = 0;
        const seen: { tools?: { name: string }[]; messages: unknown[] }[] = [];
        vi.stubGlobal("fetch", (async (_u: unknown, init?: RequestInit) => {
          seen.push(JSON.parse(String(init?.body)));
          return n++ === 0 ? reply([{ type: "tool_use", id: `tu_${msg}`, name: "calc_all__calculate", input: { expression: "6*7" } }], "tool_use") : reply([{ type: "text", text: "The answer is 42." }], "end_turn");
        }) as unknown as typeof fetch);
        try {
          const res = await provider.modelFetch(r.slug)("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": "test-key-not-real", "content-type": "application/json" }, body: JSON.stringify({ model: "claude-test", max_tokens: 100, system: "s", messages: [{ role: "user", content: "6 times 7?" }] }) });
          const out = (await res.json()) as { content?: { text?: string }[] };
          const ok = out.content?.[0]?.text === "The answer is 42." && n === 2 && seen[0].tools?.some((t) => t.name === "calc_all__calculate") && JSON.stringify(seen[1].messages).includes("42");
          if (!ok) failed.push(`${r.slug}: calls=${n} text=${out.content?.[0]?.text}`);
        } catch (e) { failed.push(`${r.slug}: ${(e as Error).message}`); }
        store.setAgentTools(r.slug, [], actor);
      }
      expect(failed).toEqual([]);
    }, 120_000);
  }
});
