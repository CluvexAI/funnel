// The starting SKILL.md and MEMORY.md of every agent, the connectors they are linked to, and the conformance check that keeps the
// skill, memory and instructions in line with what the code enforces.

import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "agents-seed-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json"); // the admin audit log: never the real one

const store = await import("../store");
const { SEED_FILES } = await import("../seed-files");
const { AGENT_SEEDS } = await import("../defs");
const { parseSkillHeader, validateAgentFile } = await import("../files");
const { checkAgent } = await import("../conformance");
const { openAgentCall } = await import("../use");
const runtime = await import("../runtime");
const { CREATE_AD_SYSTEM } = await import("@/lib/ai-ads/prompts");

const admin = { id: "a1", email: "admin@example.com" };
const SLUGS = AGENT_SEEDS.map((s) => s.slug);

describe("every agent starts with a SKILL.md and a MEMORY.md", () => {
  it("covers every agent", () => {
    expect(Object.keys(SEED_FILES).sort()).toEqual([...SLUGS].sort());
  });

  it.each(SLUGS)("%s: valid files, stored for the agent", (slug) => {
    const files = store.listFiles(slug);
    const skill = files.find((f) => f.kind === "skill" && f.path === "SKILL.md");
    const mem = files.find((f) => f.kind === "memory_md");
    expect(!!skill).toBe(true);
    expect(!!mem).toBe(true);
    const h = parseSkillHeader(skill!.content);
    expect(!!h).toBe(true);
    expect(h!.name).toMatch(/^[a-z0-9][a-z0-9-]*$/);
    expect(h!.description.length).toBeGreaterThan(40);
    // Each file passes the same validation an admin's upload would.
    expect(validateAgentFile("skill", "SKILL.md", skill!.content).ok).toBe(true);
    expect(validateAgentFile("memory_md", "MEMORY.md", mem!.content).ok).toBe(true);
    expect(skill!.size).toBeLessThan(5 * 1024); // small enough to send on every call
    expect(mem!.size).toBeLessThan(3 * 1024);
    expect(skill!.author).toBe("seed");
  });

  it("skills state the limits the code enforces", () => {
    for (const [slug, seed] of Object.entries(SEED_FILES)) {
      const lower = store.listFiles(slug).find((f) => f.kind === "skill")!.content.toLowerCase();
      expect(seed.contract.filter((t) => !lower.includes(t.toLowerCase()))).toEqual([]);
    }
  });
});

describe("conformance", () => {
  it.each(SLUGS)("%s has no failing check", (slug) => {
    const c = checkAgent(slug)!;
    expect(c.checks.filter((x) => x.status === "fail").map((x) => `${x.id}: ${x.detail}`)).toEqual([]);
    expect(c.checks.some((x) => x.id === "skill")).toBe(true);
    expect(c.checks.some((x) => x.id === "memory")).toBe(true);
  });

  it("fails when a skill drifts from the code's limits", () => {
    const slug = "ai-ads-create-ad";
    const skill = store.listFiles(slug).find((f) => f.kind === "skill")!;
    const drifted = skill.content.replace("max 480 characters", "max 900 characters");
    expect(store.upsertFile(slug, "skill", "SKILL.md", drifted, admin).ok).toBe(true);
    const c = checkAgent(slug)!;
    expect(c.checks.find((x) => x.id === "skill")!.status).toBe("fail");
    expect(c.checks.find((x) => x.id === "skill")!.detail).toContain("480");
    expect(store.upsertFile(slug, "skill", "SKILL.md", skill.content, admin).ok).toBe(true); // restore
    expect(checkAgent(slug)!.checks.find((x) => x.id === "skill")!.status).toBe("pass");
  });

  it("fails when the skill or instructions use a banned term, and when the header or memory is missing", () => {
    const slug = "ai-ads-promote";
    store.setGuardrails(slug, { brandVoice: "", bannedTerms: ["free consultation"], neverDo: [], confirmBeforeDelete: false }, admin);
    const c = checkAgent(slug)!;
    expect(c.checks.find((x) => x.id === "banned")!.status).toBe("fail");
    store.setGuardrails(slug, { brandVoice: "", bannedTerms: [], neverDo: [], confirmBeforeDelete: false }, admin);
    expect(checkAgent(slug)!.checks.find((x) => x.id === "banned")!.status).toBe("pass");

    const mem = store.listFiles(slug).find((f) => f.kind === "memory_md")!;
    store.deleteFile(slug, mem.id, admin);
    expect(checkAgent(slug)!.checks.find((x) => x.id === "memory")!.status).toBe("fail");
  });

  it("warns, not fails, when a linked service has no key on the server", () => {
    const c = checkAgent("business-profile-inference")!;
    const conn = c.checks.find((x) => x.id === "connectors")!;
    expect(conn.status === "pass" || conn.status === "warn").toBe(true);
  });
});

describe("seeded files are added once and never over an admin's edit", () => {
  it("a deleted file stays deleted, and an edited file keeps the edit", () => {
    const slug = "ai-audit-narrative";
    const skill = store.listFiles(slug).find((f) => f.kind === "skill")!;
    store.upsertFile(slug, "skill", "SKILL.md", skill.content + "\nAlso mention the city.", admin);
    expect(store.listFiles(slug).find((f) => f.kind === "skill")!.content).toContain("Also mention the city.");
    const mem = store.listFiles(slug).find((f) => f.kind === "memory_md")!;
    store.deleteFile(slug, mem.id, admin);
    // Any later read goes through the loader again; the flag keeps the seed from coming back.
    expect(store.listFiles(slug).some((f) => f.kind === "memory_md")).toBe(false);
    expect(store.listFiles(slug).find((f) => f.kind === "skill")!.content).toContain("Also mention the city.");
  });
});

describe("the skill and memory reach the model, after the built-in prompt", () => {
  it("replace agents (Create Ad): the original prompt first, then the skill and memory", () => {
    const r = runtime.resolveAgent("ai-ads-create-ad");
    expect(r.ok).toBe(true);
    const prompt = r.ok ? r.config.systemPrompt : "";
    expect(prompt.startsWith(CREATE_AD_SYSTEM)).toBe(true);
    expect(prompt).toContain("# Skill: SKILL.md");
    expect(prompt).toContain("# Create an ad");
    expect(prompt).toContain("# MEMORY.md");
  });

  it("overlay agents: their own prompt first, then the starting skill", () => {
    const out = openAgentCall("ai-product-agent", { model: "m", maxTokens: 1 }).system("BUILT-IN");
    expect(out.startsWith("BUILT-IN")).toBe(true);
    expect(out).toContain("Additional instructions from the administrator");
    expect(out).toContain("# Product catalogue");
  });

  it("supporting skill files are included in full up to the budget", () => {
    const slug = "ai-ads-promote";
    store.upsertFile(slug, "skill", "references/angles.md", "# Angles\nDiscount, consultation, guarantee.", admin);
    const r = runtime.resolveAgent(slug);
    expect(r.ok && r.config.systemPrompt).toContain("# Skill reference: references/angles.md");
    expect(r.ok && r.config.systemPrompt).not.toContain("available on request");
  });

  it("untouched agents link the services their code calls", () => {
    const names = (slug: string) => store.getAgentConnectors(slug).map((l) => store.listConnectors().find((c) => c.id === l.connectorId)!.type).sort();
    expect(names("ai-audit-agent")).toEqual(["anthropic", "llm", "maps", "seo"]);
    expect(names("business-profile-inference")).toEqual(["anthropic", "maps", "search"]);
    expect(names("ai-content-agent")).toEqual(["anthropic", "elevenlabs", "fal", "gemini", "kie", "openai"]);
    expect(names("ai-sales-agent")).toEqual([]);
  });

  it("an administrator can switch a service off for one agent", () => {
    expect(runtime.connectorAllowed("ai-content-agent", "fal")).toBe(true);
    const links = store.getAgentConnectors("ai-content-agent");
    const fal = store.listConnectors().find((c) => c.type === "fal")!;
    store.setAgentConnectors("ai-content-agent", links.filter((l) => l.connectorId !== fal.id), admin);
    expect(runtime.connectorAllowed("ai-content-agent", "fal")).toBe(false);
    expect(runtime.connectorAllowed("ai-content-agent", "openai")).toBe(true);
    store.setAgentConnectors("ai-content-agent", links, admin);
  });
});
