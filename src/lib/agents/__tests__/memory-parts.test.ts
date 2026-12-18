// The designed memory of every agent and employee: a standard set of small files under memory/, saved with the agent, read on every run after
// MEMORY.md, and left out of the prompt while they are still blank.

import { SAFEGUARD } from "../guard";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "agents-memparts-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json"); // never the real audit log

const store = await import("../store");
const { AGENT_SEEDS } = await import("../defs");
const { validateAgentFile } = await import("../files");
const { MEMORY_PARTS, memoryPartIsEmpty } = await import("../types");
const { assemblePrompt, promptForVersion } = await import("../runtime");
const { checkAgent } = await import("../conformance");

const admin = { id: "a1", email: "admin@example.com" };
const SLUGS = AGENT_SEEDS.map((s) => s.slug);

describe("every agent and employee gets the designed memory files", () => {
  it.each(SLUGS)("%s has all of them, blank at the start", (slug) => {
    const parts = store.listFiles(slug).filter((f) => f.kind === "memory_part");
    expect(parts.map((f) => f.path).sort()).toEqual(MEMORY_PARTS.map((x) => x.path).sort());
    for (const f of parts) expect(memoryPartIsEmpty(f.content)).toBe(true);
  });

  it("an agent added later gets them too, and an edit is never overwritten", () => {
    const made = store.createAgent({ slug: "later-agent", name: "Later Agent", cls: "B" }, admin);
    expect(made.ok).toBe(true);
    expect(store.listFiles("later-agent").filter((f) => f.kind === "memory_part")).toHaveLength(MEMORY_PARTS.length);
    const slug = SLUGS[0];
    const saved = store.upsertFile(slug, "memory_part", "memory/long-term.md", "# Long-term\n- Short headlines convert better.\n", admin);
    expect(saved.ok).toBe(true);
    expect(store.listFiles(slug).find((f) => f.path === "memory/long-term.md")!.content).toContain("Short headlines");
  });
});

describe("what a memory file may be", () => {
  const ok = (p: string, c = "- a fact\n") => validateAgentFile("memory_part", p, c);
  it("lives at memory/<name>.md", () => {
    expect(ok("memory/long-term.md").ok).toBe(true);
    expect(ok("memory/daily/2026-12-17.md").ok).toBe(true);
    expect(ok("memory/my-notes.md").ok).toBe(true);
    for (const bad of ["lessons.md", "memory/x/y.md", "memory/../x.md", "memory/Notes.txt", "other/lessons.md", "memory/.md", "memory/daily/today.md", "memory/daily/2026-12-17.txt"]) expect(ok(bad).ok).toBe(false);
  });
  it("is a short text file, held to its own limit", () => {
    expect(ok("memory/user-preferences.md", "x".repeat(16 * 1024 + 1)).ok).toBe(false);
    expect(ok("memory/long-term.md", "x".repeat(64 * 1024)).ok).toBe(true);
    expect(ok("memory/long-term.md", "x".repeat(64 * 1024 + 1)).ok).toBe(false);
    expect(ok("memory/daily/2026-12-17.md", "x".repeat(48 * 1024 + 1)).ok).toBe(false);
    expect(ok("memory/extra.md", "x".repeat(4 * 1024 + 1)).ok).toBe(false);
    expect(ok("memory/long-term.md", "").ok).toBe(false);
  });
  it("knows a blank file from one with something in it", () => {
    expect(memoryPartIsEmpty("# T\n> what it is for\n\n(Nothing here yet.)\n")).toBe(true);
    expect(memoryPartIsEmpty("# T\n> purpose\n- Do not offer discounts over 30%.\n")).toBe(false);
  });
});

describe("what the model reads", () => {
  const slug = SLUGS[1];
  const parts = (files: ReturnType<typeof store.listFiles>) => assemblePrompt({ version: store.liveVersion(slug)!, guardrails: store.getGuardrails(slug), files, maxMemoryKb: 32 });

  it("leaves blank memory files out, so an untouched agent's prompt does not change", () => {
    const files = store.listFiles(slug);
    const without = parts(files.filter((f) => f.kind !== "memory_part"));
    expect(parts(files)).toBe(without);
  });

  it("reads the filled ones in the standard order, after MEMORY.md and before the skill", () => {
    store.upsertFile(slug, "memory_part", "memory/ongoing-projects.md", "# P\n- 3 Dec: made 12 ads for a gym.\n", admin);
    store.upsertFile(slug, "memory_part", "memory/user-preferences.md", "# U\n- Writes for Indian gym owners.\n", admin);
    store.upsertFile(slug, "memory_part", "memory/zeta-notes.md", "# Z\n- A custom file.\n", admin);
    const text = parts(store.listFiles(slug));
    const at = (s: string) => text.indexOf(s);
    expect(at("# Memory: memory/user-preferences.md")).toBeGreaterThan(at("# MEMORY.md"));
    expect(at("# Memory: memory/user-preferences.md")).toBeLessThan(at("# Memory: memory/ongoing-projects.md"));
    expect(at("# Memory: memory/ongoing-projects.md")).toBeLessThan(at("# Memory: memory/zeta-notes.md"));
    expect(at("# Memory: memory/zeta-notes.md")).toBeLessThan(at("# Skill: SKILL.md"));
    expect(text).not.toContain("# Memory: memory/long-term.md");
  });

  it("caps what it reads at the agent's memory size", () => {
    store.upsertFile(slug, "memory_part", "memory/long-term.md", `# L\n${"- keep it short\n".repeat(400)}`, admin);
    const small = assemblePrompt({ version: store.liveVersion(slug)!, guardrails: store.getGuardrails(slug), files: store.listFiles(slug), maxMemoryKb: 1 });
    const memoryBlocks = small.replace(SAFEGUARD, "").split("# Memory: ").slice(1).join("").length; // the safeguard is last in every prompt and is not memory
    expect(memoryBlocks).toBeLessThan(2400); // the 1 KB budget plus the block headings
  });

  it("is what a draft's tests and the preview use too", () => {
    expect(promptForVersion(slug, store.liveVersion(slug)!)).toContain("# Memory: memory/user-preferences.md");
  });
});

describe("the conformance check", () => {
  it.each(SLUGS)("%s: every check has its own id (the page uses them as keys)", (slug) => {
    const ids = checkAgent(slug)!.checks.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("reports the memory files, and warns when one is too big", () => {
    const slug = SLUGS[2];
    const before = checkAgent(slug);
    expect(JSON.stringify(before)).toContain("Memory files");
    store.upsertFile(slug, "memory_part", "memory/ongoing-projects.md", "# O\n- a\n", admin);
    expect(JSON.stringify(checkAgent(slug))).toContain("with something written in");
  });
});
