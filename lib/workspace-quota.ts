// Quotas on the metered tools, per reseller workspace, from each workspace's access record (lib/admin/access.ts). Usage is
// stored (one bucket per day, kept 35 days, plus running totals), so it survives a restart. The agency (workspace null)
// is never limited. The daily limits that used to be constants here are now the Trial preset's default quota rows.

import { docIO } from "@/lib/insforge/doc-store";
import { getAuthDb } from "@/lib/auth/store";
import { resolveAccess, type Period, type QuotaRule } from "@/lib/admin/access";
import type { WorkspaceId } from "@/lib/workspace";

/** Kept for callers and tests: the default daily limits of the Trial preset. */
export const DAILY_LIMITS = { "lead-finder": 100, "ai-audit": 10, "ai-audit-deep": 3 } as const;
export type MeteredTool = string;

interface WsUsage { days: Record<string, Record<string, number>>; totals: Record<string, number> }
interface Db { version: 1; byWs: Record<string, WsUsage> }

const io = docIO("usage", "USAGE_STORE_PATH", "usage-store.json");
const KEEP_DAYS = 35;

const load = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, byWs: raw?.byWs && typeof raw.byWs === "object" ? (raw.byWs as Record<string, WsUsage>) : {} };
};

const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);
const stateOf = (ws: string) => getAuthDb().users.find((u) => u.kind === "reseller" && u.resellerId === ws)?.accountState;

function used(u: WsUsage | undefined, tool: string, period: Period, now: number): number {
  if (!u) return 0;
  if (period === "total") return u.totals[tool] ?? 0;
  const prefix = period === "day" ? dayOf(now) : dayOf(now).slice(0, 7);
  return Object.entries(u.days).filter(([d]) => d.startsWith(prefix)).reduce((s, [, t]) => s + (t[tool] ?? 0), 0);
}

export interface QuotaCheck { ok: boolean; rule?: QuotaRule; used?: number }

/** Would one more use of `tool` fit every quota rule of this workspace? Counts nothing. */
export function checkQuota(ws: WorkspaceId, tool: string, now = Date.now()): QuotaCheck {
  if (!ws) return { ok: true };
  const rules = resolveAccess(ws, stateOf(ws)).quotas.filter((r) => r.tool === tool);
  const u = load().byWs[ws];
  for (const rule of rules) {
    const n = used(u, tool, rule.period, now);
    if (n >= rule.limit) return { ok: false, rule, used: n };
  }
  return { ok: true };
}

/** Counts one use. false = a limit is reached (nothing is counted). */
export function takeQuota(ws: WorkspaceId, tool: MeteredTool, now = Date.now()): boolean {
  if (!ws) return true;
  if (!checkQuota(ws, tool, now).ok) return false;
  const db = load();
  const u = (db.byWs[ws] ??= { days: {}, totals: {} });
  const day = dayOf(now);
  (u.days[day] ??= {})[tool] = (u.days[day][tool] ?? 0) + 1;
  u.totals[tool] = (u.totals[tool] ?? 0) + 1;
  const cutoff = dayOf(now - KEEP_DAYS * 86_400_000);
  for (const d of Object.keys(u.days)) if (d < cutoff) delete u.days[d];
  io.write(db);
  return true;
}

/** Uses so far per tool for one workspace (today, this month, in total). */
export function usageSummary(ws: string, now = Date.now()): Record<string, { day: number; month: number; total: number }> {
  const u = load().byWs[ws];
  const tools = new Set<string>([...Object.keys(u?.totals ?? {})]);
  return Object.fromEntries([...tools].map((t) => [t, { day: used(u, t, "day", now), month: used(u, t, "month", now), total: used(u, t, "total", now) }]));
}

/** Quota on something that is counted by what exists (e.g. client portals owned), not by uses. */
export function checkTotalCount(ws: WorkspaceId, tool: string, currentCount: number): QuotaCheck {
  if (!ws) return { ok: true };
  const rule = resolveAccess(ws, stateOf(ws)).quotas.find((r) => r.tool === tool && r.period === "total");
  return rule && currentCount >= rule.limit ? { ok: false, rule, used: currentCount } : { ok: true };
}

/** The admin's total limit for a tool in this workspace (from its Trial / Active preset or its own override), or null = unlimited. */
export function totalLimit(ws: WorkspaceId, tool: string): number | null {
  if (!ws) return null;
  return resolveAccess(ws, stateOf(ws)).quotas.find((r) => r.tool === tool && r.period === "total")?.limit ?? null;
}

export const quotaMessage = (c: QuotaCheck): string =>
  c.rule ? `You have reached your ${c.rule.period === "total" ? "total" : c.rule.period === "day" ? "daily" : "monthly"} limit for this tool (${c.rule.limit}).` : "Limit reached.";

export const resetQuotas = () => io.write({ version: 1, byWs: {} } satisfies Db);
