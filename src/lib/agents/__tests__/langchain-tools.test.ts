// Function calling through LangChain: every tool is a LangChain tool, arguments are checked against its schema, the gate still decides.

import { describe, expect, it } from "vitest";
import { DynamicStructuredTool } from "@langchain/core/tools";
import { anthropicToolsFrom, invokeLangChainTool, toLangChainTools, type ToolRun } from "../langchain-tools";
import type { ToolDef } from "../tool-defs";

const def = (over: Partial<ToolDef> = {}): ToolDef => ({
  name: "crm_lookup", connectorId: "c1", kind: "app", fn: "call", description: "Find a contact.", readOnly: true, approval: "auto", connectorName: "CRM",
  inputSchema: { type: "object", properties: { email: { type: "string" }, limit: { type: "number" } }, required: ["email"] }, ...over,
});

const runner = () => {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const run = async (name: string, args: Record<string, unknown>): Promise<ToolRun> => { calls.push({ name, args }); return { ok: true, text: `found ${String(args.email)}` }; };
  return { calls, run };
};

describe("LangChain tools", () => {
  it("makes one LangChain tool per definition, with the model-facing shape intact", () => {
    const { run } = runner();
    const tools = toLangChainTools([def(), def({ name: "ping", inputSchema: {} })], run);
    expect(tools.every((t) => t instanceof DynamicStructuredTool)).toBe(true);
    expect(anthropicToolsFrom(tools)).toEqual([
      { name: "crm_lookup", description: "Find a contact.", input_schema: def().inputSchema },
      { name: "ping", description: "Find a contact.", input_schema: { type: "object", properties: {} } },
    ]);
  });

  it("runs a valid call through the runner and returns the gate's own answer", async () => {
    const { run, calls } = runner();
    const tools = toLangChainTools([def()], run);
    const out = await invokeLangChainTool(tools, "crm_lookup", "tu_1", { email: "a@b.co" }, run);
    expect(out).toEqual({ ok: true, text: "found a@b.co" });
    expect(calls).toEqual([{ name: "crm_lookup", args: { email: "a@b.co" } }]);
  });

  it("keeps a queued approval and a failure exactly as the gate reported them", async () => {
    const run = async (): Promise<ToolRun> => ({ ok: false, queued: true, text: "Needs approval. Queued." });
    const tools = toLangChainTools([def({ readOnly: false })], run);
    expect(await invokeLangChainTool(tools, "crm_lookup", "tu_2", { email: "x@y.zz" }, run)).toEqual({ ok: false, queued: true, text: "Needs approval. Queued." });
  });

  it("sends arguments that do not fit the schema back to the model, without running the tool", async () => {
    const { run, calls } = runner();
    const tools = toLangChainTools([def()], run);
    const missing = await invokeLangChainTool(tools, "crm_lookup", "tu_3", {}, run);
    expect(missing.ok).toBe(false);
    expect(missing.text).toMatch(/did not match this tool's schema/);
    const wrong = await invokeLangChainTool(tools, "crm_lookup", "tu_4", { email: 5 }, run);
    expect(wrong.ok).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("hands an unknown tool name to the runner, which refuses it", async () => {
    const run = async (name: string): Promise<ToolRun> => ({ ok: false, text: `You do not have a tool called ${name}.` });
    expect(await invokeLangChainTool([], "nope", "tu_5", {}, run)).toEqual({ ok: false, text: "You do not have a tool called nope." });
  });

  it("takes any object shape for a tool with no inputs", async () => {
    const { run, calls } = runner();
    const tools = toLangChainTools([def({ name: "ping", inputSchema: {} })], run);
    expect((await invokeLangChainTool(tools, "ping", "tu_6", { anything: 1 }, run)).ok).toBe(true);
    expect(calls[0].name).toBe("ping");
  });
});
