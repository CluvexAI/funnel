// Skill and workspace files for an agent. Text only: the contents are treated as prompt text and are NEVER executed, so scripts and
// binaries are refused. Size is capped, paths are normalised, and a skill's SKILL.md must carry a valid name and description header.

import { createHash } from "node:crypto";
import { DAILY_MAX_KB, FILE_KINDS, MAX_SKILL_FILES, MEMORY_PARTS, MEMORY_PART_DEFAULT_KB, SINGLE_KINDS, isDailyPath, type FileKind, type Skill } from "./types";

export const MAX_FILE_BYTES = 64 * 1024;
export const MAX_FILES_PER_AGENT = 60;

/** Extensions an admin may upload. Anything executable or binary is refused. */
export const TEXT_EXTENSIONS = [".md", ".txt", ".json", ".csv", ".yaml", ".yml"] as const;

export const contentHash = (content: string): string => createHash("sha256").update(content).digest("hex").slice(0, 16);

/** Fixed paths for the single-file kinds. */
export const SINGLE_PATH: Record<string, string> = { claude_md: "CLAUDE.md", memory_md: "MEMORY.md", tasks_md: "TASKS.md" };

export interface SkillHeader { name: string; description: string }

/** Reads the `---` front-matter of a SKILL.md. Returns null when it is missing or malformed. */
export function parseSkillHeader(content: string): SkillHeader | null {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(content.trimStart());
  if (!m) return null;
  const field = (key: string): string => {
    const line = m[1].split(/\r?\n/).find((l) => l.toLowerCase().startsWith(`${key}:`));
    return line ? line.slice(key.length + 1).trim().replace(/^["']|["']$/g, "") : "";
  };
  const name = field("name");
  const description = field("description");
  return name && description ? { name, description } : null;
}

export type FileCheck = { ok: true; path: string; content: string } | { ok: false; error: string };

/** Normalises and validates an upload. `path` is relative ("SKILL.md", "templates/offer.md", "sop/refunds.md"). */
export function validateAgentFile(kind: unknown, rawPath: unknown, rawContent: unknown): FileCheck {
  if (!FILE_KINDS.includes(kind as FileKind)) return { ok: false, error: "Unknown file type." };
  if (typeof rawContent !== "string") return { ok: false, error: "The file has no text content." };
  const content = rawContent.replace(/\r\n/g, "\n");
  if (content.includes("\u0000")) return { ok: false, error: "Only plain text files are accepted." };
  if (Buffer.byteLength(content, "utf8") > MAX_FILE_BYTES) return { ok: false, error: `Files can be at most ${MAX_FILE_BYTES / 1024} KB.` };
  if (!content.trim()) return { ok: false, error: "The file is empty." };

  const k = kind as FileKind;
  let path = SINGLE_KINDS.includes(k) ? SINGLE_PATH[k] : String(rawPath ?? "").trim().replace(/\\/g, "/").replace(/^\/+/, "");
  if (!path) return { ok: false, error: "Give the file a name." };
  if (path.length > 120 || path.split("/").some((seg) => seg === ".." || seg === "." || seg === "") || !/^[\w .\-/]+$/.test(path)) return { ok: false, error: "That file name isn't allowed." };
  if (!SINGLE_KINDS.includes(k) && !TEXT_EXTENSIONS.some((e) => path.toLowerCase().endsWith(e))) {
    return { ok: false, error: `Only text files are accepted (${TEXT_EXTENSIONS.join(", ")}). Scripts and binaries are never stored or run.` };
  }

  if (k === "memory_part") {
    path = path.toLowerCase();
    const daily = isDailyPath(path);
    if (!daily && !/^memory\/[a-z0-9][a-z0-9-]{0,40}\.md$/.test(path)) return { ok: false, error: "A memory file lives at memory/<name>.md (lowercase letters, numbers and hyphens), for example memory/long-term.md." };
    const cap = (daily ? DAILY_MAX_KB : MEMORY_PARTS.find((x) => x.path === path)?.maxKb ?? MEMORY_PART_DEFAULT_KB) * 1024;
    if (Buffer.byteLength(content, "utf8") > cap) return { ok: false, error: `${path} can be at most ${cap / 1024} KB. Memory files stay short on purpose: keep the lines that still matter.` };
  }

  if (k === "skill") {
    // The skill's entry file is SKILL.md at the root of the skill; the rest are supporting files loaded on demand.
    if (path.toLowerCase() === "skill.md") {
      path = "SKILL.md";
      const header = parseSkillHeader(content);
      if (!header) return { ok: false, error: "SKILL.md must start with a header: ---, name: …, description: …, ---." };
      if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(header.name)) return { ok: false, error: "The skill name must be lowercase letters, numbers and hyphens (max 64)." };
      if (header.description.length > 1024) return { ok: false, error: "The skill description can be at most 1024 characters." };
    }
  }
  return { ok: true, path, content };
}

// ─── The shared skill library ─────────────────────────────────────────────────────────────────

/** Text a skill may carry as a supporting file: the usual documents, plus scripts and snippets as TEXT TO READ. Nothing in a skill is ever run. */
export const SKILL_RESOURCE_EXTENSIONS = [...TEXT_EXTENSIONS, ".py", ".js", ".ts", ".sh", ".sql", ".html", ".xml"] as const;
export const SKILL_NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

export type SkillCheck = { ok: true; skill: Pick<Skill, "name" | "description" | "instructions" | "files"> } | { ok: false; error: string };

/** Checks a skill an admin typed in: its name, description, instructions and supporting files. */
export function validateSkill(raw: unknown): SkillCheck {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const name = String(r.name ?? "").trim().toLowerCase();
  if (!SKILL_NAME_RE.test(name)) return { ok: false, error: "The skill name must be lowercase letters, numbers and hyphens (at most 64), for example write-clear-offers." };
  const description = String(r.description ?? "").replace(/\s+/g, " ").trim();
  if (description.length < 10) return { ok: false, error: "Describe in a sentence when the skill should be used: the agent decides from this line alone." };
  if (description.length > 1024) return { ok: false, error: "The skill description can be at most 1024 characters." };
  const instructions = String(r.instructions ?? "").replace(/\r\n/g, "\n").trim();
  if (!instructions) return { ok: false, error: "The skill has no instructions." };
  if (instructions.includes("\u0000") || Buffer.byteLength(instructions, "utf8") > MAX_FILE_BYTES) return { ok: false, error: `The instructions can be at most ${MAX_FILE_BYTES / 1024} KB of plain text.` };
  const list = Array.isArray(r.files) ? (r.files as unknown[]) : [];
  if (list.length > MAX_SKILL_FILES) return { ok: false, error: `A skill can have at most ${MAX_SKILL_FILES} supporting files.` };
  const files: { path: string; content: string }[] = [];
  for (const f of list) {
    const o = (f && typeof f === "object" ? f : {}) as Record<string, unknown>;
    const path = String(o.path ?? "").trim().replace(/\\/g, "/").replace(/^\/+/, "");
    const content = typeof o.content === "string" ? o.content.replace(/\r\n/g, "\n") : "";
    if (!path || path.length > 120 || path.split("/").some((seg) => seg === ".." || seg === "." || seg === "") || !/^[\w .\-/]+$/.test(path)) return { ok: false, error: `The file name "${path.slice(0, 40)}" isn't allowed.` };
    if (path.toLowerCase() === "skill.md") return { ok: false, error: "SKILL.md is the instructions field: it is not a supporting file." };
    if (!SKILL_RESOURCE_EXTENSIONS.some((e) => path.toLowerCase().endsWith(e))) return { ok: false, error: `${path}: only text files are accepted (${SKILL_RESOURCE_EXTENSIONS.join(", ")}). Scripts are kept as text to read; they are never run.` };
    if (!content.trim() || content.includes("\u0000")) return { ok: false, error: `${path} is empty or is not plain text.` };
    if (Buffer.byteLength(content, "utf8") > MAX_FILE_BYTES) return { ok: false, error: `${path} can be at most ${MAX_FILE_BYTES / 1024} KB.` };
    if (files.some((x) => x.path === path)) return { ok: false, error: `${path} is listed twice.` };
    files.push({ path, content });
  }
  return { ok: true, skill: { name, description, instructions, files } };
}
