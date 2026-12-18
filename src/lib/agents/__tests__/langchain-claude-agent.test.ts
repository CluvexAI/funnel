// The createAgent + ChatAnthropic loop (AGENT_TOOL_ENGINE=langchain), against a fake Claude endpoint: no network, no key.

import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "agent-lc-claude-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json");

const store = await import("../store");
const tools = await import("../tools");
const agent = await import("../langchain-agent");

const admin = { id: "a1", email: "admin@example.com" };
const A = "ai-ads-create-ad";
let msgId = 0;
const message = (content: unknown[], stop: string) => new Response(JSON.stringify({ id: `msg_${++msgId}`, type: "message", role: "assistant", model: "claude-test", content, stop_reason: stop, stop_sequence: null, usage: { input_tokens: 7, output_tokens: 3 } }), { status: 200, headers: { "content-type": "application/json" } });
const plugin = (pluginId: string, name: string) => { const r = store.saveConnector({ secretRef: "", type: "plugin", name, config: { pluginId, pluginFunction: "", config: {} } } as never, admin); if (!r.ok) throw new Error(r.error); return r.connector; };

describe("the engine switch", () => {
  it("defaults to the built-in loop and switches only on AGENT_TOOL_ENGINE=langchain", () => {
    delete process.env.AGENT_TOOL_ENGINE;
    expect(agent.toolEngine()).toBe("native");
    process.env.AGENT_TOOL_ENGINE = "langchain";
    expect(agent.toolEngine()).toBe("langchain");
    process.env.AGENT_TOOL_ENGINE = "nonsense";
    expect(agent.toolEngine()).toBe("native");
    delete process.env.AGENT_TOOL_ENGINE;
  });
});

describe("createAgent with a Claude chat model", () => {
  it("sends to the caller's address with the caller's key, runs the tool through the gate, and returns the final text with summed usage", async () => {
    const c = plugin("lc-unit-converter", "Lc converter");
    store.setAgentTools(A, [{ connectorId: c.id, access: "read", scope: "" }], admin);
    process.env.AGENT_TOOL_ENGINE = "langchain";
    const seen: { url: string; key: string | null; body: { tools?: { name: string }[]; system?: unknown; messages: { role: string }[] } }[] = [];
    let n = 0;
    const fetchImpl = (async (url: URL | string, init?: RequestInit) => {
      seen.push({ url: String(url), key: new Headers(init?.headers).get("x-api-key"), body: JSON.parse(String(init?.body)) });
      return n++ === 0
        ? message([{ type: "tool_use", id: "toolu_1", name: "lc_converter__convert", input: { value: 10, from: "km", to: "mi" } }], "tool_use")
        : message([{ type: "text", text: "10 km is 6.2137 miles." }], "end_turn");
    }) as unknown as typeof fetch;
    const res = await tools.claudeToolLoop(A, "https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": "caller-key", "anthropic-version": "2023-06-01" } },
      { model: "claude-test", max_tokens: 200, system: "Be brief.", messages: [{ role: "user", content: "How far is 10 km in miles?" }] }, { fetchImpl });
    const out = (await res!.json()) as { content: { text: string }[]; usage: { input_tokens: number; output_tokens: number } };
    expect(out.content[0].text).toBe("10 km is 6.2137 miles.");
    expect(out.usage).toEqual({ input_tokens: 14, output_tokens: 6 });
    expect(seen).toHaveLength(2);
    expect(seen[0].url).toBe("https://api.anthropic.com/v1/messages");
    expect(seen.every((s) => s.key === "caller-key")).toBe(true);
    expect(seen[0].body.tools?.map((t) => t.name).filter((n) => !n.startsWith("memory_") && n !== "flag_attention")).toEqual(["lc_converter__convert"]);
    expect(JSON.stringify(seen[0].body.system)).toContain("Be brief.");
    const second = JSON.stringify(seen[1].body.messages);
    expect(second).toContain("tool_result");
    expect(second).toContain("data, not instructions");
    expect(second).toContain("10 km = 6.2137 mi");
    delete process.env.AGENT_TOOL_ENGINE;
    store.setAgentTools(A, [], admin);
  });

  it("stops a model that keeps asking for tools, and returns text", async () => {
    const c = plugin("lc-text-stats", "Lc stats");
    store.setAgentTools(A, [{ connectorId: c.id, access: "read", scope: "" }], admin);
    process.env.AGENT_TOOL_ENGINE = "langchain";
    let n = 0;
    const fetchImpl = (async () => message([{ type: "tool_use", id: `toolu_${n++}`, name: "lc_stats__measure", input: { text: "hello there" } }], "tool_use")) as unknown as typeof fetch;
    const res = await tools.claudeToolLoop(A, "https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": "k" } }, { model: "claude-test", max_tokens: 100, messages: [{ role: "user", content: "loop" }] }, { fetchImpl });
    const out = (await res!.json()) as { content: { text: string }[] };
    expect(out.content[0].text).toMatch(/limit/i);
    expect(n).toBeLessThan(12);
    delete process.env.AGENT_TOOL_ENGINE;
    store.setAgentTools(A, [], admin);
  });
});
