// Scheduled agent tasks run from the platform cron tick (lib/cron/tick.ts, every minute, on the server), not from anyone's
// computer, so they keep running when nobody is signed in. The trigger is /api/cron/tick, which needs the CRON_SECRET header.
//
// The rules that keep a late, repeated or overlapping tick from causing a double or a missed run:
//   1. Only enabled schedules of agents that are not paused are looked at; the master switch stops everything.
//   2. A schedule is DUE when its latest fire time is newer than its last run (or, if it never ran, newer than when it was saved).
//   3. Before running, the schedule takes a lock with an expiry. A second tick that overlaps finds the lock and skips it.
//   4. Missed slots collapse into ONE run: only the latest fire time counts, however many were missed.
//   5. Afterwards the last run, the next run and the status are stored.
//   6. After the configured number of failures in a row the schedule is switched off and flagged on the dashboard.

import { cronMatches, lastDue, nextDue } from "./cron";
import { learnFromData } from "./improve";
import { createTask } from "./long-tasks/store";
import { recordAgentRun, runtimeEnabled } from "./runtime";
import { claimSchedule, finishSchedule, getAgent, listAgents, listSchedules, masterPaused } from "./store";
import { runTestSuite } from "./testing";
import type { AgentSchedule } from "./types";

export interface ScheduleReport { checked: number; ran: number; failed: number; skippedLocked: number; disabled: number }

/** How long a claim lasts. A run that dies leaves the schedule free again after this. */
export const LOCK_TTL_MS = 10 * 60_000;
/** How far back a missed slot still counts (a tick that was down for longer than this skips it). */
export const CATCH_UP_MS = 24 * 60 * 60_000;

/** Is this schedule owed a run right now? Pure, so it can be tested without a store. */
export function isDue(s: Pick<AgentSchedule, "cron" | "lastRunAt" | "createdAt" | "enabled" | "lockUntil">, now: number): boolean {
  if (!s.enabled) return false;
  if (s.lockUntil != null && s.lockUntil > now) return false;
  const due = lastDue(s.cron, now, CATCH_UP_MS / 60_000);
  if (due == null) return false;
  if (s.lastRunAt != null) return due > s.lastRunAt;
  // Never ran: count only fire times after it was saved. Older rows with no save time fire only in the current minute.
  if (s.createdAt != null) return due > s.createdAt;
  return cronMatches(s.cron, now);
}

async function runTask(s: AgentSchedule, now: number): Promise<{ ok: boolean; result: string }> {
  try {
    if (s.task === "run_tests") {
      const r = await runTestSuite(s.agent, { which: "live", now });
      if (!r.ok) return { ok: false, result: r.error };
      // A suite that scores under the agent's pass mark counts as a failed run, so a schedule that keeps failing is switched off and flagged.
      const mark = getAgent(s.agent)?.passThreshold ?? 80;
      const pct = r.run.total ? (r.run.passed / r.run.total) * 100 : 0;
      return { ok: pct >= mark, result: `Tests: ${r.run.passed}/${r.run.total} passed (${r.run.mode})` };
    }
    if (s.task === "learn_from_data") {
      const r = await learnFromData(s.agent, { now });
      return r.ok ? { ok: true, result: r.message } : { ok: false, result: r.error };
    }
    if (s.task === "run_job") {
      // The cron time is the reason: no judging. The job goes in the agent's queue; one slot makes one job, even if two ticks overlap or a slot is caught up late.
      const slot = lastDue(s.cron, now, CATCH_UP_MS / 60_000) ?? now;
      const job = createTask(s.agent, { title: (s.label || s.goal || "Scheduled task").slice(0, 100), goal: s.goal || s.label }, `schedule:${s.id}`, now, { source: "schedule", idempotencyKey: `sch:${s.id}:${slot}`, workspace: null });
      return job.ok ? { ok: true, result: job.duplicate ? `Already queued (${job.task.id}).` : `Queued job ${job.task.id}.` } : { ok: false, result: job.error };
    }
    recordAgentRun(s.agent, { input: s.label || "Scheduled task", output: "Scheduled task logged.", ok: true, engine: "rules", outcome: "scheduled task" });
    return { ok: true, result: "Logged." };
  } catch (e) {
    return { ok: false, result: e instanceof Error ? e.message : "Failed" };
  }
}

export async function runDueAgentSchedules(now: number = Date.now()): Promise<ScheduleReport> {
  const report: ScheduleReport = { checked: 0, ran: 0, failed: 0, skippedLocked: 0, disabled: 0 };
  if (!runtimeEnabled() || masterPaused()) return report;
  for (const a of listAgents()) {
    if (a.status === "paused") continue;
    for (const s of listSchedules(a.slug)) {
      if (!s.enabled) continue;
      report.checked++;
      if (s.lockUntil != null && s.lockUntil > now) { report.skippedLocked++; continue; }
      if (!isDue(s, now)) continue;
      if (!claimSchedule(s.id, now, LOCK_TTL_MS)) { report.skippedLocked++; continue; }
      report.ran++;
      const out = await runTask(s, now);
      if (!out.ok) report.failed++;
      const after = finishSchedule(s.id, now, out.ok, out.result, nextDue(s.cron, now));
      if (after && after.status === "disabled") report.disabled++;
    }
  }
  return report;
}

export { getAgent };
