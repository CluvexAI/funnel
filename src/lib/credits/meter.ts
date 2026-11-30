// Runs a costly action for a workspace: quota check, charge credits BEFORE the work, run it, refund if it fails, then count the
// use. The agency (workspace null) just runs. Used by every metered owner route (AI audit, Lead Finder, ...).

import { randomUUID } from "node:crypto";
import { resolveAccess } from "@/lib/admin/access";
import { recordAudit } from "@/lib/admin/audit";
import { getAuthDb } from "@/lib/auth/store";
import { checkQuota, quotaMessage, takeQuota } from "@/lib/workspace-quota";
import type { WorkspaceId } from "@/lib/workspace";
import { balanceOf, charge, priceOf, refund } from "./store";

export type Metered<T> = { ok: true; value: T } | { ok: false; status: 402 | 429; code: "quota" | "credits"; error: string };

const stateOf = (ws: string) => getAuthDb().users.find((u) => u.kind === "reseller" && u.resellerId === ws)?.accountState;
const seen = new Set<string>(); // one audit line per workspace, tool and day for quota refusals

export async function metered<T>(ws: WorkspaceId, tool: string, run: () => Promise<T>, opts: { now?: number; units?: number } = {}): Promise<Metered<T>> {
  if (!ws) return { ok: true, value: await run() };
  const now = opts.now ?? Date.now();
  const check = checkQuota(ws, tool, now);
  if (!check.ok) {
    const k = `${new Date(now).toISOString().slice(0, 10)}|${ws}|${tool}`;
    if (!seen.has(k)) {
      if (seen.size > 2000) seen.clear();
      seen.add(k);
      recordAudit({ actorId: "system", actorEmail: "system", action: "quota.refused", targetType: "reseller", targetId: ws, reason: `${tool}: ${quotaMessage(check)}`, details: { tool, limit: check.rule?.limit, period: check.rule?.period }, at: now });
    }
    return { ok: false, status: 429, code: "quota", error: quotaMessage(check) };
  }
  const key = `${tool}:${randomUUID()}`;
  const starting = resolveAccess(ws, stateOf(ws)).startingCredits;
  const units = Math.max(1, Math.floor(opts.units ?? 1));
  const paid = charge(ws, tool, key, { startingCredits: starting, now, credits: priceOf(tool) * units });
  if (!paid.ok) return { ok: false, status: 402, code: "credits", error: `Not enough Build Credits (${paid.balance} left, ${paid.needed} needed). Ask your admin to top up.` };
  try {
    const value = await run();
    takeQuota(ws, tool, now);
    return { ok: true, value };
  } catch (e) {
    refund(ws, key, now);
    throw e;
  }
}

/** What this workspace can still spend, and what one unit of `tool` costs. `credits` is null for the agency (unmetered). */
export function creditsFor(ws: WorkspaceId, tool: string): { credits: number | null; price: number; auditPrice: number; deepPrice: number } {
  const auditPrice = priceOf("ai-audit"), deepPrice = priceOf("ai-audit-deep");
  if (!ws) return { credits: null, price: priceOf(tool), auditPrice, deepPrice };
  return { credits: balanceOf(ws, resolveAccess(ws, stateOf(ws)).startingCredits), price: priceOf(tool), auditPrice, deepPrice };
}

/** Credits a workspace starts with (from its plan preset). */
export const startingCreditsOf = (ws: string): number => resolveAccess(ws, stateOf(ws)).startingCredits;

export { balanceOf };
