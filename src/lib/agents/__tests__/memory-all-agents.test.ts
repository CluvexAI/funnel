// Every AI agent and AI employee: detailed history lives in the vector index and comes into a request only when it is relevant.
// For each agent in the real registry: the prompt carries no daily file, an unrelated request pulls none of the history in, a related question
// finds the right line by meaning, and an unrelated question finds nothing. The embedding model is a fake with a small map of related words.

import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "agents-allmem-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json");
process.env.AGENT_MEMORY_INDEX_PATH = path.join(dir, "index.json");

const store = await import("../store");
const mem = await import("../memory");
const emb = await import("../embeddings");
const idx = await import("../memory-index");
const { resolveAgent } = await import("../runtime");
const { dailyPath } = await import("../types");

const NOW = Date.UTC(2026, 11, 17, 6, 0);
const DAY = 86_400_000;
const GROUPS = [
  ["refund", "refunds", "cancel", "cancellation", "money", "reimburse", "return"],
  ["price", "pricing", "cost", "fee", "rupees", "discount", "plan"],
  ["deadline", "due", "launch", "date", "live", "campaign"],
  ["tone", "voice", "style", "friendly", "formal"],
  ["sea", "ocean", "poem", "waves", "beach"],
];
const vecOf = (text: string): Float32Array => {
  const v = new Float32Array(emb.EMBED_DIMS);
  for (const w of text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)) {
    const g = GROUPS.findIndex((grp) => grp.includes(w));
    if (g >= 0) v[g] += 1;
    else { let h = 0; for (const c of w) h = (h * 31 + c.charCodeAt(0)) % 24; v[GROUPS.length + h] += 0.15; }
  }
  return emb.unit(v, GROUPS.length + 24);
};
const embed: import("../embeddings").EmbedFn = async (texts) => texts.map(vecOf);

const NEEDLE = "The client asked how to cancel and was told refunds are paid within 14 days.";
const HISTORY = [
  "Discussed the Diwali banner colours with the client.", "Sent three caption options for the reel.", "The client likes short headlines.",
  "Reviewed last week's report and fixed two typos.", "Uploaded the new product photos.", NEEDLE, "Booked the photographer for Saturday.",
];

const agents = store.listAgents();

describe("every agent keeps detailed history in the index and brings it in only when relevant", () => {
  it("has the 21 agents of the registry", () => { expect(agents.length).toBeGreaterThanOrEqual(21); });

  it.each(agents.map((a) => [a.slug, a.cls]))("%s (class %s)", async (slug) => {
    // 30 days of history: the daily files, written the way the platform writes them
    for (let d = 1; d <= 30; d++) {
      const lines = HISTORY.map((h, i) => `- 1${i}:00 Chat: ${h} Day ${d}. → noted`);
      store.writeMemoryFile(slug, dailyPath(NOW - d * DAY), `# ${slug}: day ${d}\n\n${d === 12 ? lines.join("\n") : lines.filter((l) => !l.includes("refunds are paid")).join("\n")}\n`, `agent:${slug}`);
    }
    mem.saveMemory(slug, "preferences", "Use a friendly tone and short sentences.", NOW);

    // 1. the prompt carries no daily file, whatever the request, and stays small
    const plain = resolveAgent(slug, { now: NOW });
    const unrelated = resolveAgent(slug, { task: "write a poem about the sea", now: NOW });
    for (const r of [plain, unrelated]) {
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      expect(r.config.systemPrompt).not.toContain("# Memory: memory/daily/");
      expect(r.config.systemPrompt).not.toContain("Diwali banner");
      expect(r.config.systemPrompt).not.toContain(NEEDLE);
      expect(r.config.systemPrompt.length).toBeLessThan(60_000);
    }
    expect(unrelated.ok && unrelated.config.systemPrompt).not.toContain("# Relevant memory");
    expect(plain.ok && plain.config.systemPrompt).toContain("Use a friendly tone and short sentences."); // the profile is always there

    // 2. the history is in the vector index (all of it, in steps)
    let guard = 0;
    while (idx.indexStatus(slug).indexed < idx.indexStatus(slug).total && guard++ < 10) await idx.syncIndex(slug, { embed, now: NOW });
    const st = idx.indexStatus(slug);
    expect(st.total).toBeGreaterThan(30 * 6);
    expect(st.indexed).toBe(st.total);

    // 3. a question in other words finds the right line by meaning
    const found = await idx.semanticSearch(slug, "how can the customer get money returned", { embed, now: NOW });
    expect(found.mode).toBe("meaning+keywords");
    expect(found.hits[0].text).toContain("refunds are paid within 14 days");
    expect(found.hits[0].path).toBe(dailyPath(NOW - 12 * DAY));
    const block = await idx.semanticContext(slug, "how can the customer get money returned", "", { embed, now: NOW });
    expect(block).toContain("refunds are paid within 14 days");
    expect(block.length).toBeLessThan(2400); // a handful of lines, not the history

    // 4. an unrelated question brings nothing in
    expect(await idx.semanticContext(slug, "write a poem about the sea and the waves", "", { embed, now: NOW })).toBe("");
  }, 60_000);
});
