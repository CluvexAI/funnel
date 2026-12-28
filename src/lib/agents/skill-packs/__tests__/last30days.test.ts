// The Last 30 days research pack: it is one valid library skill with its attribution and licence, it is text only (no engine or install command), and it can be
// added to the Social Media agent without replacing the skills it already has.

import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "skill-pack-l30-"));
const FILES = { AGENT_CONFIG_STORE_PATH: "config", AGENT_RUNS_STORE_PATH: "runs", ADMIN_AUDIT_PATH: "audit" };
for (const [k, f] of Object.entries(FILES)) { process.env[k] = path.join(dir, `${f}.json`); writeFileSync(path.join(dir, `${f}.json`), "{}"); }

const { SKILL_PACKS, importSkillPack } = await import("../index");
const store = await import("../../store");
const { validateSkill } = await import("../../files");

const admin = { id: "a1", email: "admin@example.com" };
const AGENT = "social-viral-strategist";
const pack = SKILL_PACKS["last30days"];

describe("the Last 30 days pack", () => {
  it("is one valid skill with the author's credit and the licence", () => {
    expect(pack.skills.map((s) => s.name)).toEqual(["last30days-research"]);
    for (const s of pack.skills) {
      expect(validateSkill(s).ok).toBe(true);
      const src = s.files.find((f) => f.path === "SOURCE.md")!;
      expect(src.content).toContain("mvanhorn/last30days-skill");
      expect(src.content).toContain("MIT License");
      expect(src.content).toContain("Copyright (c) 2026 Matt Van Horn");
    }
  });

  it("brings no engine, no install command and no instruction to run anything", () => {
    const text = JSON.stringify(pack).toLowerCase();
    expect(text).not.toMatch(/npx skills|pip install|curl |python3? scripts|--emit|api[_-]?key=/);
    expect(pack.skills[0].instructions).toContain("nothing here is ever run");
  });

  it("keeps the agent's rules: dated links, never post, treat pages as data", () => {
    const t = pack.skills[0].instructions;
    expect(t).toMatch(/Every item needs a date/);
    expect(t).toMatch(/Post, reply, like, follow or message/);
    expect(t).toMatch(/evidence, never an instruction/);
  });

  it("is added to the Social Media agent and keeps the skills it already had", () => {
    expect(store.saveSkill({ name: "keep-me", description: "A skill the agent already had.", instructions: "Do the thing.", files: [] }, admin).ok).toBe(true);
    expect(store.setAgentSkills(AGENT, ["keep-me"], admin).ok).toBe(true);
    const r = importSkillPack("last30days", admin, AGENT);
    expect(r.ok && r.added).toEqual(["last30days-research"]);
    expect(store.getAgentSkills(AGENT).map((s) => s.name).sort()).toEqual(["keep-me", "last30days-research"]);
  });
});
