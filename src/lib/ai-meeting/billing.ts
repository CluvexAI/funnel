// AI Meeting: Build Credits per minute in a meeting. A reseller workspace is charged before each minute (idempotent per
// meeting and minute, so repeated cron ticks never charge twice). The agency workspace (null) is not metered.

import { balanceOf, charge, priceOf, refund } from "@/lib/credits/store";
import { startingCreditsOf as startingOf } from "@/lib/credits/meter";
import { currentWorkspace } from "@/lib/workspace-context";

export const ACTION = "ai-meeting-minute";
/** One run of a meeting (a join) has its own keys, so a retry after a refund is charged again. */
const key = (meetingId: string, runId: number, minute: number): string => `${ACTION}:${meetingId}:${runId}:${minute}`;

export const minutePrice = (): number => priceOf(ACTION);

/** What the workspace can still spend, for the screen. `credits` is null for the agency. */
export function creditStatus(): { credits: number | null; perMinute: number } {
  const ws = currentWorkspace();
  return { credits: ws ? balanceOf(ws, startingOf(ws)) : null, perMinute: minutePrice() };
}

/** Can the workspace pay for at least the first minute? Checked before the AI is sent in. */
export function canAffordStart(): boolean {
  const ws = currentWorkspace();
  const c = creditStatus();
  return !ws || (c.credits ?? 0) >= c.perMinute;
}

/**
 * Charge every minute up to `minutes` that has not been charged yet. Returns the new billed total and whether credits ran out
 * (the caller then makes the AI leave). Safe to call again and again.
 */
export function billUpTo(meetingId: string, runId: number, billed: number, minutes: number): { billed: number; outOfCredits: boolean } {
  const ws = currentWorkspace();
  if (!ws) return { billed: Math.max(billed, minutes), outOfCredits: false };
  let n = billed;
  while (n < minutes) {
    const r = charge(ws, ACTION, key(meetingId, runId, n + 1), { startingCredits: startingOf(ws), reason: "AI Meeting minute" });
    if (!r.ok) return { billed: n, outOfCredits: true };
    n += 1;
  }
  return { billed: n, outOfCredits: false };
}

/** The AI never got into the call: give the first minute back. */
export function refundFirstMinute(meetingId: string, runId: number): void {
  const ws = currentWorkspace();
  if (ws) refund(ws, key(meetingId, runId, 1));
}
