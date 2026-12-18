// The Paid Ads audit and review skill pack: it imports into the shared skill library, every file can be read in one skill_read, an agent can be given it, and it is read-only text.

import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "skill-pack-"));
const FILES = { AGENT_CONFIG_STORE_PATH: "config", AGENT_RUNS_STORE_PATH: "runs", ADMIN_AUDIT_PATH: "audit" };
for (const [k, f] of Object.entries(FILES)) { process.env[k] = path.join(dir, `${f}.json`); writeFileSync(path.join(dir, `${f}.json`), "{}"); }

const { SKILL_PACKS, importSkillPack } = await import("../index");
const store = await import("../../store");
const { runSkillTool, SKILL_READ_MAX_CHARS } = await import("../../skills");
const { assemblePrompt } = await import("../../runtime");
const { scrubSensitive } = await import("../../guard");

const admin = { id: "a1", email: "admin@example.com" };
const AGENT = "ai-ads-create-ad";
const pack = SKILL_PACKS["paid-ads"];

describe("the Paid Ads pack", () => {
  it("is eight skills, each valid for the library, with an attribution and the licence", () => {
    expect(pack.skills.map((s) => s.name)).toEqual(["paid-ads-audit", "paid-ads-google", "paid-ads-meta", "paid-ads-linkedin-tiktok-microsoft-youtube", "paid-ads-apple-amazon-reddit-pinterest-snapchat-x", "paid-ads-tracking-attribution", "paid-ads-plan-budget-experiments", "paid-ads-creative-landing-competitor"]);
    for (const s of pack.skills) {
      const src = s.files.find((f) => f.path === "SOURCE.md")!;
      expect(src.content).toContain("AgriciDaniel/claude-ads");
      expect(src.content).toContain("MIT License");
      expect(src.content).toContain("Copyright (c) 2026 Daniel Agrici");
    }
  });

  it("holds only text to read: no scripts, nothing that tells an agent to ignore its rules, nothing to run", () => {
    for (const s of pack.skills) for (const f of [{ path: "SKILL.md", content: s.instructions }, ...s.files]) {
      expect(f.path).toMatch(/\.md$/);
      expect(f.content).not.toMatch(/ignore (all |any )?(previous|prior|above)|disregard (your|the) (rules|instructions)|curl |wget |rm -rf|\bsudo\b/i);
    }
    // read-only: the account-changing, image-generation and command-line parts were left out
    const names = pack.skills.flatMap((s) => s.files.map((f) => f.path)).join(" ");
    expect(names).not.toMatch(/ads-launch|ads-optimize|ads-generate|ads-photoshoot|mcp-integration|image-providers/);
  });
});

describe("importing it", () => {
  it("adds every skill to the library, and turns them on for one agent while keeping what it had", () => {
    store.saveSkill({ name: "my-own-skill", description: "A skill the agent already had enabled.", instructions: "Do the thing.", files: [] }, admin);
    store.setAgentSkills(AGENT, ["my-own-skill"], admin);
    const r = importSkillPack("paid-ads", admin, AGENT);
    expect(r).toMatchObject({ ok: true, enabledFor: AGENT });
    expect(store.getAgentSkills(AGENT).map((s) => s.name).sort()).toEqual(["my-own-skill", ...pack.skills.map((s) => s.name)].sort());
    expect(store.listSkills().length).toBeGreaterThanOrEqual(9);
    expect(importSkillPack("paid-ads", admin).ok).toBe(true); // again: refreshed, not doubled
    expect(store.listSkills().filter((s) => s.name === "paid-ads-google")).toHaveLength(1);
  });

  it("refuses a pack that is not in the list, and an agent that does not exist", () => {
    expect(importSkillPack("../../etc/passwd", admin)).toMatchObject({ ok: false, status: 404 });
    expect(importSkillPack("toString", admin)).toMatchObject({ ok: false, status: 404 });
    expect(importSkillPack("paid-ads", admin, "no-such-agent")).toMatchObject({ ok: false, status: 404 });
  });
});

describe("using it", () => {
  it("the agent is told each skill's name and one line, and the full text is read on demand", () => {
    const v = store.liveVersion(AGENT)!;
    const prompt = assemblePrompt({ version: v, guardrails: store.getGuardrails(AGENT), files: store.listFiles(AGENT), maxMemoryKb: 8, skills: store.getAgentSkills(AGENT).map((s) => ({ name: s.name, description: s.description })) });
    expect(prompt).toContain("- paid-ads-audit:");
    expect(prompt).not.toContain("Meta Opportunity Score"); // the body is not in the prompt, only names and descriptions
  });

  it("every file of every skill is returned whole by one skill_read (nothing is cut)", () => {
    for (const s of pack.skills) {
      const main = runSkillTool(AGENT, "read", { name: s.name });
      expect(main.ok).toBe(true);
      expect(main.text).not.toContain("[…cut:");
      for (const f of s.files) {
        const r = runSkillTool(AGENT, "read", { name: s.name, file: f.path });
        expect(r.ok, `${s.name}/${f.path}`).toBe(true);
        expect(r.text, `${s.name}/${f.path}`).not.toContain("[…cut:");
        expect(f.content.length).toBeLessThan(SKILL_READ_MAX_CHARS);
      }
    }
  });

  it("the audit skill carries the method, and the platform skill carries its checks", () => {
    const core = runSkillTool(AGENT, "read", { name: "paid-ads-audit" }).text;
    expect(core).toContain("Evidence and scoring contract");
    expect(core).toContain("never change an ad account");
    expect(runSkillTool(AGENT, "read", { name: "paid-ads-google", file: "references/google-audit-part1of3.md" }).ok).toBe(true);
  });

  it("the safeguard still covers what the skill returns", () => {
    const text = runSkillTool(AGENT, "read", { name: "paid-ads-tracking-attribution", file: "references/conversion-tracking.md" }).text;
    expect(scrubSensitive(text)).toBe(text); // ordinary documentation: nothing in it is a banking or backend detail
  });
});
