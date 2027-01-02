// What the registry and the Performance tab show: run counts, success, fallback, approval and human-edit rates, cost and latency by
// version, plus the one outcome metric each agent has (ad drafted, offers drafted, …). Pure over the stored runs.

import type { AgentRun, ApprovalItem, TestRun } from "./types";

export interface VersionStats {
  versionN: number | null;
  runs: number;
  successRate: number | null;
  fallbackRate: number | null;
  /** Share of human-gated actions that were approved (approved / (approved + rejected)). */
  approvalRate: number | null;
  /** How often a person changed the output before using it. */
  humanEditRate: number | null;
  ratedUp: number;
  ratedDown: number;
  costUsd: number;
  avgLatencyMs: number | null;
  tokensIn: number;
  tokensOut: number;
}

const pct = (n: number, d: number): number | null => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);

export function versionStats(runs: AgentRun[], approvals: ApprovalItem[] = []): VersionStats {
  const real = runs.filter((r) => r.source === "run");
  const approved = approvals.filter((a) => a.status === "approved").length;
  const rejected = approvals.filter((a) => a.status === "rejected").length;
  const timed = real.filter((r) => r.latencyMs > 0);
  return {
    versionN: real[0]?.versionN ?? null,
    runs: real.length,
    successRate: pct(real.filter((r) => r.ok).length, real.length),
    fallbackRate: pct(real.filter((r) => r.fallback).length, real.length),
    approvalRate: pct(approved, approved + rejected),
    humanEditRate: pct(real.filter((r) => r.edited).length, real.length),
    ratedUp: real.filter((r) => r.rating === "up").length,
    ratedDown: real.filter((r) => r.rating === "down").length,
    costUsd: Math.round(runs.reduce((n, r) => n + r.costUsd, 0) * 10_000) / 10_000,
    avgLatencyMs: timed.length ? Math.round(timed.reduce((n, r) => n + r.latencyMs, 0) / timed.length) : null,
    tokensIn: runs.reduce((n, r) => n + r.tokensIn, 0),
    tokensOut: runs.reduce((n, r) => n + r.tokensOut, 0),
  };
}

/** Stats per version number, newest version first (runs from before versioning count under "none"). */
export function statsByVersion(runs: AgentRun[], approvals: ApprovalItem[] = []): VersionStats[] {
  const groups = new Map<number | null, AgentRun[]>();
  for (const r of runs) groups.set(r.versionN, [...(groups.get(r.versionN) ?? []), r]);
  return [...groups.entries()]
    .map(([n, list]) => ({ ...versionStats(list, approvals), versionN: n }))
    .sort((a, b) => (b.versionN ?? -1) - (a.versionN ?? -1));
}

/** Count of each outcome (the agent's own success metric), e.g. { "ad drafted": 12 }. */
export function outcomeCounts(runs: AgentRun[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of runs) if (r.outcome && r.ok) out[r.outcome] = (out[r.outcome] ?? 0) + 1;
  return out;
}

/** The latest REAL test run's pass rate (runs that only recorded spend are ignored). */
export function lastPassRate(testRuns: TestRun[]): number | null {
  const last = testRuns.filter((t) => t.total > 0).sort((a, b) => b.at - a.at)[0];
  return last ? Math.round((last.passed / last.total) * 100) : null;
}

export interface BackupStats {
  /** Real runs answered by the OmniRoute backup. */
  answered: number;
  runs: number;
  /** Share of real runs the backup answered (null with no runs). */
  rate: number | null;
  lastReason: string;
  lastModel: string;
  lastAt: number;
  costUsd: number;
}

/** How often the OmniRoute backup answered instead of the main model, and why the last time (newest run first in `runs`). */
export function backupStats(runs: AgentRun[]): BackupStats {
  const real = runs.filter((r) => r.source === "run");
  const hit = real.filter((r) => r.engine === "omniroute-backup" || r.engine === "provider-backup");
  const last = hit.reduce<AgentRun | null>((a, r) => (!a || r.at > a.at ? r : a), null);
  return {
    answered: hit.length,
    runs: real.length,
    rate: pct(hit.length, real.length),
    lastReason: last?.failoverReason ?? "",
    lastModel: last?.backupModel ?? "",
    lastAt: last?.at ?? 0,
    costUsd: Math.round(hit.reduce((n, r) => n + r.costUsd, 0) * 10_000) / 10_000,
  };
}
