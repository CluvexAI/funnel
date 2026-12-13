// Phase D: an agent needs an owner before a new version is published, spend caps stop model calls, the scheduler runs each task once
// (late ticks, overlapping ticks, paused agents, repeated failures), and rules-based agents keep their defaults until published.

import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "agents-limits-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json"); // the admin audit log: never the real one

const store = await import("../store");
const runtime = await import("../runtime");
const { isDue, runDueAgentSchedules } = await import("../schedule");
const { isValidCron } = await import("../cron");
const { validateParams, resolveParams } = await import("../params");
const { liveParams } = await import("../params-live");
const { analyze, cleanRules, DEFAULT_RULES } = await import("@/components/ai-ads/employee");
const { registrySummary } = await import("../admin");

const admin = { id: "a1", email: "admin@example.com" };
const DAY = 86_400_000;
// A date a few days ahead, at 09:00 India time (03:30 UTC).
const t9 = (offsetDays: number): number => {
  const d = new Date(Date.now() + offsetDays * DAY);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 3, 30);
};

describe("owners", () => {
  it("an agent with no owner cannot publish, and keeps running on its live version", () => {
    const slug = "ai-sales-agent";
    expect(store.getAgent(slug)!.owner).toBe("");
    store.saveDraft(slug, { instructions: "Documentation only: edited." }, admin);
    const held = store.publishDraft(slug, admin);
    expect(held.ok).toBe(false);
    expect(!held.ok && held.status).toBe(409);
    expect(store.liveVersion(slug)!.n).toBe(1);
    expect(runtime.resolveAgent(slug).ok).toBe(true);
    store.updateAgentSettings(slug, { owner: "Priya" }, admin);
    expect(store.publishDraft(slug, admin).ok).toBe(true);
  });

  it("lists agents with no owner first", () => {
    const rows = registrySummary().agents;
    const firstOwned = rows.findIndex((r) => !r.needsOwner);
    expect(rows.slice(0, firstOwned).every((r) => r.needsOwner)).toBe(true);
  });
});

describe("spend caps", () => {
  const slug = "ai-audit-agent";
  const model = "claude-sonnet-4-5";
  it("applies the default cap and the global ceiling, and counts tests and improvement runs", () => {
    expect(store.updateSettings({ globalCapUsd: 1, defaultAgentCapUsd: 0.5 }, admin).ok).toBe(true);
    expect(store.capStatus(slug).capUsd).toBe(0.5);
    expect(runtime.resolveAgent(slug).ok).toBe(true);
    store.recordRun({ agent: slug, versionId: null, versionN: null, at: Date.now(), input: "", output: "", ok: true, engine: "claude", model, tokensIn: 0, tokensOut: 0, costUsd: 0.45, latencyMs: 0, tierOutcome: "n/a", fallback: false, source: "run" });
    expect(store.capStatus(slug).warn).toBe(true); // 80% or more of the cap
    store.recordRun({ agent: slug, versionId: null, versionN: null, at: Date.now(), input: "", output: "", ok: true, engine: "claude", model, tokensIn: 0, tokensOut: 0, costUsd: 0.1, latencyMs: 0, tierOutcome: "n/a", fallback: false, source: "improve" });
    expect(store.capStatus(slug).stoppedBy).toBe("agent");
    const r = runtime.resolveAgent(slug);
    expect(!r.ok && r.reason).toBe("over-cap");
  });

  it("the global ceiling stops an agent that is under its own cap", () => {
    store.updateSettings({ globalCapUsd: 0.5, defaultAgentCapUsd: 5 }, admin); // 0.55 is already spent across agents
    expect(store.capStatus("ai-product-agent").stoppedBy).toBe("global");
    store.updateSettings({ globalCapUsd: null, defaultAgentCapUsd: null }, admin);
    expect(store.capStatus(slug).stoppedBy).toBeNull();
  });

  it("refuses nonsense limits", () => {
    expect(store.updateSettings({ globalCapUsd: -5 }, admin).ok).toBe(false);
    expect(store.updateSettings({ maxScheduleFailures: 0 }, admin).ok).toBe(false);
  });
});

describe("scheduler", () => {
  const slug = "ai-ads-image";
  const daily = "0 9 * * *";
  const saved = () => { const r = store.saveSchedule(slug, { cron: daily, task: "custom", label: "daily" }, admin, isValidCron); if (!r.ok) throw new Error(r.error); return r.schedule; };
  const runs = () => store.listRuns(slug, 500).filter((r) => r.outcome === "scheduled task").length;

  it("a tick that arrives late runs the task once; a repeat tick does not run it again", async () => {
    const s = saved();
    const day = t9(3);
    expect(isDue(s, s.createdAt!)).toBe(false); // a slot before the schedule was saved never counts
    await runDueAgentSchedules(day + 5 * 60_000); // 5 minutes late
    expect(runs()).toBe(1);
    await runDueAgentSchedules(day + 6 * 60_000);
    expect(runs()).toBe(1);
    const after = store.getSchedule(s.id)!;
    expect(after.status).toBe("ok");
    expect(after.nextRunAt).toBe(day + DAY);
    expect(after.lockUntil).toBeNull();
  });

  it("missed slots collapse into one run", async () => {
    const day = t9(6);
    await runDueAgentSchedules(day + 2 * 3_600_000); // the tick was down; it is 11:00 now
    expect(runs()).toBe(2);
    await runDueAgentSchedules(day + 3 * 3_600_000);
    expect(runs()).toBe(2);
  });

  it("two ticks fired together run the schedule once", async () => {
    const day = t9(9);
    const [a, b] = await Promise.all([runDueAgentSchedules(day), runDueAgentSchedules(day)]);
    expect(runs()).toBe(3);
    expect(a.ran + b.ran).toBe(1);
    expect(a.skippedLocked + b.skippedLocked).toBeGreaterThanOrEqual(1);
  });

  it("a paused agent, and the master switch, are skipped", async () => {
    const day = t9(12);
    store.setAgentStatus(slug, "paused", admin);
    await runDueAgentSchedules(day);
    expect(runs()).toBe(3);
    store.setAgentStatus(slug, "active", admin);
    store.setMasterPause(true, admin);
    await runDueAgentSchedules(day);
    expect(runs()).toBe(3);
    store.setMasterPause(false, admin);
    await runDueAgentSchedules(day);
    expect(runs()).toBe(4);
  });

  it("a schedule that keeps failing is switched off and flagged", async () => {
    const failing = store.saveSchedule("ai-ads-promote", { cron: daily, task: "run_tests", label: "tests" }, admin, isValidCron);
    if (!failing.ok) throw new Error(failing.error);
    store.updateSettings({ maxScheduleFailures: 2 }, admin);
    // A case the built-in path can never satisfy, so every scheduled run fails (with no saved cases the four starter cases run and pass).
    store.saveTest("ai-ads-promote", { type: "golden", name: "impossible", input: "x", expectContains: ["zzz-never-appears"] }, admin);
    await runDueAgentSchedules(t9(15));
    expect(store.getSchedule(failing.schedule.id)!.status).toBe("failed");
    const report = await runDueAgentSchedules(t9(16));
    const s = store.getSchedule(failing.schedule.id)!;
    expect(s.enabled).toBe(false);
    expect(s.status).toBe("disabled");
    expect(report.disabled).toBe(1);
    expect(registrySummary().agents.find((a) => a.slug === "ai-ads-promote")!.schedulesDisabled).toBe(1);
    await runDueAgentSchedules(t9(17));
    expect(store.getSchedule(failing.schedule.id)!.failures).toBe(2); // not run again
  });
});

describe("rules-based agent parameters", () => {
  const slug = "ai-employee-roas";
  it("the defaults equal today's constants and nothing is read from an unpublished draft", () => {
    expect(liveParams(slug)).toMatchObject({ min_spend: 500, min_clicks: 30, scale_at: 1.2, pause_at: 0.5, max_scale_step_pct: 20 });
    expect(cleanRules(undefined)).toEqual(DEFAULT_RULES);
    store.saveDraft(slug, { params: { min_spend: "900" } }, admin);
    expect(liveParams(slug).min_spend).toBe(500);
  });

  it("rejects out-of-range values on save", () => {
    expect(validateParams(slug, { min_spend: "-5" }).ok).toBe(false);
    expect(validateParams(slug, { min_spend: "abc" }).ok).toBe(false);
    expect(validateParams(slug, { min_clicks: "2.5" }).ok).toBe(false);
    expect(validateParams(slug, { scale_at: "0.8" }).ok).toBe(false);
    expect(validateParams(slug, { pause_at: "1.5" }).ok).toBe(false);
    expect(validateParams(slug, { max_scale_step_pct: "500" }).ok).toBe(false);
    const ok = validateParams(slug, { min_spend: "900", note: "free text" });
    expect(ok.ok && ok.params.min_spend).toBe("900");
    expect(ok.ok && ok.params.scale_at).toBe("1.2"); // a blank field takes its default
  });

  it("a published value reaches the employee, and a bad stored value falls back to the default", () => {
    store.updateAgentSettings(slug, { owner: "Ravi" }, admin);
    store.saveDraft(slug, { params: { min_spend: "900" } }, admin);
    expect(store.publishDraft(slug, admin).ok).toBe(true);
    expect(liveParams(slug).min_spend).toBe(900);
    expect(resolveParams(slug, { min_spend: "-1", min_clicks: "x" })).toMatchObject({ min_spend: 500, min_clicks: 30 });
    store.setAgentStatus(slug, "paused", admin);
    expect(liveParams(slug).min_spend).toBe(500); // a paused agent uses its defaults
    store.setAgentStatus(slug, "active", admin);
  });

  it("the employee judges with the rules it is given, and with the defaults when none are", () => {
    const state = { selectedAccountId: "", campaigns: [], insights: [] } as unknown as Parameters<typeof analyze>[0];
    expect(analyze(state, { goal: "sales", targetRoas: 3, monthlyBudget: 50_000 }, 14).verdicts).toEqual([]);
    expect(analyze(state, { goal: "sales", targetRoas: 3, monthlyBudget: 50_000 }, 14, { ...DEFAULT_RULES, minSpend: 5 }).verdicts).toEqual([]);
  });
});
