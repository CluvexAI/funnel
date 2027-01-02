// What sending costs a reseller. One message is "reactivation-message"; one automatic AI answer (writing and sending it) is
// "reactivation-reply". Both prices can be changed in the Control Center. A quota on the tool "reactivation" limits how many
// go out per day. The agency is not metered.

import { randomUUID } from "node:crypto";
import { startingCreditsOf, creditsFor } from "@/lib/credits/meter";
import { charge, priceOf, refund } from "@/lib/credits/store";
import { checkQuota, quotaMessage, takeQuota } from "@/lib/workspace-quota";
import { currentWorkspace } from "@/lib/workspace-context";

export type Action = "reactivation-message" | "reactivation-reply";
export type Refusal = { ok: false; code: "credits" | "quota"; error: string };

const noCredits = (balance: number, needed: number): Refusal => ({ ok: false, code: "credits", error: `Not enough Build Credits (${balance} left, ${needed} needed). Top up, then resume.` });

export function canAfford(action: Action, now = Date.now()): { ok: true } | Refusal {
  const ws = currentWorkspace();
  if (!ws) return { ok: true };
  const quota = checkQuota(ws, "reactivation", now);
  if (!quota.ok) return { ok: false, code: "quota", error: quotaMessage(quota) };
  const { credits, price } = creditsFor(ws, action);
  return (credits ?? 0) >= price ? { ok: true } : noCredits(credits ?? 0, price);
}

/** Charges before the work. Call `done` when it was delivered, `undo` to give the credits back. */
export function take(action: Action, now = Date.now()): { ok: true; done: () => void; undo: () => void } | Refusal {
  const ws = currentWorkspace();
  const allowed = canAfford(action, now);
  if (!allowed.ok) return allowed;
  if (!ws) return { ok: true, done: () => undefined, undo: () => undefined };
  const key = `${action}:${randomUUID()}`;
  const paid = charge(ws, action, key, { startingCredits: startingCreditsOf(ws), now });
  if (!paid.ok) return noCredits(paid.balance, paid.needed);
  return { ok: true, done: () => { takeQuota(ws, "reactivation", now); }, undo: () => { refund(ws, key, now); } };
}

/** For the launch screen. `balance` is null for the agency. */
export function prices(): { balance: number | null; message: number; reply: number } {
  return { balance: creditsFor(currentWorkspace(), "reactivation-message").credits, message: priceOf("reactivation-message"), reply: priceOf("reactivation-reply") };
}
