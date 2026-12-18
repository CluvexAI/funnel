// The semantic index of an agent's memory (RAG). The memory files stay the editable source of truth; every saved line in them also has an
// embedding in this index, kept per agent in its own store (not in the agent config, which is rewritten on every save and must stay small).
//
//   • syncIndex   brings the index in line with the files: new lines are embedded, lines that were edited or deleted are dropped. A line is
//                 identified by a hash of its file and text, so an unchanged line is never embedded twice.
//   • semanticSearch  finds lines by MEANING and by KEYWORDS and blends the two lists (reciprocal rank fusion), then weighs each line by its file
//                 (long-term and profile above the daily log) and its age. With no embeddings it is the keyword search alone.
//   • semanticContext  the block the agent is handed for a request: the best matches by meaning that its prompt does not already hold.
//
// Everything here degrades to the keyword search: no key, OmniRoute off, the setting switched off, a failed call. Never throws.

import { docIO } from "@/lib/insforge/doc-store";
import { contentHash } from "./files";
import { cosine, embedViaRoute, embedWhyNot, embedModel, EMBED_DIMS, pack, unpack, type EmbedFn } from "./embeddings";
import { entriesOf, fileWeight, formatHit, normText, recency, retrieve, tokens, type MemoryEntry, type MemoryHit } from "./memory-retrieve";
import { getMemory, listAgents, listFiles } from "./store";
import type { AgentFile } from "./types";

interface IndexEntry { path: string; date: string; text: string; v: string }
interface AgentIndex { model: string; dims: number; entries: Record<string, IndexEntry>; syncedAt: number; tokens: number; attemptedAt?: number }
interface IndexDoc { version: 1; agents: Record<string, AgentIndex> }

const io = docIO("agent-memory-index", "AGENT_MEMORY_INDEX_PATH", "agent-memory-index.json");
const read = (): IndexDoc => {
  const raw = io.read() as Partial<IndexDoc> | null;
  return { version: 1, agents: raw && typeof raw.agents === "object" && raw.agents ? (raw.agents as Record<string, AgentIndex>) : {} };
};
const empty = (): AgentIndex => ({ model: embedModel(), dims: EMBED_DIMS, entries: {}, syncedAt: 0, tokens: 0 });

/** The most new lines embedded in one go (the rest follow on the next sync), so one call never turns into a long job. */
export const MAX_NEW_PER_SYNC = 200;
/** A match by meaning must be at least this close, or it is not a match at all (with the real model, true matches score about 0.3 to 0.5 and unrelated lines under 0.2). */
export const MIN_COSINE = 0.25;
const RRF_K = 60;
const SEM_POOL = 40;

/** What is embedded: the line without its "(date)" mark, which says nothing about meaning. */
const plain = (text: string): string => text.replace(/^\(\d{4}-\d{2}-\d{2}\)\s*/, "");
const keyOf = (e: Pick<MemoryEntry, "path" | "text">): string => contentHash(`${e.path}|${e.text}`);
const memoryFiles = (slug: string): AgentFile[] => listFiles(slug).filter((f) => f.kind === "memory_part");
const currentEntries = (files: Pick<AgentFile, "path" | "content">[]): Map<string, MemoryEntry> => {
  const m = new Map<string, MemoryEntry>();
  for (const f of files) for (const e of entriesOf(f)) m.set(keyOf(e), e);
  return m;
};

export interface IndexStatus { enabled: boolean; reason: string; indexed: number; total: number; model: string; syncedAt: number }

/** Is meaning search on for this agent, and why not when it is not. */
export function semanticWhyNot(slug: string): string {
  if (getMemory(slug).semanticSearch === false) return "Switched off for this agent.";
  return embedWhyNot();
}

function statusFrom(doc: IndexDoc, slug: string): IndexStatus {
  const why = semanticWhyNot(slug);
  const idx = doc.agents[slug];
  const cur = currentEntries(memoryFiles(slug));
  const indexed = idx ? [...cur.keys()].filter((k) => idx.entries[k]).length : 0;
  return { enabled: !why, reason: why, indexed, total: cur.size, model: idx?.model ?? embedModel(), syncedAt: idx?.syncedAt ?? 0 };
}
export const indexStatus = (slug: string): IndexStatus => statusFrom(read(), slug);

export interface SyncResult { ok: boolean; embedded: number; removed: number; pending: number; message: string }

/** Brings the agent's index in line with its memory files. `rebuild` drops the index first (a new embedding model, or a fresh start). */
export async function syncIndex(slug: string, opts: { embed?: EmbedFn; now?: number; rebuild?: boolean; max?: number; ignoreSetting?: boolean } = {}): Promise<SyncResult> {
  const now = opts.now ?? Date.now();
  try {
    const why = opts.embed ? (getMemory(slug).semanticSearch === false && !opts.ignoreSetting ? "Switched off for this agent." : "") : semanticWhyNot(slug);
    if (why) return { ok: false, embedded: 0, removed: 0, pending: 0, message: why };
    const embed = opts.embed ?? embedViaRoute();
    const doc = read();
    let idx = doc.agents[slug] ?? empty();
    if (opts.rebuild || idx.model !== embedModel() || idx.dims !== EMBED_DIMS) idx = empty();
    const cur = currentEntries(memoryFiles(slug));
    let removed = 0;
    for (const k of Object.keys(idx.entries)) if (!cur.has(k)) { delete idx.entries[k]; removed++; }
    // Profile and long-term lines first, then the newest daily lines.
    const missing = [...cur.entries()].filter(([k]) => !idx.entries[k])
      .sort(([, a], [, b]) => fileWeight(b.path) - fileWeight(a.path) || b.date.localeCompare(a.date));
    const batch = missing.slice(0, opts.max ?? MAX_NEW_PER_SYNC);
    let embedded = 0;
    if (batch.length) {
      const vecs = await embed(batch.map(([, e]) => plain(e.text)));
      if (!vecs || !vecs.some(Boolean)) {
        idx.attemptedAt = now; // a service that is down is not asked again every minute (see runMemoryIndexing)
        doc.agents[slug] = idx; io.write(doc);
        return { ok: false, embedded: 0, removed, pending: missing.length, message: "The embedding service could not be reached." };
      }
      batch.forEach(([k, e], i) => { const v = vecs[i]; if (v) { idx.entries[k] = { path: e.path, date: e.date, text: e.text, v: pack(v) }; embedded++; } });
      idx.tokens += batch.reduce((n, [, e]) => n + Math.ceil(e.text.length / 4), 0);
    }
    idx.syncedAt = now;
    idx.attemptedAt = now;
    if (embedded || removed || opts.rebuild || !doc.agents[slug]) { doc.agents[slug] = idx; io.write(doc); }
    const pending = missing.length - embedded;
    return { ok: true, embedded, removed, pending, message: `${embedded} line${embedded === 1 ? "" : "s"} indexed${removed ? `, ${removed} removed` : ""}${pending ? `, ${pending} still to do` : ""}.` };
  } catch (e) {
    return { ok: false, embedded: 0, removed: 0, pending: 0, message: e instanceof Error ? e.message : "Indexing failed." };
  }
}

export type SearchMode = "meaning+keywords" | "keywords";
export interface SemanticResult { hits: MemoryHit[]; mode: SearchMode }

/**
 * The best matches for a request, by meaning and by keywords together. A line found by both rises; one found by only one still counts. The same
 * weighting as the keyword search then applies (the file's importance, the line's age).
 */
export async function semanticSearch(slug: string, query: string, opts: { embed?: EmbedFn; now?: number; limit?: number; maxChars?: number; files?: Pick<AgentFile, "path" | "content">[] } = {}): Promise<SemanticResult> {
  const now = opts.now ?? Date.now();
  const files = opts.files ?? memoryFiles(slug);
  const limit = opts.limit ?? 12;
  const lexical = retrieve(files, query, { limit: SEM_POOL, now });
  const keywordsOnly = (): SemanticResult => ({ hits: retrieve(files, query, { limit, maxChars: opts.maxChars, now }), mode: "keywords" });
  try {
    if (query.trim().length < 3 || getMemory(slug).semanticSearch === false) return keywordsOnly();
    if (!opts.embed && semanticWhyNot(slug)) return keywordsOnly();
    const idx = read().agents[slug];
    if (!idx || !Object.keys(idx.entries).length) return keywordsOnly();
    const qv = (await (opts.embed ?? embedViaRoute())([query]))?.[0];
    if (!qv) return keywordsOnly();
    const cur = currentEntries(files);
    const near: { k: string; e: MemoryEntry; s: number }[] = [];
    for (const [k, e] of cur) {
      const ie = idx.entries[k];
      if (!ie) continue; // not embedded yet: the keyword list still has it
      const s = cosine(qv, unpack(ie.v));
      if (s >= MIN_COSINE) near.push({ k, e, s });
    }
    near.sort((a, b) => b.s - a.s);
    const fused = new Map<string, { e: MemoryEntry; score: number }>();
    const add = (k: string, e: MemoryEntry, rank: number) => { const x = fused.get(k) ?? { e, score: 0 }; x.score += 1 / (RRF_K + rank); fused.set(k, x); };
    lexical.forEach((h, i) => add(keyOf(h), h, i));
    near.slice(0, SEM_POOL).forEach((n, i) => add(n.k, n.e, i));
    const ranked = [...fused.values()]
      .map(({ e, score }) => ({ ...e, score: score * fileWeight(e.path) * recency(e, now) }))
      .sort((a, b) => b.score - a.score || b.date.localeCompare(a.date));
    const seen = new Set<string>();
    const hits: MemoryHit[] = [];
    let chars = 0;
    for (const h of ranked) {
      const n = normText(h.text);
      if (seen.has(n)) continue;
      const cost = h.text.length + h.path.length + 8;
      if (opts.maxChars !== undefined && chars + cost > opts.maxChars && hits.length) break;
      seen.add(n); hits.push(h); chars += cost;
      if (hits.length >= limit) break;
    }
    return { hits, mode: "meaning+keywords" };
  } catch {
    return keywordsOnly();
  }
}

/**
 * The block added to an agent's request: what its memory says that is close in meaning to what was just asked, minus what its prompt already
 * holds. Empty when meaning search is off, nothing is indexed, or nothing is close. Embeds only the question (one small call), never the index.
 */
export async function semanticContext(slug: string, question: string, alreadyShown: string, opts: { embed?: EmbedFn; now?: number } = {}): Promise<string> {
  try {
    if (tokens(question).length < 2) return "";
    const r = await semanticSearch(slug, question.slice(0, 600), { embed: opts.embed, now: opts.now, limit: 10, maxChars: 2200 });
    if (r.mode !== "meaning+keywords") return "";
    const hits = r.hits.filter((h) => !alreadyShown.includes(plain(h.text))).slice(0, 6);
    return hits.length ? `# Memory close in meaning to this request\n${hits.map((h) => `- ${formatHit(h)}`).join("\n")}` : "";
  } catch { return ""; }
}

export interface IndexReport { checked: number; indexed: number; failed: number }
export const MAX_INDEX_AGENTS_PER_TICK = 2;
/** After a failed attempt (the service is down), the same agent is not tried again for this long. */
export const INDEX_RETRY_MS = 10 * 60_000;

/** One platform tick: a few agents whose index is behind their files, brought up to date. Safe to run every minute. */
export async function runMemoryIndexing(now: number = Date.now(), opts: { embed?: EmbedFn; agents?: string[] } = {}): Promise<IndexReport> {
  const report: IndexReport = { checked: 0, indexed: 0, failed: 0 };
  if (!opts.embed && embedWhyNot()) return report;
  const doc = read(); // one read for the whole tick
  const behind = (opts.agents ?? listAgents().map((a) => a.slug))
    .filter((s) => {
      report.checked++;
      if (getMemory(s).semanticSearch === false) return false;
      const at = doc.agents[s]?.attemptedAt ?? 0;
      if (at > (doc.agents[s]?.syncedAt ?? 0) && now - at < INDEX_RETRY_MS) return false; // the last try failed a moment ago
      const st = statusFrom(doc, s);
      return st.indexed < st.total;
    })
    .sort((a, b) => (doc.agents[a]?.syncedAt ?? 0) - (doc.agents[b]?.syncedAt ?? 0))
    .slice(0, MAX_INDEX_AGENTS_PER_TICK);
  for (const s of behind) {
    const r = await syncIndex(s, { embed: opts.embed, now });
    if (r.ok) report.indexed += r.embedded; else report.failed++;
  }
  return report;
}
