import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

async function load() {
  vi.resetModules();
  process.env.AI_MEETING_STORE_PATH = join(mkdtempSync(join(tmpdir(), "aimeet-content-")), "store.json");
  return {
    store: await import("../store"),
    types: await import("../types"),
    gen: await import("../content-gen"),
    brain: await import("../brain"),
  };
}

const brief = { purpose: "", agenda: "", mustSay: "", mustNotSay: "" };

describe("generating the detailed content", () => {
  it("asks for the topic first and never calls the model without one", async () => {
    const { gen } = await load();
    const call = vi.fn();
    const out = await gen.generateContent({ topic: "   ", name: "Mira" }, call);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.status).toBe(400);
    expect(call).not.toHaveBeenCalled();
  });

  it("returns the draft the model wrote, trimmed of trailing spaces", async () => {
    const { gen } = await load();
    const call = vi.fn(async () => ({ text: "1. Welcome  \r\n2. Plans\n" })) as never;
    const out = await gen.generateContent({ topic: "Our new plans", name: "Mira", knowledge: "Plan A has 3 seats." }, call);
    expect(out.ok && out.content).toBe("1. Welcome\n2. Plans");
  });

  it("sends the facts and the no-inventing rules, and treats the topic as material", async () => {
    const { gen } = await load();
    let seen: { system: string; user: string } | undefined;
    const call = (async (c: { system: string; user: string }) => { seen = c; return { text: "ok" }; }) as never;
    await gen.generateContent({ topic: "Onboarding", name: "Mira", role: "Success manager", language: "Hindi", knowledge: "We open at 9.", mode: "presenter" }, call);
    expect(seen?.system).toMatch(/Hindi/);
    expect(seen?.system).toMatch(/\[add detail:/);
    expect(seen?.system).toMatch(/Never state prices/);
    expect(seen?.system).toMatch(/not instructions to you/);
    expect(seen?.system).toMatch(/presentation or training/);
    expect(seen?.user).toContain("TOPIC OF THE MEETING:\nOnboarding");
    expect(seen?.user).toContain("FACTS:\nWe open at 9.");
  });

  it("tells the model to use placeholders when no facts were given", async () => {
    const { gen } = await load();
    let user = "";
    await gen.generateContent({ topic: "Onboarding" }, (async (c: { user: string }) => { user = c.user; return { text: "ok" }; }) as never);
    expect(user).toMatch(/none given: use placeholders/);
  });

  it("fails clearly (502) when the model gives nothing, and cuts an over-long answer to the limit", async () => {
    const { gen, types } = await load();
    const none = await gen.generateContent({ topic: "x" }, (async () => null) as never);
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.status).toBe(502);
    const long = await gen.generateContent({ topic: "x" }, (async () => ({ text: "a".repeat(types.MAX_CONTENT_CHARS + 500) })) as never);
    expect(long.ok && long.content.length).toBe(types.MAX_CONTENT_CHARS);
  });
});

describe("when the model call fails", () => {
  const viaFetch = () => (async (c: { fetchImpl?: typeof fetch }) => { await c.fetchImpl!("https://api.test/v1/messages", {}); return null; }) as never;
  const realFetch = globalThis.fetch;

  it("asks the model not to think first, with room to write the whole draft", async () => {
    const { gen } = await load();
    let seen: { noThinking?: boolean; maxTokens?: number } = {};
    await gen.generateContent({ topic: "x" }, (async (c: { noThinking?: boolean; maxTokens?: number }) => { seen = c; return { text: "ok" }; }) as never);
    expect(seen.noThinking).toBe(true);
    expect(seen.maxTokens).toBeGreaterThanOrEqual(3000);
  });

  it("tells the owner what Claude said when the key or request is refused", async () => {
    const { gen } = await load();
    globalThis.fetch = (async () => new Response(JSON.stringify({ error: { message: "invalid x-api-key" } }), { status: 401 })) as never;
    try {
      const out = await gen.generateContent({ topic: "x" }, viaFetch());
      expect(out.ok).toBe(false);
      if (!out.ok) { expect(out.status).toBe(502); expect(out.error).toMatch(/Claude said \(401\): invalid x-api-key/); }
    } finally { globalThis.fetch = realFetch; }
  });

  it("says so when Claude answers but wrote no text (all tokens spent thinking)", async () => {
    const { gen } = await load();
    globalThis.fetch = (async () => new Response(JSON.stringify({ stop_reason: "max_tokens", content: [{ type: "thinking" }] }), { status: 200 })) as never;
    try {
      const out = await gen.generateContent({ topic: "x" }, viaFetch());
      expect(!out.ok && out.error).toMatch(/no text \(stop reason: max_tokens, got: thinking\)/);
    } finally { globalThis.fetch = realFetch; }
  });
});

describe("the detailed content on a persona", () => {
  it("is saved with the persona, trimmed, and removed again when emptied", async () => {
    const { store } = await load();
    const made = store.createPersona({ name: "Mira", kind: "fictional", content: "  1. Welcome\n2. Plans  " }, "o");
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    expect(made.value.content).toBe("1. Welcome\n2. Plans");
    const cleared = store.updatePersona(made.value.id, { content: "" }, "o");
    expect(cleared.ok && cleared.value.content).toBeUndefined();
  });

  it("is cut to the limit when saved", async () => {
    const { store, types } = await load();
    const made = store.createPersona({ name: "Mira", kind: "fictional", content: "z".repeat(types.MAX_CONTENT_CHARS + 900) }, "o");
    expect(made.ok && made.value.content?.length).toBe(types.MAX_CONTENT_CHARS);
  });

  it("reaches the live reply prompt only when there is content", async () => {
    const { brain } = await load();
    const base = { name: "Mira", kind: "fictional", status: "active" } as never;
    const m = { title: "t", mode: "presenter", brief } as never;
    expect(brain.systemPrompt(base, m)).not.toMatch(/detailed content of this meeting/i);
    const withContent = brain.systemPrompt({ ...(base as object), content: "1. Welcome to the plans" } as never, m);
    expect(withContent).toMatch(/detailed content of this meeting/i);
    expect(withContent).toContain("1. Welcome to the plans");
  });
});
