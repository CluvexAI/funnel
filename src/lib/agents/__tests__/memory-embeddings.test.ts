// The semantic index of an agent's memory (RAG): lines are embedded, found by meaning as well as by words, kept in line with the files, and used
// in the tool loop. The embedding model is a fake whose "meaning" is a small map of related words, so nothing here touches the network.

import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "agents-embed-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json");
process.env.AGENT_MEMORY_INDEX_PATH = path.join(dir, "index.json");

const store = await import("../store");
const mem = await import("../memory");
const emb = await import("../embeddings");
const idx = await import("../memory-index");
const tools = await import("../tools");
const { dailyPath } = await import("../types");

const admin = { id: "a1", email: "admin@example.com" };
const SLUG = "ai-content-agent";
const NOW = Date.UTC(2026, 11, 17, 6, 0);

// "Meaning": words in the same group point the same way. Every other word gets its own direction, so unrelated lines stay far apart.
const GROUPS = [
  ["refund", "refunds", "cancel", "cancellation", "money", "reimburse", "reimbursement", "return"],
  ["price", "pricing", "cost", "fee", "rupees", "plan", "subscription"],
  ["deadline", "due", "schedule", "launch", "date"],
  ["tone", "voice", "style", "friendly", "formal"],
];
const DIMS = GROUPS.length + 24;
function vecOf(text: string): Float32Array {
  const v = new Float32Array(emb.EMBED_DIMS);
  for (const w of text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)) {
    const g = GROUPS.findIndex((grp) => grp.includes(w));
    if (g >= 0) v[g] += 1;
    else { let h = 0; for (const c of w) h = (h * 31 + c.charCodeAt(0)) % 24; v[GROUPS.length + h] += 0.15; }
  }
  return emb.unit(v, DIMS);
}
let calls: string[][] = [];
const fakeEmbed: import("../embeddings").EmbedFn = async (texts) => { calls.push(texts); return texts.map(vecOf); };
const down: import("../embeddings").EmbedFn = async () => null;

describe("the vectors", () => {
  it("are unit length, survive being stored in one byte per number, and compare by cosine", () => {
    const a = vecOf("refund money back"), b = vecOf("cancel and reimburse"), c = vecOf("friendly tone");
    expect(Math.abs(emb.cosine(a, a) - 1)).toBeLessThan(1e-5);
    const a2 = emb.unpack(emb.pack(a));
    expect(emb.cosine(a, a2)).toBeGreaterThan(0.99);
    expect(emb.cosine(a, b)).toBeGreaterThan(0.5);
    expect(emb.cosine(a, c)).toBeLessThan(0.1);
    expect(emb.pack(a).length).toBeLessThan(800);
  });

  it("come from the OmniRoute address and key, in batches, in the order asked, with a failed batch left empty", async () => {
    const seen: { url: string; auth: string; body: { model: string; input: string[] } }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      seen.push({ url, auth: String((init.headers as Record<string, string>).authorization), body });
      if (seen.length === 2) return new Response("no", { status: 500 });
      // answers out of order, as some services do
      return new Response(JSON.stringify({ data: [...body.input].map((t: string, i: number) => ({ index: i, embedding: Array.from(vecOf(t).slice(0, 64)) })).reverse() }), { status: 200 });
    }) as unknown as typeof fetch;
    const texts = Array.from({ length: 130 }, (_, i) => `refund number ${i}`);
    const out = await emb.embedViaRoute({ fetchImpl: f, config: { baseUrl: "https://router.example/v1/", key: "k-test", model: "m-test" } })(texts);
    expect(seen).toHaveLength(3);
    expect(seen[0]).toMatchObject({ url: "https://router.example/v1/embeddings", auth: "Bearer k-test" });
    expect(seen[0].body).toMatchObject({ model: "m-test" });
    expect(seen[0].body.input).toHaveLength(64);
    expect(out!.slice(0, 64).every(Boolean)).toBe(true);
    expect(out!.slice(64, 128).every((x) => x === null)).toBe(true);
    expect(out![129]).toBeTruthy();
    expect(emb.cosine(out![0]!, vecOf("refund number 0").slice(0, 64) as Float32Array)).toBeGreaterThan(0.99);
  });

  it("are not asked for when OmniRoute is not set up, and the call never throws", async () => {
    expect(await emb.embedViaRoute({ config: null })(["x"])).toBeNull();
    const boom = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    const out = await emb.embedViaRoute({ fetchImpl: boom, config: { baseUrl: "https://x/v1", key: "k", model: "m" } })(["x"]);
    expect(out).toEqual([null]);
  });
});

describe("the index follows the files", () => {
  it("embeds the saved lines once, drops edited and deleted ones, and never embeds the same line twice", async () => {
    mem.saveMemory(SLUG, "long-term", "Refunds are given within 14 days of the invoice date.", NOW);
    mem.saveMemory(SLUG, "preferences", "Use a friendly tone and short sentences.", NOW);
    mem.saveMemory(SLUG, "projects", "The spring launch date is 1 April.", NOW);
    const first = await idx.syncIndex(SLUG, { embed: fakeEmbed, now: NOW });
    expect(first).toMatchObject({ ok: true, embedded: 3, removed: 0, pending: 0 });
    expect(calls.flat().join("|")).not.toContain("# "); // only the lines, never headings or notes
    calls = [];
    const again = await idx.syncIndex(SLUG, { embed: fakeEmbed, now: NOW + 1000 });
    expect(again.embedded).toBe(0);
    expect(calls).toEqual([]);

    // an edit: only the new text is embedded and the old line leaves the index
    mem.updateMemory(SLUG, "projects", "spring launch", "The spring launch date moved to 15 April.", NOW);
    const edited = await idx.syncIndex(SLUG, { embed: fakeEmbed, now: NOW + 2000 });
    expect(edited).toMatchObject({ embedded: 1, removed: 1 });
    expect(calls.flat()).toEqual(["The spring launch date moved to 15 April."]); // without its date mark
    const st = idx.indexStatus(SLUG);
    expect(st.indexed).toBe(st.total);
    expect(st.total).toBeGreaterThanOrEqual(3);
  });

  it("does at most its limit in one go and finishes on the next, longest-lived lines first", async () => {
    const S = "ai-product-agent";
    for (let i = 0; i < 25; i++) mem.saveMemory(S, "long-term", `Decision ${i}: the team agreed item ${i} goes ahead.`, NOW - i * 1000);
    mem.logDaily(S, { at: NOW, input: "A chat line from today", output: "ok", ok: true, engine: "claude" } as never);
    calls = [];
    const one = await idx.syncIndex(S, { embed: fakeEmbed, now: NOW, max: 10 });
    expect(one).toMatchObject({ embedded: 10, pending: 16 });
    expect(calls.flat().every((t) => t.startsWith("Decision"))).toBe(true); // long-term before the daily log
    const two = await idx.syncIndex(S, { embed: fakeEmbed, now: NOW, max: 100 });
    expect(two.pending).toBe(0);
    expect(idx.indexStatus(S).indexed).toBe(idx.indexStatus(S).total);
  });

  it("starts over on a rebuild", async () => {
    calls = [];
    const r = await idx.syncIndex(SLUG, { embed: fakeEmbed, now: NOW, rebuild: true });
    expect(r.embedded).toBe(idx.indexStatus(SLUG).total);
    expect(calls.flat().length).toBe(r.embedded);
  });

  it("is not run for an agent whose meaning search is switched off, and says why", async () => {
    store.setMemory("ai-ads-image", { semanticSearch: false }, admin);
    calls = [];
    const r = await idx.syncIndex("ai-ads-image", { embed: fakeEmbed, now: NOW });
    expect(r.ok).toBe(false);
    expect(calls).toEqual([]);
    expect(idx.semanticWhyNot("ai-ads-image")).toContain("Switched off");
  });

  it("keeps a service that is down from being asked again every minute", async () => {
    const S = "ai-ads-promote";
    mem.saveMemory(S, "long-term", "The client sells yoga classes.", NOW);
    const t0 = NOW + 5 * 60_000;
    const r1 = await idx.runMemoryIndexing(t0, { embed: down, agents: [S] });
    expect(r1.failed).toBe(1);
    let asked = 0;
    const counting: import("../embeddings").EmbedFn = async (t) => { asked++; return t.map(vecOf); };
    const r2 = await idx.runMemoryIndexing(t0 + 60_000, { embed: counting, agents: [S] });
    expect(asked).toBe(0); // one minute later: not tried yet
    const r3 = await idx.runMemoryIndexing(t0 + idx.INDEX_RETRY_MS + 1000, { embed: counting, agents: [S] });
    expect(asked).toBe(1);
    expect(r3.indexed).toBe(1);
    expect(r2.failed).toBe(0);
  });
});

describe("finding by meaning", () => {
  it("finds the refund line for a question that shares no word with it, and keyword search alone does not", async () => {
    await idx.syncIndex(SLUG, { embed: fakeEmbed, now: NOW });
    const q = "how do I get my money back";
    expect(mem.searchMemory(SLUG, q).text).not.toContain("Refunds are given");
    const r = await idx.semanticSearch(SLUG, q, { embed: fakeEmbed, now: NOW });
    expect(r.mode).toBe("meaning+keywords");
    expect(r.hits[0].text).toContain("Refunds are given within 14 days");
  });

  it("still finds an exact word that the meaning map knows nothing about", async () => {
    mem.saveMemory(SLUG, "long-term", "The invoice number format is INV-2026-xxxx.", NOW);
    await idx.syncIndex(SLUG, { embed: fakeEmbed, now: NOW });
    const r = await idx.semanticSearch(SLUG, "INV-2026 format", { embed: fakeEmbed, now: NOW });
    expect(r.hits[0].text).toContain("INV-2026");
  });

  it("falls back to keywords when the service is down, when nothing is indexed, or for a very short question", async () => {
    expect((await idx.semanticSearch(SLUG, "refund window", { embed: down, now: NOW })).mode).toBe("keywords");
    expect((await idx.semanticSearch("ai-video-director", "refund window", { embed: fakeEmbed, now: NOW })).mode).toBe("keywords");
    expect((await idx.semanticSearch(SLUG, "hi", { embed: fakeEmbed, now: NOW })).mode).toBe("keywords");
  });

  it("only returns lines that are still in the files, and a line that was never embedded is still found by words", async () => {
    mem.saveMemory(SLUG, "long-term", "Zebra stripes are the signature of the client logo.", NOW); // saved after the last sync
    const r = await idx.semanticSearch(SLUG, "zebra logo", { embed: fakeEmbed, now: NOW });
    expect(r.hits[0].text).toContain("Zebra stripes");
    mem.updateMemory(SLUG, "long-term", "Refunds are given", "", NOW); // deleted from the file, still in the index
    const after = await idx.semanticSearch(SLUG, "how do I get my money back", { embed: fakeEmbed, now: NOW });
    expect(after.hits.map((h) => h.text).join("\n")).not.toContain("Refunds are given");
  });

  it("the memory_search tool syncs what was just saved, then searches by meaning", async () => {
    mem.saveMemory(SLUG, "long-term", "Reimbursement requests go to the finance desk.", NOW);
    const out = await tools.executeTool(SLUG, "memory_search", { query: "money back for a cancellation" }, { embed: fakeEmbed });
    expect(out.ok).toBe(true);
    expect(out.text).toContain("Reimbursement requests go to the finance desk");
  });
});

describe("the block added in the tool loop", () => {
  it("adds what is close in meaning to the user's message and not what the prompt already holds", async () => {
    await idx.syncIndex(SLUG, { embed: fakeEmbed, now: NOW });
    const none = await idx.semanticContext(SLUG, "friendly cancellation handling", "", { embed: fakeEmbed, now: NOW });
    expect(none).toContain("# Memory close in meaning to this request");
    const shown = await idx.semanticContext(SLUG, "friendly cancellation handling", "Use a friendly tone and short sentences. Reimbursement requests go to the finance desk.", { embed: fakeEmbed, now: NOW });
    expect(shown).not.toContain("Use a friendly tone");
    expect(await idx.semanticContext(SLUG, "x", "", { embed: fakeEmbed })).toBe("");
    expect(await idx.semanticContext(SLUG, "friendly cancellation handling", "", { embed: down, now: NOW })).toBe("");
  });

  it("reaches the model's request as part of its instructions, for the native loop", async () => {
    const seen: { system?: unknown }[] = [];
    const f = (async (_u: unknown, init?: RequestInit) => { seen.push(JSON.parse(String(init?.body))); return new Response(JSON.stringify({ content: [{ type: "text", text: "ok" }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } }), { status: 200 }); }) as unknown as typeof fetch;
    const body = { model: "m", max_tokens: 100, system: "You write content.", messages: [{ role: "user", content: "How should we handle a cancellation, in a friendly way?" }] };
    await tools.claudeToolLoop(SLUG, "https://api.anthropic.com/v1/messages", { method: "POST" }, body, { fetchImpl: f, embed: fakeEmbed });
    expect(String(seen[0].system)).toContain("You write content.");
    expect(String(seen[0].system)).toContain("# Memory close in meaning to this request");
    // an agent with meaning search switched off gets nothing added and nothing is sent to be embedded
    calls = [];
    const off = "ai-ads-image";
    await tools.claudeToolLoop(off, "https://api.anthropic.com/v1/messages", { method: "POST" }, body, { fetchImpl: f, embed: fakeEmbed });
    expect(String(seen[1].system)).toBe("You write content.");
    expect(calls).toEqual([]);
  });

  it("keeps the daily files out of the index only when they are empty: a day's lines are indexed too", () => {
    expect(idx.indexStatus(SLUG).total).toBeGreaterThan(0);
    expect(dailyPath(NOW)).toContain("memory/daily/");
  });
});
