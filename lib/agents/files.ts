// Skill and workspace files for an agent. Text only: the contents are treated as prompt text and are NEVER executed, so scripts and
// binaries are refused. Size is capped, paths are normalised, and a skill's SKILL.md must carry a valid name and description header.

import { createHash } from "node:crypto";
import { FILE_KINDS, SINGLE_KINDS, type FileKind } from "./types";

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
