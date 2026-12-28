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

// ── Long jobs: hold the credits when the job starts, keep only what was delivered ────────────────────────────────────────────────────────────────────
// A search for thousands of leads runs for hours and may find fewer than asked. The full amount is charged under one key at the start (so the workspace cannot
// overspend while it runs); when the job ends, that charge is refunded and the leads actually delivered are charged. Both steps are idempotent: a crash between
// them is repaired by running `settleHold` again.

export type Hold = { ok: true; key: string | null; units: number } | { ok: false; status: 402 | 429; code: "quota" | "credits"; error: string };

export function holdCredits(ws: WorkspaceId, tool: string, units: number, now = Date.now()): Hold {
  const n = Math.max(1, Math.floor(units));
  if (!ws) return { ok: true, key: null, units: n }; // the agency is not metered
  const check = checkQuota(ws, tool, now);
  if (!check.ok) return { ok: false, status: 429, code: "quota", error: quotaMessage(check) };
  const key = `${tool}-hold:${randomUUID()}`;
  const starting = resolveAccess(ws, stateOf(ws)).startingCredits;
  const paid = charge(ws, tool, key, { startingCredits: starting, now, credits: priceOf(tool) * n, reason: `Held for a large search (${n} leads)` });
  if (!paid.ok) return { ok: false, status: 402, code: "credits", error: `Not enough Build Credits (${paid.balance} left, ${paid.needed} needed to hold for this search). Ask your admin to top up, or choose fewer leads.` };
  return { ok: true, key, units: n };
}

/** The job could not start: give the whole hold back. */
export const releaseHold = (ws: WorkspaceId, key: string | null, now = Date.now()): void => { if (ws && key) refund(ws, key, now); };

/** The job is over: refund the hold and charge for the `keptUnits` leads that were delivered. Safe to call again. */
export function settleHold(ws: WorkspaceId, tool: string, key: string | null, keptUnits: number, now = Date.now()): { kept: number } {
  if (!ws || !key) return { kept: 0 };
  const kept = Math.max(0, Math.floor(keptUnits));
  refund(ws, key, now);
  if (kept > 0) charge(ws, tool, `${key}:delivered`, { credits: priceOf(tool) * kept, now, reason: `Large search: ${kept} lead${kept === 1 ? "" : "s"} delivered` });
  return { kept };
}

/** Count one use of `tool` against the workspace's quota (after a held job has started). */
export const countUse = (ws: WorkspaceId, tool: string, now = Date.now()): void => { if (ws) takeQuota(ws, tool, now); };
