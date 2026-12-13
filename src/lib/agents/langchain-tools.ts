// Function calling through LangChain. Every tool an admin connected on an agent's Connectors tab (another AI agent, an MCP server, an external
// app or a plugin) is offered to the model as a LangChain tool (@langchain/core). LangChain checks the model's arguments against the tool's
// JSON schema and calls the function; the function is the same gate as before (./tools.ts executeTool: access, approval, pause, limits, run log).
// This file does not call the network and does not import ./tools.ts (the loop there passes the runner in).

import { DynamicStructuredTool } from "@langchain/core/tools";
import { toolDefsFor, type ToolDef } from "./tool-defs";

export interface ToolRun { ok: boolean; text: string; queued?: boolean }
/** Runs one call through the agent's gate. */
export type ToolRunner = (name: string, args: Record<string, unknown>) => Promise<ToolRun>;

/** The JSON schema LangChain checks the arguments against. A tool with no inputs takes an empty object. */
const schemaOf = (d: ToolDef): Record<string, unknown> => (Object.keys(d.inputSchema).length ? d.inputSchema : { type: "object", properties: {} });

/** One LangChain tool for each definition. The artifact of each call is the gate's own answer, so approval queues and errors are not lost. */
export function toLangChainTools(defs: ToolDef[], run: ToolRunner): DynamicStructuredTool[] {
  return defs.map((d) => new DynamicStructuredTool({
    name: d.name,
    description: d.description,
    schema: schemaOf(d),
    responseFormat: "content_and_artifact",
    func: async (input: unknown) => {
      const out = await run(d.name, (input && typeof input === "object" && !Array.isArray(input) ? input : {}) as Record<string, unknown>);
      return [out.text, out] as [string, ToolRun];
    },
  }));
}

/** What the model is offered for these tools, in the shape the Anthropic API reads. */
export const anthropicToolsFrom = (tools: DynamicStructuredTool[]) => tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema as Record<string, unknown> }));

const MISMATCH = /did not match expected schema/i;

/**
 * Runs one tool call the model asked for, through LangChain. Arguments that do not fit the tool's schema come back to the model as an error it can
 * fix. If LangChain itself cannot handle a tool (an odd schema, say), the call goes straight to the runner so LangChain never takes a tool away.
 */
export async function invokeLangChainTool(tools: DynamicStructuredTool[], name: string, id: string, args: unknown, run: ToolRunner): Promise<ToolRun> {
  const t = tools.find((x) => x.name === name);
  const plain = (args && typeof args === "object" && !Array.isArray(args) ? args : {}) as Record<string, unknown>;
  if (!t) return run(name, plain);
  try {
    const msg = await t.invoke({ type: "tool_call", id, name, args: plain });
    const art = (msg as { artifact?: unknown }).artifact as ToolRun | undefined;
    if (art && typeof art.text === "string") return art;
    return { ok: (msg as { status?: string }).status !== "error", text: typeof msg.content === "string" ? msg.content : JSON.stringify(msg.content) };
  } catch (e) {
    const text = e instanceof Error ? e.message : "";
    if (MISMATCH.test(text)) return { ok: false, text: `The input did not match this tool's schema. Check the required fields and their types, then try again. ${text.replace(MISMATCH, "").trim()}`.trim() };
    return run(name, plain);
  }
}

/** The names of the LangChain tools this agent has. Never throws. */
export function langChainToolNames(slug: string): string[] {
  try { return toolDefsFor(slug).map((d) => d.name); } catch { return []; }
}
