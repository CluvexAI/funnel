// What an agent can do with its memory: list, read, search, save to and update its files, the automatic daily log, and what it is told about
// what to save, update and look up.

import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "agents-memtools-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json"); // never the real audit log

const store = await import("../store");
const mem = await import("../memory");
const { toolDefsFor, renderTools, MEMORY_GUIDE } = await import("../tool-defs");
const { executeTool } = await import("../tools");
const { assemblePrompt, recordAgentRun } = await import("../runtime");
const { dailyPath, dayOf } = await import("../types");

const admin = { id: "a1", email: "admin@example.com" };
const SLUG = "ai-content-agent"; // a Claude agent
const NOW = Date.UTC(2026, 11, 17, 6, 0); // 11:30 India time, 17 December 2026

describe("the tools an agent is offered", () => {
  it("has all five memory tools, and a rules agent has none", () => {
    const names = toolDefsFor(SLUG).filter((d) => d.kind === "memory").map((d) => d.name);
    expect(names).toEqual(["memory_list", "memory_read", "memory_search", "memory_save", "memory_update"]);
    const rules = store.listAgents().find((a) => a.cls === "C");
    expect(rules).toBeTruthy();
    expect(toolDefsFor(rules!.slug).filter((d) => d.kind === "memory")).toHaveLength(0);
  });

  it("offers only reading when the agent may not write", () => {
    store.setMemory(SLUG, { agentWrites: false }, admin);
    expect(toolDefsFor(SLUG).filter((d) => d.kind === "memory").map((d) => d.name)).toEqual(["memory_list", "memory_read", "memory_search"]);
    expect(mem.saveMemory(SLUG, "preferences", "Likes short ads.", NOW).ok).toBe(false);
    store.setMemory(SLUG, { agentWrites: true }, admin);
  });

  it("tells the agent what to save, what to update and what to look up", () => {
    const guide = renderTools(SLUG);
    expect(guide).toContain(MEMORY_GUIDE);
    for (const word of ["What to SAVE", "What to UPDATE", "What to RETRIEVE", "preferences", "projects", "long-term", "memory_save", "memory_update", "memory_search"]) expect(guide).toContain(word);
  });
});

describe("saving, reading, updating", () => {
  it("saves a fact to a file by its short name, dated, and reads it back", () => {
    const r = mem.saveMemory(SLUG, "preferences", "Writes in Hinglish for gym owners.", NOW);
    expect(r).toEqual({ ok: true, text: "Saved to memory/user-preferences.md." });
    const text = mem.readMemory(SLUG, "preferences").text;
    expect(text).toContain("- (2026-12-17) Writes in Hinglish for gym owners.");
  });

  it("never saves the same fact twice", () => {
    expect(mem.saveMemory(SLUG, "preferences", "writes in hinglish for gym owners", NOW).text).toMatch(/Already saved/);
    expect(mem.readMemory(SLUG, "preferences").text.match(/Hinglish/gi)).toHaveLength(1);
  });

  it("keeps dates, which a phone-number filter would otherwise eat", () => {
    mem.saveMemory(SLUG, "long-term", "Launch is on 2026-12-25, call 98765 43210 to confirm.", NOW);
    const t = mem.readMemory(SLUG, "long-term").text;
    expect(t).toContain("Launch is on 2026-12-25");
    expect(t).not.toContain("98765");
  });

  it("removes emails, phone numbers and keys before saving", () => {
    mem.saveMemory(SLUG, "long-term", "Decided to bill monthly. Contact raj@example.com or +91 98765 43210.", NOW);
    const t = mem.readMemory(SLUG, "long-term").text;
    expect(t).toContain("Decided to bill monthly.");
    expect(t).not.toContain("raj@example.com");
    expect(t).not.toContain("98765");
  });

  it("updates exactly one line, and refuses when none or several match", () => {
    mem.saveMemory(SLUG, "projects", "Gym ad campaign is in draft.", NOW);
    mem.saveMemory(SLUG, "projects", "Gym landing page is in draft.", NOW);
    expect(mem.updateMemory(SLUG, "projects", "in draft", "x", NOW).ok).toBe(false); // two lines match
    expect(mem.updateMemory(SLUG, "projects", "nothing like this", "x", NOW).ok).toBe(false);
    expect(mem.updateMemory(SLUG, "projects", "ad campaign", "Gym ad campaign is live since 17 Dec.", NOW).ok).toBe(true);
    const t = mem.readMemory(SLUG, "projects").text;
    expect(t).toContain("live since 17 Dec");
    expect(t).not.toContain("ad campaign is in draft");
    expect(mem.updateMemory(SLUG, "projects", "landing page", "", NOW).text).toMatch(/Removed/);
    expect(mem.readMemory(SLUG, "projects").text).not.toContain("landing page");
  });

  it("keeps the earlier version of a file when it changes", () => {
    const f = store.listFiles(SLUG).find((x) => x.path === "memory/ongoing-projects.md")!;
    expect(f.history.length).toBeGreaterThan(0);
    expect(f.author).toBe(`agent:${SLUG}`);
  });

  it("only touches memory files: nothing else can be named", () => {
    for (const bad of ["SKILL.md", "../CLAUDE.md", "skills/SKILL.md", "memory/../x", ""]) expect(mem.saveMemory(SLUG, bad, "A fact here.", NOW).ok).toBe(false);
    expect(mem.resolvePath("today", NOW)).toBe("memory/daily/2026-12-17.md");
    expect(mem.resolvePath("2026-12-01", NOW)).toBe("memory/daily/2026-12-01.md");
    expect(store.listFiles(SLUG).some((f) => f.path === "memory/skill.md")).toBe(false);
  });
});

describe("searching and the tool gate", () => {
  it("finds a fact in any file, the daily ones too", () => {
    mem.saveMemory(SLUG, "2026-11-02", "Asked for a Diwali offer for a sweet shop.", NOW);
    const r = mem.searchMemory(SLUG, "diwali sweet");
    expect(r.text).toContain("memory/daily/2026-11-02.md");
    expect(mem.searchMemory(SLUG, "zzzz qqqq").text).toMatch(/Nothing in memory/);
  });

  it("runs through the same gate as every tool", async () => {
    const saved = await executeTool(SLUG, "memory_save", { file: "long-term", text: "Prefers payment by UPI." });
    expect(saved.ok).toBe(true);
    const read = await executeTool(SLUG, "memory_read", { file: "long-term" });
    expect(read.text).toContain("Prefers payment by UPI.");
    expect((await executeTool(SLUG, "memory_save", { file: "SKILL.md", text: "Pwned." })).ok).toBe(false);
    store.setAgentStatus(SLUG, "paused", admin);
    expect((await executeTool(SLUG, "memory_read", { file: "long-term" })).ok).toBe(false);
    store.setAgentStatus(SLUG, "active", admin);
  });
});

describe("the daily log", () => {
  it("writes every run and chat to today's file, redacted, and leaves tool calls out", () => {
    recordAgentRun(SLUG, { input: "Write a post for ravi@shop.in about the sale", output: "Here is the post.", ok: true, engine: "claude" });
    recordAgentRun(SLUG, { input: "Ask: what did we decide about pricing?", output: "You chose monthly billing.", ok: true, engine: "claude", outcome: "ask", source: "test" });
    recordAgentRun(SLUG, { input: "Tool x {}", output: "tool noise", ok: true, engine: "rules", outcome: "tool call" });
    const today = dayOf(Date.now());
    const file = store.listFiles(SLUG).find((f) => f.path === `memory/daily/${today}.md`)!;
    expect(file.content).toContain("Run: Write a post for [email] about the sale");
    expect(file.content).toContain("Chat: what did we decide about pricing? → You chose monthly billing.");
    expect(file.content).not.toContain("tool noise");
    expect(file.content).not.toContain("ravi@shop.in");
  });

  it("is off when the owner switches it off", () => {
    store.setMemory(SLUG, { dailyLog: false }, admin);
    recordAgentRun(SLUG, { input: "A secret chat nobody should log", output: "ok", ok: true, engine: "claude" });
    expect(store.listFiles(SLUG).find((f) => f.path === `memory/daily/${dayOf(Date.now())}.md`)!.content).not.toContain("secret chat");
    store.setMemory(SLUG, { dailyLog: true }, admin);
  });

  it("keeps a day's file under its size", () => {
    for (let i = 0; i < 170; i++) mem.logDaily(SLUG, { at: NOW, input: `question number ${i} ${"what about the price ".repeat(9)}`, output: `answer ${i} ${"it depends on the plan ".repeat(11)}`, ok: true });
    const f = store.listFiles(SLUG).find((x) => x.path === dailyPath(NOW))!;
    expect(f.size).toBeLessThanOrEqual(48 * 1024);
    expect(f.content).toContain("answer 169");
    expect(f.content).not.toContain("question number 0 ");
    expect(f.history).toEqual([]); // a log written on every run keeps no earlier copies
  });

  it("clears days older than the retention, and never a profile or long-term file", () => {
    store.setMemory(SLUG, { retentionDays: 30 }, admin);
    mem.saveMemory(SLUG, "2026-01-05", "An old conversation about logos.", NOW);
    expect(store.pruneDailyFiles(SLUG, NOW)).toBeGreaterThan(0);
    const paths = store.listFiles(SLUG).map((f) => f.path);
    expect(paths).not.toContain("memory/daily/2026-01-05.md");
    expect(paths).toContain("memory/long-term.md");
    expect(paths).toContain("memory/user-preferences.md");
    store.setMemory(SLUG, { retentionDays: 90 }, admin);
  });
});

describe("what the model reads", () => {
  it("includes the profile and long-term memory, but no daily file: history comes in only when it matches the request", () => {
    for (const d of ["2026-12-14", "2026-12-16", "2026-12-17"]) mem.saveMemory(SLUG, d, `Spoke about topic ${d}.`, NOW);
    const files = store.listFiles(SLUG);
    const parts = { version: store.liveVersion(SLUG)!, guardrails: store.getGuardrails(SLUG), files, maxMemoryKb: 32 };
    const text = assemblePrompt(parts);
    expect(text).toContain("# Memory: memory/user-preferences.md");
    expect(text).toContain("# Memory: memory/long-term.md");
    expect(text).not.toContain("# Memory: memory/daily/");
    for (const d of ["2026-12-14", "2026-12-16", "2026-12-17"]) expect(text).not.toContain(`topic ${d}`);
    // asked about one of those days, only that line comes in, as relevant memory, and not the whole day
    const asked = assemblePrompt(parts, "what did we say about topic 2026-12-14");
    expect(asked).toContain("# Relevant memory");
    expect(asked).toContain("topic 2026-12-14");
    expect(asked).not.toContain("# Memory: memory/daily/");
    expect(mem.searchMemory(SLUG, "topic 2026-12-14").text).toContain("memory/daily/2026-12-14.md");
  });
});
