// Credits for coding runs. The workspace is charged a fixed amount BEFORE the run (the "hold"), the run is told to stop
// at a dollar budget that the hold covers, and afterwards the part that was not used goes back. A run that did nothing
// is refunded in full. The agency (workspace null) is not metered, but its runs still get the same budget cap.
//
//   hold    = priceOf("ai-coding") credits (admin-editable; Control → Credits)
//   budget  = hold / creditsPerUsd dollars of model spend per run
//   actual  = max(MIN_RUN_CREDITS, ceil(costUsd × creditsPerUsd)), never more than the hold
// A run can overshoot its dollar budget a little (the model stops between turns). That slice is the platform's, so a
// reseller is never charged more than the hold.

import { randomUUID } from "node:crypto";
import { startingCreditsOf } from "@/lib/credits/meter";
import { adjust, charge, priceOf, refund } from "@/lib/credits/store";
import type { WorkspaceId } from "@/lib/workspace";
import { checkQuota, quotaMessage, takeQuota } from "@/lib/workspace-quota";

export const ACTION = "ai-coding";
export const MIN_RUN_CREDITS = 5;

/** What one dollar of model spend costs a reseller, in credits. */
export const creditsPerUsd = (): number => {
  const n = Number(process.env.AI_CODING_CREDITS_PER_USD);
  return Number.isFinite(n) && n > 0 ? n : 60;
};

export const budgetFor = (heldCredits: number): number => Math.max(0.05, Math.round((heldCredits / creditsPerUsd()) * 100) / 100);

export type RunHold =
  | { ok: true; ws: WorkspaceId; key: string | null; held: number; budgetUsd: number }
  | { ok: false; status: 402 | 429; code: "quota" | "credits"; error: string };

export function holdForRun(ws: WorkspaceId, now = Date.now()): RunHold {
  const held = priceOf(ACTION);
  const budgetUsd = budgetFor(held || 40);
  if (!ws) return { ok: true, ws, key: null, held: 0, budgetUsd };
  const check = checkQuota(ws, ACTION, now);
  if (!check.ok) return { ok: false, status: 429, code: "quota", error: quotaMessage(check) };
  const key = `${ACTION}:${randomUUID()}`;
  const paid = charge(ws, ACTION, key, { startingCredits: startingCreditsOf(ws), now, credits: held, reason: "AI Coding Agent run (held)" });
  if (!paid.ok) return { ok: false, status: 402, code: "credits", error: `Not enough Build Credits (${paid.balance} left, ${paid.needed} needed to start a run). Ask your admin to top up.` };
  return { ok: true, ws, key, held, budgetUsd };
}

export interface Outcome { ok: boolean; costUsd: number }

/** Settle a hold once the run is over. Returns the credits the run really cost the workspace. Safe to call twice. */
export function settleRun(hold: Extract<RunHold, { ok: true }>, outcome: Outcome, now = Date.now()): number {
  const cost = Number.isFinite(outcome.costUsd) && outcome.costUsd > 0 ? outcome.costUsd : 0;
  if (!hold.ws || !hold.key) {
    return cost > 0 ? Math.max(MIN_RUN_CREDITS, Math.ceil(cost * creditsPerUsd())) : 0;
  }
  if (cost === 0) {
    refund(hold.ws, hold.key, now); // nothing was spent: give it all back
    return 0;
  }
  takeQuota(hold.ws, ACTION, now);
  const actual = Math.min(hold.held, Math.max(MIN_RUN_CREDITS, Math.ceil(cost * creditsPerUsd())));
  const back = hold.held - actual;
  if (back > 0) adjust(hold.ws, back, "AI Coding Agent: unused part of the run returned", "system", "adjustment", startingCreditsOf(hold.ws), now, `${hold.key}:settle`);
  return actual;
}
