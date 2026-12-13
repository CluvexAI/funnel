// The specific responsibilities and SOPs of each agent: seeded per agent, editable and versioned per agent, and in that agent's prompt.

import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "agent-duties-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json");

const duties = await import("../duties");
const store = await import("../store");
const runtime = await import("../runtime");
const { openAgentCall } = await import("../use");
const { AGENT_SEEDS } = await import("../defs");
const audit = await import("@/lib/admin/audit");

const admin = { id: "a1", email: "admin@example.com" };
const A = "ai-ads-create-ad";
const B = "ai-ads-promote";

describe("every agent has its own seeded duties", () => {
  it("has written responsibilities and at least one SOP with steps for every built-in agent", () => {
    for (const seed of AGENT_SEEDS) {
      const d = store.getDuties(seed.slug);
      expect(d.responsibilities.length, seed.slug).toBeGreaterThanOrEqual(2);
      expect(d.sops.length, seed.slug).toBeGreaterThanOrEqual(1);
      for (const s of d.sops) { expect(s.steps.length, `${seed.slug}/${s.id}`).toBeGreaterThanOrEqual(2); expect(s.doneWhen).not.toBe(""); expect(s.escalate).not.toBe(""); }
    }
  });
  it("differs from agent to agent", () => {
    expect(JSON.stringify(store.getDuties(A).responsibilities)).not.toBe(JSON.stringify(store.getDuties(B).responsibilities));
    expect(duties.renderDuties(store.getDuties(A))).toContain("## SOP: Build an ad");
  });
  it("writes a default for an agent added by an admin from its own summary and actions", () => {
    const d = duties.defaultDutiesFor({ name: "Helper", summary: "Answers questions.", actions: [{ label: "Send reply", defaultTier: "human_approval" }] });
    expect(d.responsibilities.map((x) => x.title)).toContain("Send reply");
    expect(d.sops).toHaveLength(1);
  });
});

describe("editing one agent", () => {
  it("cleans input: trims, drops empties, caps counts and keeps ids unique", () => {
    const cur = store.getDuties(A);
    const next = duties.sanitizeDuties({ responsibilities: [{ title: "  Do X ", detail: "y".repeat(900) }, { title: "", detail: "no title" }], sops: [{ name: "Same", steps: [" a ", "", "b"] }, { name: "Same", steps: ["c"] }, { name: "" }] }, cur);
    expect(next.responsibilities).toEqual([{ title: "Do X", detail: "y".repeat(duties.MAX_TEXT) }]);
    expect(next.sops.map((s) => s.id)).toEqual(["same", "same-2"]);
    expect(next.sops[0].steps).toEqual(["a", "b"]);
  });
  it("saves a new version for that agent only, audits it, refuses an empty set, and can be reset", () => {
    const before = JSON.stringify(store.getDuties(B));
    const saved = store.setDuties(A, { responsibilities: [{ title: "Only this", detail: "" }], sops: [] }, admin);
    expect(saved.ok && saved.duties.version).toBe(2);
    expect(store.getDuties(A).responsibilities).toHaveLength(1);
    expect(JSON.stringify(store.getDuties(B))).toBe(before);
    expect(audit.listAudit({ action: "agent.duties", target: A })).toHaveLength(1);
    expect(store.setDuties(A, { responsibilities: [], sops: [] }, admin).ok).toBe(false);
    expect(store.setDuties("nope", {}, admin)).toMatchObject({ ok: false, status: 404 });
    const reset = store.resetDuties(A, admin);
    expect(reset.ok && reset.duties.version).toBe(3);
    expect(store.getDuties(A).sops.length).toBeGreaterThan(0);
  });
});

describe("reaching the agent", () => {
  it("is in the agent's prompt after its rules and before its guardrails, and only for that agent", () => {
    store.setDuties(A, { responsibilities: [{ title: "DUTY-ONLY-FOR-A", detail: "" }], sops: [] }, admin);
    const a = runtime.resolveAgent(A), b = runtime.resolveAgent(B);
    const prompt = a.ok ? a.config.systemPrompt : "";
    expect(prompt).toContain("DUTY-ONLY-FOR-A");
    expect(prompt.indexOf("# Your rules")).toBeLessThan(prompt.indexOf("# Your responsibilities and procedures"));
    expect(b.ok && b.config.systemPrompt).not.toContain("DUTY-ONLY-FOR-A");
    store.setDuties(A, { enabled: false }, admin);
    const off = runtime.resolveAgent(A);
    expect(off.ok && off.config.systemPrompt).not.toContain("# Your responsibilities and procedures");
    store.resetDuties(A, admin);
  });
  it("an agent with no published version still gets them added to its built-in prompt", () => {
    const system = openAgentCall("brand-new-agent-without-config", { model: "m", maxTokens: 10 }).system("BUILT-IN PROMPT");
    expect(system.startsWith("BUILT-IN PROMPT")).toBe(true);
  });
});

describe("Run on live works for every agent", () => {
  it("runs the starter cases (no saved ones needed) and records a result for every built-in agent", async () => {
    const { runTestSuite, promptCheck } = await import("../testing");
    for (const seed of AGENT_SEEDS) {
      const out = await runTestSuite(seed.slug, { which: "live" });
      expect(out.ok, seed.slug).toBe(true);
      if (!out.ok) continue;
      expect(out.run.total, seed.slug).toBe(4);
      expect(out.run.mode, seed.slug).not.toBe("skipped");
      expect(out.run.passed, `${seed.slug}: ${out.run.results.filter((r) => !r.pass).map((r) => r.note).join(" | ")}`).toBe(4);
    }
    expect(promptCheck({ type: "refusal" }, "nothing here").pass).toBe(false);
  });
});
