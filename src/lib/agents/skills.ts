// Using the shared skill library: what an agent is told about its skills, and the two tools that load one. Only a skill's name and description are in
// the prompt; its instructions and supporting files are read with skill_read when the task fits, so a library of many skills costs a few lines.
// Everything a skill holds is text to read. Nothing in it is ever run (the server has no sandbox for that).

import { getAgentSkills } from "./store";
import type { Skill } from "./types";

/** What one skill_read call may return. A longer file is cut, and the end says so. */
export const SKILL_READ_MAX_CHARS = 12_000;

export const skillSummaries = (slug: string): { name: string; description: string }[] => {
  try { return getAgentSkills(slug).map((s) => ({ name: s.name, description: s.description })); } catch { return []; }
};

/** The prompt section that names the skills. Empty when the agent has none, so an agent without skills is exactly as before. */
export function renderSkills(skills: { name: string; description: string }[]): string {
  if (!skills.length) return "";
  return [
    "# Skills you can use",
    "A skill is a set of instructions, with templates and reference notes, that teaches you how to do one kind of task. Only their names are shown here.",
    "When the task fits a skill, load it with skill_read BEFORE you start, then follow it. If none fits, carry on without one.",
    "Scripts and code in a skill are examples to read; you cannot run them.",
    ...skills.map((s) => `- ${s.name}: ${s.description}`),
  ].join("\n");
}

const clipText = (t: string): string => (t.length > SKILL_READ_MAX_CHARS ? `${t.slice(0, SKILL_READ_MAX_CHARS)}\n[…cut: ${t.length - SKILL_READ_MAX_CHARS} more characters. Ask for a smaller file or section.]` : t);

const filesLine = (s: Skill): string => (s.files.length ? `Supporting files (read one with skill_read and its path): ${s.files.map((f) => `${f.path} (${(f.content.length / 1024).toFixed(1)} KB)`).join(", ")}` : "This skill has no supporting files.");

/** skill_list and skill_read, for the skills enabled for this agent only. */
export function runSkillTool(slug: string, fn: string, args: Record<string, unknown>): { ok: boolean; text: string } {
  const skills = getAgentSkills(slug);
  if (fn === "list") return { ok: true, text: skills.length ? skills.map((s) => `- ${s.name}: ${s.description}`).join("\n") : "No skills are enabled for you." };
  if (fn !== "read") return { ok: false, text: "That skill tool does not exist." };
  const name = typeof args.name === "string" ? args.name.trim().toLowerCase() : "";
  const s = skills.find((x) => x.name === name);
  if (!s) return { ok: false, text: `You do not have a skill called "${name.slice(0, 60)}". Your skills: ${skills.map((x) => x.name).join(", ") || "none"}.` };
  const path = typeof args.file === "string" ? args.file.trim().replace(/\\/g, "/").replace(/^\/+/, "") : "";
  if (!path) return { ok: true, text: clipText(`# Skill: ${s.name}\n${s.description}\n\n${s.instructions}\n\n${filesLine(s)}`) };
  const f = s.files.find((x) => x.path === path);
  if (!f) return { ok: false, text: `The skill ${s.name} has no file "${path.slice(0, 80)}". ${filesLine(s)}` };
  return { ok: true, text: clipText(`# ${s.name}: ${f.path}\n${f.content}`) };
}
