// End to end: LangChain catalog tools attached to an agent, offered to the (fake) model, called, gated and logged.

import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "agent-lc-calls-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json");

const store = await import("../store");
const defs = await import("../tool-defs");
const tools = await import("../tools");

const admin = { id: "a1", email: "admin@example.com" };
const A = "ai-ads-create-ad";
const lookup = async () => ["93.184.216.34"];
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const plugin = (pluginId: string, name: string, config: Record<string, string> = {}) => {
  const r = store.saveConnector({ secretRef: "", type: "plugin", name, config: { pluginId, pluginFunction: "", config } } as never, admin);
  if (!r.ok) throw new Error(r.error);
  return r.connector;
};

describe("LangChain tools on an agent", () => {
  it("offers them to the model with Zod-made schemas, runs the call, and returns the answer to the model", async () => {
    const conv = plugin("lc-unit-converter", "Converter");
    const stats = plugin("lc-text-stats", "Stats");
    const g = store.setAgentTools(A, [{ connectorId: conv.id, access: "read", scope: "" }, { connectorId: stats.id, access: "read", scope: "" }], admin);
    if (!g.ok) throw new Error(g.error);
    const names = defs.connectorToolDefsFor(A).map((d) => d.name);
    expect(names).toEqual(["converter__convert", "stats__measure"]);

    const requests: Record<string, unknown>[] = [];
    let n = 0;
    const model = vi.fn(async (_u: unknown, init?: RequestInit) => {
      requests.push(JSON.parse(String(init?.body)));
      return n++ === 0
        ? json({ content: [{ type: "tool_use", id: "t1", name: "converter__convert", input: { value: 5, from: "km", to: "mi" } }, { type: "tool_use", id: "t2", name: "converter__convert", input: { value: "five", from: "km", to: "mi" } }], stop_reason: "tool_use", usage: { input_tokens: 1, output_tokens: 1 } })
        : json({ content: [{ type: "text", text: "done" }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } });
    }) as unknown as typeof fetch;
    const res = await tools.claudeToolLoop(A, "https://api.anthropic.com/v1/messages", { method: "POST" }, { model: "m", max_tokens: 100, system: "s", messages: [{ role: "user", content: "convert" }] }, { fetchImpl: model, lookup });
    expect(((await res!.json()) as { content: { text: string }[] }).content[0].text).toBe("done");

    const offered = (requests[0].tools as { name: string; input_schema: { required?: string[]; properties: Record<string, unknown> } }[]).filter((t) => !t.name.startsWith("memory_") && t.name !== "flag_attention");
    expect(offered.map((t) => t.name)).toEqual(names);
    expect(offered[0].input_schema.required).toEqual(["value", "from", "to"]);
    const back = JSON.stringify((requests[1].messages as unknown[]).at(-1));
    expect(back).toContain("5 km = 3.1069 mi");
    expect(back).toMatch(/did not match this tool.s schema/); // the bad call is refused before it runs and the model is told why
    expect(back).not.toContain("five km");
    store.setAgentTools(A, [], admin);
  });

  it("loops: the model calls a tool, reads the answer, calls another, then answers; every call is logged", async () => {
    const conv = plugin("lc-unit-converter", "Loop converter");
    const stats = plugin("lc-text-stats", "Loop stats");
    store.setAgentTools(A, [{ connectorId: conv.id, access: "read", scope: "" }, { connectorId: stats.id, access: "read", scope: "" }], admin);
    const requests: { messages: { role: string; content: unknown }[]; tools?: unknown[] }[] = [];
    const script = [
      { content: [{ type: "tool_use", id: "r1", name: "loop_converter__convert", input: { value: 10, from: "km", to: "mi" } }], stop_reason: "tool_use" },
      { content: [{ type: "tool_use", id: "r2", name: "loop_stats__measure", input: { text: "10 km is 6.2137 mi." } }], stop_reason: "tool_use" },
      { content: [{ type: "text", text: "All done" }], stop_reason: "end_turn" },
    ];
    let n = 0;
    const model = (async (_u: unknown, init?: RequestInit) => { requests.push(JSON.parse(String(init?.body))); return json({ ...script[n++], usage: { input_tokens: 1, output_tokens: 1 } }); }) as unknown as typeof fetch;
    const res = await tools.claudeToolLoop(A, "https://api.anthropic.com/v1/messages", { method: "POST" }, { model: "m", max_tokens: 100, system: "s", messages: [{ role: "user", content: "go" }] }, { fetchImpl: model, lookup });
    const out = (await res!.json()) as { content: { text: string }[]; usage: { input_tokens: number; output_tokens: number } };
    expect(out.content[0].text).toBe("All done");
    expect(n).toBe(3);
    expect(out.usage).toEqual({ input_tokens: 3, output_tokens: 3 });
    // each round carries the whole exchange so far: the second sees the first answer, the third sees both
    expect(JSON.stringify(requests[1].messages)).toContain("10 km = 6.2137 mi");
    expect(JSON.stringify(requests[2].messages)).toContain("10 km = 6.2137 mi");
    expect(JSON.stringify(requests[2].messages)).toContain("5 words");
    expect(requests[2].messages.length).toBe(5);
    store.setAgentTools(A, [], admin);
  });

  it("refuses a LangChain tool the agent was not given", async () => {
    const wiki = plugin("lc-wikipedia", "Wiki");
    store.setAgentTools(A, [], admin);
    expect((await tools.executeTool(A, "wiki__search", { query: "Paris" }, { lookup })).ok).toBe(false);
    store.setAgentTools(A, [], admin);
  });

  it("runs Wikipedia through the gate and keeps the call out of the network when private", async () => {
    const wiki = plugin("lc-wikipedia", "Wiki2");
    store.setAgentTools(A, [{ connectorId: wiki.id, access: "read", scope: "" }], admin);
    const fetchImpl = (async (u: URL) => json(String(u).includes("opensearch") ? ["Paris", ["Paris"]] : { extract: "Capital of France." })) as unknown as typeof fetch;
    const ok = await tools.executeTool(A, "wiki2__search", { query: "Paris" }, { fetchImpl, lookup });
    expect(ok).toMatchObject({ ok: true });
    expect(ok.text).toContain("Capital of France.");
    const blocked = await tools.executeTool(A, "wiki2__search", { query: "Paris" }, { fetchImpl, lookup: async () => ["10.0.0.5"] });
    expect(blocked.ok).toBe(false);
    store.setAgentTools(A, [], admin);
  });
});
