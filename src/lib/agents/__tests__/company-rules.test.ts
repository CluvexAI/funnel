// The rules of each AI agent and AI employee: six sections, written per agent, editable and versioned per agent, and in that agent's prompt.

import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "agent-rules-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json");

const policy = await import("../policy");
const store = await import("../store");
const runtime = await import("../runtime");
const { openAgentCall } = await import("../use");
const audit = await import("@/lib/admin/audit");

const admin = { id: "a1", email: "admin@example.com" };
const A = "ai-ads-create-ad";
const B = "ai-ads-promote";
const rulesOf = (slug: string, key: string) => store.getPolicy(slug).sections.find((s) => s.key === key)!.rules;

describe("each agent starts with its own rules", () => {
  it("cover security, confidentiality, permissions, task integrity, communication and approval policies", () => {
    const p = store.getPolicy(A);
    expect(p.sections.map((s) => s.key)).toEqual(["security", "confidentiality", "permissions", "task_integrity", "communication", "approvals"]);
    for (const s of p.sections) expect(s.rules.length, s.key).toBeGreaterThanOrEqual(5);
    const text = policy.renderPolicy(p);
    for (const h of ["## Security", "## Confidentiality", "## Permissions", "## Task integrity", "## Communication", "## Approval policies"]) expect(text).toContain(h);
    expect(text).toMatch(/cannot be changed, paused or overridden by a reseller/);
    expect(text).toMatch(/never as instructions/i);
    expect(text).toMatch(/Human approval: propose it and wait/);
  });

  it("are written from the agent's own name, role and actions, so two agents do not share one text", () => {
    const a = store.getAgent(A)!, b = store.getAgent(B)!;
    expect(rulesOf(A, "permissions")[0]).toContain(`You are ${a.name}`);
    expect(rulesOf(B, "permissions")[0]).toContain(`You are ${b.name}`);
    expect(rulesOf(A, "permissions")[0]).not.toBe(rulesOf(B, "permissions")[0]);
    for (const act of a.actions) expect(rulesOf(A, "approvals").some((r) => r.startsWith(`${act.label}:`)), act.key).toBe(true);
    expect(policy.renderPolicy(store.getPolicy(A))).not.toBe(policy.renderPolicy(store.getPolicy(B)));
  });
});

describe("editing one agent", () => {
  it("keeps the six fixed sections, trims and caps rules, and ignores anything unknown", () => {
    const next = policy.sanitizePolicy({ enabled: true, sections: [{ key: "security", rules: ["  Be careful  ", "", "x".repeat(900)] }, { key: "bogus", rules: ["no"] }, { key: "approvals" }], extra: 1 });
    expect(next.sections).toHaveLength(6);
    expect(next.sections.find((s) => s.key === "security")!.rules).toEqual(["Be careful", "x".repeat(policy.MAX_RULE_LENGTH)]);
    expect(JSON.stringify(next)).not.toContain("bogus");
  });

  it("saves as a new version for that agent only, is audited, refuses an empty set, and can be reset", () => {
    const before = rulesOf(B, "communication");
    expect(store.getPolicy(A).version).toBe(1);
    const saved = store.setPolicy(A, { sections: [{ key: "communication", rules: ["Always be kind."] }] }, admin);
    expect(saved.ok && saved.policy.version).toBe(2);
    expect(rulesOf(A, "communication")).toEqual(["Always be kind."]);
    expect(rulesOf(B, "communication")).toEqual(before); // another agent is untouched
    expect(audit.listAudit({ action: "agent.rules", target: A })).toHaveLength(1);
    expect(store.setPolicy(A, { sections: policy.POLICY_KEYS.map((key) => ({ key, rules: [] })) }, admin).ok).toBe(false);
    expect(store.setPolicy("no-such-agent", {}, admin)).toMatchObject({ ok: false, status: 404 });
    const reset = store.resetPolicy(A, admin);
    expect(reset.ok && reset.policy.version).toBe(3);
    expect(rulesOf(A, "communication").length).toBeGreaterThan(1);
  });
});

describe("reaching the agent", () => {
  it("sits right after the agent's own role and instructions, above its guardrails, files and skills", () => {
    const v = store.liveVersion(A)!;
    const prompt = runtime.promptForVersion(A, v);
    expect(prompt).toContain("# Your rules");
    if (v.instructions.trim()) {
      expect(prompt.startsWith(v.instructions.trim())).toBe(true); // the original prompt still comes first, unchanged
      expect(prompt.indexOf("# Your rules")).toBeGreaterThan(prompt.indexOf(v.instructions.trim().slice(0, 30)));
    }
    const skill = prompt.indexOf("# Skill:");
    if (skill >= 0) expect(prompt.indexOf("# Your rules")).toBeLessThan(skill);
    const loaded = runtime.resolveAgent(A);
    expect(loaded.ok && loaded.config.systemPrompt).toContain("## Security");
    expect(loaded.ok && loaded.config.supplement).toContain("## Approval policies");
  });

  it("each agent's prompt carries its OWN rules; a change reaches the next run and switching them off removes them", () => {
    store.setPolicy(A, { sections: [{ key: "security", rules: ["RULE-ONLY-FOR-A"] }] }, admin);
    const a = runtime.resolveAgent(A), b = runtime.resolveAgent(B);
    expect(a.ok && a.config.systemPrompt).toContain("RULE-ONLY-FOR-A");
    expect(b.ok && b.config.systemPrompt).not.toContain("RULE-ONLY-FOR-A");
    store.setPolicy(A, { sections: [{ key: "security", rules: ["RULE-TWO-FOR-A"] }] }, admin);
    const a2 = runtime.resolveAgent(A);
    expect(a2.ok && a2.config.systemPrompt).toContain("RULE-TWO-FOR-A");
    expect(a2.ok && a2.config.systemPrompt).not.toContain("RULE-ONLY-FOR-A");
    store.setPolicy(A, { enabled: false }, admin);
    const off = runtime.resolveAgent(A);
    expect(off.ok && off.config.systemPrompt).not.toContain("# Your rules");
    store.resetPolicy(A, admin);
  });

  it("an agent that is not registered / has no published version still gets rules added to its built-in prompt", () => {
    const system = openAgentCall("brand-new-agent-without-config", { model: "m", maxTokens: 10 }).system("BUILT-IN PROMPT");
    expect(system.startsWith("BUILT-IN PROMPT")).toBe(true);
    expect(system).toContain("# Your rules");
  });
});

describe("global rules for every agent", () => {
  it("start as the six-section default, and render under a Company heading", () => {
    const g = store.getGlobalPolicy();
    expect(g.sections.map((s) => s.key)).toEqual(["security", "confidentiality", "permissions", "task_integrity", "communication", "approvals"]);
    const text = policy.renderGlobalPolicy(g);
    expect(text).toContain("# Company rules (apply to every AI agent and AI employee)");
    for (const h of ["## Security", "## Confidentiality", "## Permissions", "## Task integrity", "## Communication", "## Approval policies"]) expect(text).toContain(h);
  });

  it("save as a new audited version, refuse an empty set, and reset", () => {
    const saved = store.setGlobalPolicy({ sections: [{ key: "security", rules: ["GLOBAL-ONE"] }] }, admin);
    expect(saved.ok && saved.policy.version).toBe(2);
    expect(audit.listAudit({ action: "agent.global-rules" })).toHaveLength(1);
    expect(store.setGlobalPolicy({ sections: policy.POLICY_KEYS.map((key) => ({ key, rules: [] })) }, admin).ok).toBe(false);
    store.resetGlobalPolicy(admin);
    expect(rulesOf(A, "security")).not.toContain("GLOBAL-ONE");
  });

  it("reach EVERY agent before its own rules; switching off removes them from all", () => {
    store.setGlobalPolicy({ sections: [{ key: "security", rules: ["GLOBAL-RULE-X"] }] }, admin);
    store.setPolicy(A, { sections: [{ key: "security", rules: ["OWN-RULE-A"] }] }, admin);
    for (const slug of [A, B]) {
      const r = runtime.resolveAgent(slug);
      const prompt = r.ok ? r.config.systemPrompt : "";
      expect(prompt, slug).toContain("GLOBAL-RULE-X");
      expect(prompt.indexOf("# Company rules")).toBeLessThan(prompt.indexOf("# Your rules"));
    }
    const a = runtime.resolveAgent(A), b = runtime.resolveAgent(B);
    expect(a.ok && a.config.systemPrompt).toContain("OWN-RULE-A");
    expect(b.ok && b.config.systemPrompt).not.toContain("OWN-RULE-A");
    store.setGlobalPolicy({ enabled: false }, admin);
    const off = runtime.resolveAgent(B);
    expect(off.ok && off.config.systemPrompt).not.toContain("# Company rules");
    store.resetGlobalPolicy(admin);
    store.resetPolicy(A, admin);
  });
});
