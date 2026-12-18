// Memory retrieval. An agent can have hundreds of decisions, chats and updates in its memory files: far more than a prompt can carry. So the
// prompt only carries a small, bounded part, and the rest is FOUND when it is needed: ranked by how well each saved line matches the request,
// how important the file is (long-term and the user profile count more than a daily log) and how recent it is.
//
// Pure functions over the files (no store, no network), so the same ranking serves the prompt, the memory search tool and the tests.

import { isDailyPath, type AgentFile } from "./types";

export interface MemoryEntry {
  path: string;
  /** The day the line belongs to: its "(YYYY-MM-DD)" mark, or the day of its daily file. Empty when it has none. */
  date: string;
  text: string;
}
export interface MemoryHit extends MemoryEntry { score: number }

const DATE_MARK = /^\(?(\d{4}-\d{2}-\d{2})\)?\s*/;
const DAY_MS = 86_400_000;
/** A daily line loses half its weight every this many days (never below FLOOR), so last month's chat ranks under last week's. */
const HALF_LIFE_DAYS = 30;
const FLOOR = 0.35;

const STOP = new Set("a an the and or of to in on at for with from by is are was were be been it its this that these those as if then than so do does did not no yes i you we they he she my your our their me us them can could should would will just about into over under out up down more most some any all each very also".split(" "));

/** The words of a text: lower case, no little words, a light stem (plural and -ing/-ed endings), so "campaigns" finds "campaign". */
export function tokens(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.toLowerCase().split(/[^a-z0-9\u0900-\u097f]+/)) {
    if (raw.length < 2 || STOP.has(raw)) continue;
    let w = raw;
    if (w.length > 4 && w.endsWith("ing")) w = w.slice(0, -3);
    else if (w.length > 3 && w.endsWith("ed")) w = w.slice(0, -2);
    else if (w.length > 3 && w.endsWith("es")) w = w.slice(0, -2);
    else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
    out.push(w);
  }
  return out;
}

/** The saved lines of a file (not headings, notes or the "nothing here yet" placeholder). */
export function entriesOf(file: Pick<AgentFile, "path" | "content">): MemoryEntry[] {
  const day = isDailyPath(file.path) ? file.path.slice(-13, -3) : "";
  const out: MemoryEntry[] = [];
  for (const line of file.content.split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#") || t.startsWith(">") || /^\(.*\)$/.test(t)) continue;
    const body = t.replace(/^[-*\s]+/, "");
    if (!body) continue;
    const m = DATE_MARK.exec(body);
    out.push({ path: file.path, date: m ? m[1] : day, text: body });
  }
  return out;
}

/** How much a file's lines matter before the match is counted: what the user decided and prefers outranks the log of what happened. */
export function fileWeight(path: string): number {
  if (path === "memory/long-term.md") return 1.5;
  if (path === "memory/user-preferences.md") return 1.4;
  if (path === "memory/ongoing-projects.md") return 1.3;
  return isDailyPath(path) ? 1 : 1.1;
}

export function recency(e: MemoryEntry, now: number): number {
  if (!isDailyPath(e.path) || !e.date) return 1;
  const age = Math.max(0, (now - Date.parse(`${e.date}T00:00:00Z`)) / DAY_MS);
  return Math.max(FLOOR, Math.pow(0.5, age / HALF_LIFE_DAYS));
}

export const normText = (t: string): string => t.toLowerCase().replace(/^\(\d{4}-\d{2}-\d{2}\)\s*/, "").replace(/[^a-z0-9\u0900-\u097f]+/g, " ").trim();

/**
 * The best matches for a request across all the given files, best first. A line must share at least one meaningful word with the request. The
 * score is BM25 (a word that few lines have counts for more than a common one) times the file's weight times the line's recency. The same
 * fact saved twice appears once.
 */
export function retrieve(files: Pick<AgentFile, "path" | "content">[], query: string, opts: { limit?: number; maxChars?: number; now?: number } = {}): MemoryHit[] {
  const q = [...new Set(tokens(query))].slice(0, 16);
  if (!q.length) return [];
  const now = opts.now ?? Date.now();
  const entries = files.flatMap(entriesOf);
  if (!entries.length) return [];
  const docs = entries.map((e) => tokens(e.text));
  const avg = docs.reduce((n, d) => n + d.length, 0) / docs.length || 1;
  const df = new Map<string, number>();
  for (const d of docs) for (const w of new Set(d)) df.set(w, (df.get(w) ?? 0) + 1);
  const N = docs.length;
  const hits: MemoryHit[] = [];
  entries.forEach((e, i) => {
    const d = docs[i];
    const tf = new Map<string, number>();
    for (const w of d) tf.set(w, (tf.get(w) ?? 0) + 1);
    let s = 0, matched = 0;
    for (const w of q) {
      const f = tf.get(w);
      if (!f) continue;
      matched++;
      const idf = Math.log(1 + (N - (df.get(w) ?? 0) + 0.5) / ((df.get(w) ?? 0) + 0.5));
      s += idf * ((f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (d.length / avg))));
    }
    if (!matched) return;
    s *= 1 + (0.25 * (matched - 1)) / Math.max(1, q.length - 1); // a line with more of the request's words ranks higher
    hits.push({ ...e, score: s * fileWeight(e.path) * recency(e, now) });
  });
  hits.sort((a, b) => b.score - a.score || b.date.localeCompare(a.date));
  const seen = new Set<string>();
  const out: MemoryHit[] = [];
  let chars = 0;
  for (const h of hits) {
    const key = normText(h.text);
    if (seen.has(key)) continue;
    const cost = h.text.length + h.path.length + 8;
    if (opts.maxChars !== undefined && chars + cost > opts.maxChars && out.length) break;
    seen.add(key);
    out.push(h);
    chars += cost;
    if (out.length >= (opts.limit ?? 12)) break;
  }
  return out;
}

export const formatHit = (h: MemoryHit): string => `${h.path}: ${h.text.slice(0, 300)}`;

/**
 * A file that is bigger than the prompt should carry, cut down to `budget` characters: its headings, then the lines that match the request, then
 * the newest of the rest, kept in their own order. `omitted` is how many lines were left out (they stay in the file and are found by search).
 */
export function condenseFile(file: Pick<AgentFile, "path" | "content">, query: string, budget: number, now = Date.now()): { text: string; omitted: number } {
  const lines = file.content.split("\n");
  const keep = new Set<number>();
  let used = 0;
  const entryIdx: number[] = [];
  lines.forEach((l, i) => {
    const t = l.trim();
    if (!t) return;
    if (t.startsWith("#") || t.startsWith(">")) { keep.add(i); used += l.length + 1; } else if (entriesOf({ path: file.path, content: l }).length) entryIdx.push(i);
  });
  const add = (i: number): boolean => {
    if (keep.has(i)) return true;
    const cost = lines[i].length + 1;
    if (used + cost > budget) return false;
    keep.add(i);
    used += cost;
    return true;
  };
  // 1. what matches the request
  const wanted = new Set(retrieve([file], query, { limit: 40, now }).map((h) => normText(h.text)));
  if (wanted.size) for (const i of entryIdx) if (wanted.has(normText(entriesOf({ path: file.path, content: lines[i] })[0].text))) add(i);
  // 2. the newest of the rest: later lines were saved later
  for (let k = entryIdx.length - 1; k >= 0; k--) if (!add(entryIdx[k])) break;
  const omitted = entryIdx.filter((i) => !keep.has(i)).length;
  return { text: lines.filter((_, i) => keep.has(i)).join("\n").trim(), omitted };
}
