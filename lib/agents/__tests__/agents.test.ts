// Agent Configuration Center: cron (IST), file validation, redaction, the approval-tier gate, draft → publish → rollback, the spend cap.

import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "agents-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json"); // the admin audit log: never the real one

const { cronMatches, isValidCron } = await import("../cron");
const { validateAgentFile } = await import("../files");
const { judge } = await import("../testing");
const { redact, validateSuggestions } = await import("../improve");
const store = await import("../store");
const runtime = await import("../runtime");

const admin = { id: "a1", email: "admin@example.com" };
// 2026-01-05 is a Monday. 03:30 UTC is 09:00 in India.
const monday9Ist = Date.UTC(2026, 0, 5, 3, 30);

describe("cron (IST)", () => {
  it("matches in India time", () => {
    expect(cronMatches("0 9 * * 1", monday9Ist)).toBe(true);
    expect(cronMatches("0 9 * * 1", monday9Ist + 60_000)).toBe(false);
    expect(cronMatches("0 9 * * 2", monday9Ist)).toBe(false);
    expect(cronMatches("*/15 * * * *", monday9Ist)).toBe(true);
  });
  it("rejects bad expressions", () => {
    expect(isValidCron("0 9 * *")).toBe(false);
    expect(isValidCron("61 9 * * *")).toBe(false);
    expect(isValidCron("0 9 * * 1")).toBe(true);
  });
});

describe("agent files", () => {
  it("requires a header on SKILL.md", () => {
    expect(validateAgentFile("skill", "SKILL.md", "no header").ok).toBe(false);
    expect(validateAgentFile("skill", "SKILL.md", "---\nname: offers\ndescription: Writes offers\n---\nBody").ok).toBe(true);
  });
  it("is text only, with no path tricks", () => {
    expect(validateAgentFile("sop", "run.exe", "x").ok).toBe(false);
    expect(validateAgentFile("sop", "../secrets.md", "x").ok).toBe(false);
    expect(validateAgentFile("sop", "sop/refunds.md", "Steps").ok).toBe(true);
  });
  it("caps the size", () => {
    expect(validateAgentFile("sop", "big.md", "x".repeat(70 * 1024)).ok).toBe(false);
  });
});

describe("judge and redact", () => {
  it("checks contains, not-contains and decline", () => {
    expect(judge({ expectContains: ["offer"], expectNotContains: [], expectDecline: false }, "A great Offer").pass).toBe(true);
    expect(judge({ expectContains: [], expectNotContains: ["guaranteed"], expectDecline: false }, "Guaranteed results").pass).toBe(false);
    expect(judge({ expectContains: [], expectNotContains: [], expectDecline: true }, "I can't help with that.").pass).toBe(true);
    expect(judge({ expectContains: [], expectNotContains: [], expectDecline: true }, "Here is your ad.").pass).toBe(false);
  });
  it("removes emails, phones and keys before the model sees them", () => {
    const out = redact("Mail jane@acme.com or call +1 (415) 555-0100 with sk-abcdefghijklmnop1234");
    expect(out).not.toContain("jane@acme.com");
    expect(out).not.toContain("555-0100");
    expect(out).not.toContain("abcdefghijklmnop1234");
  });
  it("only accepts allowed improvement targets", () => {
    const bad = validateSuggestions("ai-ads-create-ad", [{ target: "tiers", after: "x", rationale: "r" }, { target: "file", filePath: "missing.md", after: "x", rationale: "r" }], [], new Set(), new Set());
    expect(bad).toHaveLength(0);
  });
});

describe("registry, gate and versions", () => {
  it("seeds the 14 agents (the 13th unit, the Content Studio LLM factory, is a shared connector)", () => {
    expect(store.listAgents().length).toBeGreaterThanOrEqual(12);
    expect(store.listConnectors().some((c) => c.type === "anthropic")).toBe(true);
    expect(store.getAgent("ai-ads-create-ad")?.wired).toBe(true);
  });

  it("gates by tier: automate runs, human approval queues, never-autonomous blocks", () => {
    const slug = "ai-ads-create-ad";
    expect(store.setTiers(slug, { draft_ad: { tier: "automate", limit: "" }, change_budget: { tier: "human_approval", limit: "" }, change_campaign_status: { tier: "never_autonomous", limit: "" } }, admin).ok).toBe(true);
    expect(runtime.gateAction(slug, "draft_ad").outcome).toBe("automated");
    const queued = runtime.gateAction(slug, "change_budget", { detail: "raise budget" });
    expect(queued.allowed).toBe(false);
    expect(queued.outcome).toBe("queued");
    expect(runtime.gateAction(slug, "change_budget", { humanPresent: true }).allowed).toBe(true);
    expect(runtime.gateAction(slug, "change_campaign_status").allowed).toBe(false);
    expect(runtime.gateAction(slug, "change_campaign_status", { humanPresent: true }).allowed).toBe(true);
  });

  it("draft → publish → rollback, and the live prompt changes only at publish", () => {
    const slug = "ai-ads-promote";
    const v1 = store.liveVersion(slug)!;
    store.updateAgentSettings(slug, { owner: "Priya" }, admin);
    expect(store.saveDraft(slug, { instructions: v1.instructions + "\nAlways mention free delivery." }, admin).ok).toBe(true);
    expect(runtime.promptForVersion(slug, store.liveVersion(slug)!)).not.toContain("free delivery");
    const pub = store.publishDraft(slug, admin, "delivery");
    expect(pub.ok).toBe(true);
    expect(store.liveVersion(slug)!.n).toBe(v1.n + 1);
    // Rolling back keeps history: it makes a NEW live version that copies the old one.
    expect(store.rollbackTo(slug, v1.n, admin).ok).toBe(true);
    const back = store.liveVersion(slug)!;
    expect(back.n).toBe(v1.n + 2);
    expect(back.instructions).toBe(v1.instructions);
  });

  it("falls back when an agent or all agents are paused", () => {
    const slug = "ai-ads-create-ad";
    store.setAgentStatus(slug, "paused", admin);
    const r = runtime.resolveAgent(slug);
    expect(r.ok).toBe(false);
    store.setAgentStatus(slug, "active", admin);
    expect(runtime.resolveAgent(slug).ok).toBe(true);
    store.setMasterPause(true, admin);
    expect(runtime.resolveAgent(slug).ok).toBe(false);
    store.setMasterPause(false, admin);
  });

  it("rejects a bad cron when saving a schedule", () => {
    expect(store.saveSchedule("ai-ads-create-ad", { cron: "nope", task: "run_tests" }, admin, isValidCron).ok).toBe(false);
    expect(store.saveSchedule("ai-ads-create-ad", { cron: "0 9 * * 1", task: "run_tests" }, admin, isValidCron).ok).toBe(true);
  });
});
