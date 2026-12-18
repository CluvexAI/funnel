// The memory of an agent or employee, as it uses it: list, read, search, save to and update its memory files, and the daily log.
// The files are the ones in lib/agents/types.ts (MEMORY_PARTS and the daily files). Everything an agent saves is redacted of emails, phone numbers and keys
// first, kept short, never saved twice, and every change keeps the earlier version in the file's history. Nothing here talks to the network.

import type { EmbedFn } from "./embeddings";
import { semanticSearch, semanticWhyNot, syncIndex } from "./memory-index";
import { formatHit, retrieve, tokens } from "./memory-retrieve";
import { redact } from "./redact";
import { getMemory, listFiles, pruneDailyFiles, writeMemoryFile } from "./store";
import { DAILY_DIR, DAILY_MAX_KB, MEMORY_PARTS, dailyPath, dayOf, isDailyPath, memoryPartIsEmpty, type AgentFile, type MemoryPartSpec } from "./types";

/** What an agent may call a file in its memory tools. Anything else is refused: an agent only ever touches memory files, never its skills or instructions. */
export const FILE_ALIASES: Record<string, string> = {
  preferences: "memory/user-preferences.md", "user-preferences": "memory/user-preferences.md", profile: "memory/user-preferences.md",
  projects: "memory/ongoing-projects.md", "ongoing-projects": "memory/ongoing-projects.md",
  "long-term": "memory/long-term.md", longterm: "memory/long-term.md", decisions: "memory/long-term.md", facts: "memory/long-term.md",
};

/** One saved line stays at most this long, so a file is a list of facts and not a pasted conversation. */
export const MAX_LINE_CHARS = 400;
/** What one memory tool call may return. */
export const MAX_READ_CHARS = 6000;
export const MAX_SEARCH_HITS = 12;

export type MemoryResult = { ok: true; text: string } | { ok: false; text: string };
const fail = (text: string): MemoryResult => ({ ok: false, text });

const author = (slug: string): string => `agent:${slug}`;
const memoryFiles = (slug: string): AgentFile[] => listFiles(slug).filter((f) => f.kind === "memory_part");

/** The path a name stands for: an alias ("preferences", "projects", "long-term"), "today", a date, or a full memory/… path. Null when it is none of them. */
export function resolvePath(name: string, now = Date.now()): string | null {
  const n = name.trim().toLowerCase().replace(/\\/g, "/");
  if (!n) return null;
  if (n === "today") return dailyPath(now);
  if (n === "yesterday") return dailyPath(now - 86_400_000);
  if (/^\d{4}-\d{2}-\d{2}$/.test(n)) return `${DAILY_DIR}${n}.md`;
  if (FILE_ALIASES[n]) return FILE_ALIASES[n];
  // Anything else must be spelled as a memory path. A bare name like SKILL.md is not a memory file, so it is refused rather than guessed.
  if (!n.startsWith("memory/")) return null;
  const full = n.endsWith(".md") ? n : `${n}.md`;
  return isDailyPath(full) || /^memory\/[a-z0-9][a-z0-9-]{0,40}\.md$/.test(full) ? full : null;
}

const specOf = (path: string): MemoryPartSpec | undefined => MEMORY_PARTS.find((x) => x.path === path);
const headerFor = (slug: string, path: string): string => {
  const spec = specOf(path);
  return spec ? `# ${spec.title}\n> ${spec.purpose}\n\n` : isDailyPath(path) ? `# ${path.slice(DAILY_DIR.length, -3)}: what happened today\n\n` : `# ${path.slice(7, -3)}\n\n`;
};

/** Every memory file with what it is for: the model uses this to decide where something belongs. */
export function listMemory(slug: string): MemoryResult {
  const files = memoryFiles(slug).sort((a, b) => (isDailyPath(a.path) === isDailyPath(b.path) ? a.path.localeCompare(b.path) : isDailyPath(a.path) ? 1 : -1));
  const lines = files.map((f) => {
    const spec = specOf(f.path);
    const what = spec ? spec.purpose : isDailyPath(f.path) ? "Daily log: what was talked about and done that day." : "Custom memory file.";
    return `- ${f.path} (${(f.size / 1024).toFixed(1)} KB${memoryPartIsEmpty(f.content) ? ", empty" : ""}): ${what}`;
  });
  return { ok: true, text: lines.length ? lines.join("\n") : "No memory files yet." };
}

export function readMemory(slug: string, name: string, now = Date.now()): MemoryResult {
  const path = resolvePath(name, now);
  if (!path) return fail(`${name} is not a memory file. Use memory_list to see them.`);
  const f = memoryFiles(slug).find((x) => x.path === path);
  if (!f) return fail(`There is no ${path} yet.`);
  if (memoryPartIsEmpty(f.content)) return { ok: true, text: `${path} is empty.` };
  return { ok: true, text: f.content.length > MAX_READ_CHARS ? `${f.content.slice(0, MAX_READ_CHARS)}\n(cut: the file is longer; search it for what you need)` : f.content };
}

/** Looks for a word or phrase in every memory file, the daily ones included (newest first). Returns the matching lines with their file. */
export function searchMemory(slug: string, query: string, now = Date.now()): MemoryResult {
  if (!tokens(query).length) return fail("Say what to look for.");
  // Every memory file (the profile, long-term and ALL the daily files) is searched, and the best matches come back, not the first twelve found.
  const hits = retrieve(memoryFiles(slug), query, { limit: MAX_SEARCH_HITS, maxChars: MAX_READ_CHARS, now });
  return { ok: true, text: hits.length ? hits.map(formatHit).join("\n") : "Nothing in memory matches that." };
}

/**
 * The search the agent's tool uses: by meaning and by keywords together when the memory is embedded, keywords alone when it is not. Lines that
 * were saved since the last sync are embedded first (a small call), so what was just saved can be found by meaning at once.
 */
export async function searchMemoryAsync(slug: string, query: string, now = Date.now(), embed?: EmbedFn): Promise<MemoryResult> {
  if (!tokens(query).length) return fail("Say what to look for.");
  if (embed || !semanticWhyNot(slug)) await syncIndex(slug, { embed, now, max: 60 });
  const r = await semanticSearch(slug, query, { embed, now, limit: MAX_SEARCH_HITS, maxChars: MAX_READ_CHARS });
  return { ok: true, text: r.hits.length ? r.hits.map(formatHit).join("\n") : "Nothing in memory matches that." };
}

/** redact() reads a date like 2026-12-17 as a phone number, so dates are set aside while it runs and put back after. */
function redactKeepDates(text: string): string {
  const dates: string[] = [];
  const masked = text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (d) => `ZDATEZ${dates.push(d) - 1}Z`);
  return redact(masked).replace(/ZDATEZ(\d+)Z/g, (_m, i: string) => dates[Number(i)] ?? "");
}
const clean = (text: string): string => redactKeepDates(text).replace(/\s+/g, " ").trim().slice(0, MAX_LINE_CHARS);
const norm = (t: string): string => t.toLowerCase().replace(/^[-*\s]+/, "").replace(/^\(\d{4}-\d{2}-\d{2}\)\s*/, "").replace(/[^a-z0-9\u0900-\u097f]+/g, " ").trim();

/** Adds one fact to a file, dated. Already there (same words) means nothing is added. Creates the file with its heading when it is not there yet. */
export function saveMemory(slug: string, name: string, text: string, now = Date.now()): MemoryResult {
  if (!getMemory(slug).agentWrites) return fail("Saving to memory is switched off for this agent.");
  const path = resolvePath(name, now);
  if (!path) return fail(`${name} is not a memory file. Use preferences, projects, long-term, today, or a name like memory/notes.md.`);
  const line = clean(text);
  if (line.length < 3) return fail("Give the fact to save, in a sentence.");
  const existing = memoryFiles(slug).find((f) => f.path === path);
  const base = existing?.content ?? headerFor(slug, path);
  const lines = base.split("\n");
  if (lines.some((l) => norm(l) === norm(line) && norm(l))) return { ok: true, text: `Already saved in ${path}.` };
  const body = (memoryPartIsEmpty(base) ? base.split("\n").filter((l) => !/^\(.*\)$/.test(l.trim())).join("\n") : base).replace(/\s+$/, "");
  const next = `${body}\n- (${dayOf(now)}) ${line}\n`;
  const w = writeMemoryFile(slug, path, isDailyPath(path) ? trimDaily(next) : next, author(slug));
  return w.ok ? { ok: true, text: `Saved to ${path}.` } : fail(w.error);
}

/**
 * Changes a fact that is already saved: the one line that contains `find` becomes `replacement` (dated), or is removed when `replacement` is empty.
 * It must match exactly one line, so the agent never rewrites the wrong fact.
 */
export function updateMemory(slug: string, name: string, find: string, replacement: string, now = Date.now()): MemoryResult {
  if (!getMemory(slug).agentWrites) return fail("Changing memory is switched off for this agent.");
  const path = resolvePath(name, now);
  if (!path) return fail(`${name} is not a memory file.`);
  const f = memoryFiles(slug).find((x) => x.path === path);
  if (!f) return fail(`There is no ${path} yet.`);
  const needle = find.trim().toLowerCase();
  if (needle.length < 3) return fail("Give some words of the line to change.");
  const lines = f.content.split("\n");
  const at = lines.map((l, i) => (!l.trim().startsWith("#") && !l.trim().startsWith(">") && l.toLowerCase().includes(needle) ? i : -1)).filter((i) => i >= 0);
  if (at.length === 0) return fail("No line in that file has those words. Search memory first.");
  if (at.length > 1) return fail(`${at.length} lines match. Use more of the line so exactly one matches.`);
  const rep = clean(replacement);
  if (rep) lines[at[0]] = `- (${dayOf(now)}) ${rep}`; else lines.splice(at[0], 1);
  const w = writeMemoryFile(slug, path, lines.join("\n").replace(/\s+$/, "") + "\n", author(slug));
  return w.ok ? { ok: true, text: rep ? `Updated in ${path}.` : `Removed from ${path}.` } : fail(w.error);
}

// ─── The daily log ───────────────────────────────────────────────────────────────

/** Keeps a day's file under its size by dropping its oldest entries (never the heading). */
function trimDaily(content: string): string {
  const cap = DAILY_MAX_KB * 1024;
  if (Buffer.byteLength(content, "utf8") <= cap) return content;
  const lines = content.split("\n");
  const head = lines.filter((l) => l.startsWith("#"));
  let rest = lines.filter((l) => l.trim() && !l.startsWith("#"));
  while (rest.length > 1 && Buffer.byteLength([...head, "", ...rest].join("\n"), "utf8") > cap - 64) rest = rest.slice(1);
  return [...head, "", ...rest].join("\n") + "\n";
}

const timeOf = (at: number): string => new Date(at + 330 * 60_000).toISOString().slice(11, 16);
const oneLine = (t: string, n: number): string => redactKeepDates(t).replace(/\s+/g, " ").trim().slice(0, n);

/**
 * Writes what just happened to today's daily file: who asked, what was answered, and whether it worked. Redacted and clipped; never throws and never
 * blocks the agent. Old days are cleared once a day's file is first written, past the agent's retention.
 */
export function logDaily(slug: string, e: { at: number; input: string; output: string; ok: boolean; kind?: string }): void {
  try {
    if (!getMemory(slug).dailyLog) return;
    const path = dailyPath(e.at);
    const existing = memoryFiles(slug).find((f) => f.path === path);
    const entry = `- ${timeOf(e.at)} ${e.kind ?? "Run"}${e.ok ? "" : " (failed)"}: ${oneLine(e.input, 220)} → ${oneLine(e.output, 280) || "(no answer)"}`;
    const next = `${existing?.content ?? headerFor(slug, path)}`.replace(/\s+$/, "") + `\n${entry}\n`;
    writeMemoryFile(slug, path, trimDaily(next), author(slug));
    if (!existing) pruneDailyFiles(slug, e.at);
  } catch { /* the log never stops the agent */ }
}
