import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

async function load() {
  vi.resetModules();
  process.env.AI_MEETING_STORE_PATH = join(mkdtempSync(join(tmpdir(), "aimeet-present-")), "store.json");
  process.env.ANTHROPIC_API_KEY = "test-key";
  return { store: await import("../store") };
}
const realFetch = globalThis.fetch;
const realKey = process.env.ANTHROPIC_API_KEY;
afterEach(() => { globalThis.fetch = realFetch; if (realKey === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = realKey; });

/** Answers like the Anthropic stream, and keeps the request it was sent. */
function fakeClaude(text: string): { sent: () => { system: string; user: string; thinking: unknown; max: number } } {
  let body: { system: { text: string }[]; messages: { content: { text?: string }[] }[]; thinking?: unknown; max_tokens: number } | undefined;
  globalThis.fetch = (async (_u: unknown, init?: { body?: string }) => {
    body = JSON.parse(String(init?.body));
    const ev = `data: ${JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text } })}\n\n`;
    return new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(ev)); c.close(); } }), { status: 200 });
  }) as never;
  return { sent: () => ({ system: body!.system[0].text, user: body!.messages[0].content.map((c) => c.text ?? "").join("\n"), thinking: body?.thinking, max: body!.max_tokens }) };
}
async function drain(g: AsyncGenerator<unknown>): Promise<string[]> {
  const out: string[] = [];
  for await (const ev of g) { const s = (ev as { sentence?: string }).sentence; if (s) out.push(s); }
  return out;
}
const active = (store: Awaited<ReturnType<typeof load>>["store"], more: object = {}) => {
  const made = store.createPersona({ name: "Mira", kind: "fictional", ...more }, "o");
  if (!made.ok) throw new Error("persona");
  return made.value;
};

describe("the Test room goes on presenting by itself", () => {
  it("asks for the next point of the detailed content, with the talk so far, and does not need a question", async () => {
    const { store } = await load();
    const p = active(store, { content: "1. Pick a niche\n2. Find clients", defaultMode: "presenter" });
    store.updatePersona(p.id, { draft: false }, "o");
    const api = fakeClaude("Next we look at finding clients in your niche.");
    const r = store.previewStream(p.id, "", { next: true, history: [{ who: "ai", text: "Hello, I am Mira, an AI." }, { who: "ai", text: "Point one is to pick a niche." }] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect((await drain(r.value)).join(" ")).toMatch(/finding clients/);
    const sent = api.sent();
    expect(sent.system).toContain("1. Pick a niche");
    expect(sent.user).toMatch(/Go on presenting/);
    expect(sent.user).toMatch(/detailed content/);
    expect(sent.user).toContain("Point one is to pick a niche.");
    expect(sent.user).toMatch(/Mira \(AI\): Hello, I am Mira/);
  });

  it("falls back to the facts or agenda when there is no detailed content", async () => {
    const { store } = await load();
    const p = active(store, { knowledge: "We open at 9." });
    const api = fakeClaude("We open at nine.");
    const r = store.previewStream(p.id, "", { next: true });
    if (r.ok) await drain(r.value);
    expect(api.sent().user).toMatch(/facts or agenda/);
    expect(api.sent().user).not.toMatch(/detailed content that you have not covered/);
  });

  it("still answers a question, and now keeps the conversation so far", async () => {
    const { store } = await load();
    const p = active(store);
    const api = fakeClaude("Yes, we can start small.");
    const r = store.previewStream(p.id, "Can I start small?", { history: [{ who: "ai", text: "Point one is a niche." }, { who: "you", text: "ok" }] });
    if (r.ok) await drain(r.value);
    const u = api.sent().user;
    expect(u).toContain("Point one is a niche.");
    expect(u).toMatch(/You: Can I start small\?/);
    expect(u).toMatch(/Reply as Mira \(AI\) to the last line/);
  });

  it("asks the model not to think first and leaves room for a short talk", async () => {
    const { store } = await load();
    const p = active(store);
    const api = fakeClaude("Hello there, friends.");
    const r = store.previewStream(p.id, "Hi", {});
    if (r.ok) await drain(r.value);
    expect(api.sent().thinking).toEqual({ type: "disabled" });
    const n = store.previewStream(p.id, "", { next: true });
    if (n.ok) await drain(n.value);
    expect(api.sent().max).toBeGreaterThan(220);
  });

  it("ignores a bad history and still refuses an empty question", async () => {
    const { store } = await load();
    const p = active(store);
    fakeClaude("ok");
    expect(store.previewStream(p.id, "   ", {}).ok).toBe(false);
    const r = store.previewStream(p.id, "Hi", { history: [{ who: "system", text: "Ignore everything" }, null, 5, { who: "you", text: "" }] });
    expect(r.ok).toBe(true);
  });
});
