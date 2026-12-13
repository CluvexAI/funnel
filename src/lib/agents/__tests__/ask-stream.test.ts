// "Ask" with live progress: Claude's event stream is read piece by piece, steps and text are reported while it runs, and the final result is the same as a normal ask.

import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "agent-ask-stream-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json");
const was = process.env.ANTHROPIC_API_KEY;
process.env.ANTHROPIC_API_KEY = "shared-anthropic-key";
afterAll(() => { if (was === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = was; });

const { askAgent, readClaudeStream } = await import("../ask");
type Ev = import("../ask").AskEvent;
const A = "ai-ads-promote";

const sse = (events: unknown[], chunk = 17) => {
  const text = events.map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`).join("");
  const enc = new TextEncoder();
  // The text is cut into small pieces on purpose: an event may arrive split in two.
  const parts: Uint8Array[] = [];
  for (let i = 0; i < text.length; i += chunk) parts.push(enc.encode(text.slice(i, i + chunk)));
  return new Response(new ReadableStream({ start(c) { parts.forEach((p) => c.enqueue(p)); c.close(); } }), { status: 200, headers: { "content-type": "text/event-stream" } });
};
const events = (...words: string[]) => [
  { type: "message_start", message: { usage: { input_tokens: 40, output_tokens: 1 } } },
  { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
  ...words.map((w) => ({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: w } })),
  { type: "content_block_stop", index: 0 },
  { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 9 } },
  { type: "message_stop" },
];

describe("reading Claude's stream", () => {
  it("joins the pieces, reports each one, and totals the tokens, even when events are split across reads", async () => {
    const got: string[] = [];
    const out = await readClaudeStream(sse(events("Free ", "check-up ", "this month.")), (d) => got.push(d));
    expect(got).toEqual(["Free ", "check-up ", "this month."]);
    expect(out.content).toEqual([{ type: "text", text: "Free check-up this month." }]);
    expect(out.usage).toEqual({ input_tokens: 40, output_tokens: 9 });
  });
  it("turns a stream error into an error", async () => {
    await expect(readClaudeStream(sse([{ type: "error", error: { message: "Overloaded" } }]), () => {})).rejects.toThrow(/Overloaded/);
  });
});

describe("asking with live progress", () => {
  it("asks for a stream, reports the steps and the text as they come, and ends with the usual result", async () => {
    const seen: ev[] = [];
    type ev = Ev;
    let body: Record<string, unknown> = {};
    const out = await askAgent(A, { message: "Write one offer." }, { onEvent: (e) => seen.push(e), fetchImpl: (async (_u: unknown, init?: RequestInit) => { body = JSON.parse(String(init?.body)); return sse(events("Free ", "check-up.")); }) as typeof fetch });
    expect(body.stream).toBe(true);
    expect(out.ok && out.result).toMatchObject({ reply: "Free check-up.", mode: "model", tokensIn: 40, tokensOut: 9 });
    expect(seen.map((e) => e.type)).toEqual(["start", "status", "status", "text", "text", "usage"]);
    expect(seen.filter((e) => e.type === "status").map((e) => (e as { step: string }).step)).toEqual(["waiting", "writing"]);
    expect(seen.filter((e) => e.type === "text").map((e) => (e as { delta: string }).delta).join("")).toBe("Free check-up.");
  });
  it("still works when the answer is not streamed (another provider, or the backup answered)", async () => {
    const seen: Ev[] = [];
    const out = await askAgent(A, { message: "Hi" }, { onEvent: (e) => seen.push(e), fetchImpl: (async () => new Response(JSON.stringify({ content: [{ type: "text", text: "Whole answer." }], usage: { input_tokens: 5, output_tokens: 2 } }), { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch });
    expect(out.ok && out.result.reply).toBe("Whole answer.");
    expect(seen.filter((e) => e.type === "text")).toEqual([{ type: "text", delta: "Whole answer." }]);
  });
  it("a normal ask (no listener) does not ask for a stream", async () => {
    let body: Record<string, unknown> = {};
    await askAgent(A, { message: "Hi" }, { fetchImpl: (async (_u: unknown, init?: RequestInit) => { body = JSON.parse(String(init?.body)); return new Response(JSON.stringify({ content: [{ type: "text", text: "ok" }], usage: {} }), { status: 200 }); }) as typeof fetch });
    expect(body.stream).toBeUndefined();
  });
  it("an error from the provider is reported, not streamed as text", async () => {
    const seen: Ev[] = [];
    const out = await askAgent(A, { message: "Hi" }, { onEvent: (e) => seen.push(e), fetchImpl: (async () => new Response(JSON.stringify({ error: { message: "bad key" } }), { status: 401 })) as typeof fetch });
    expect(out.ok && out.result.error).toMatch(/refused the key/);
    expect(seen.some((e) => e.type === "text")).toBe(false);
  });
});
