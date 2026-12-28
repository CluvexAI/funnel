// Cluvex AI Assistant: the gate in front of every model call. It checks the switches and the limits and takes the message in one
// synchronous step (no await between the check and the count), so two tabs cannot both spend the last message. A failed turn gives it back.

import { assistantEnabled, indiaDay } from "./limits";
import { assistantOn, monthChats, record, resolveLimits, unrecordChat, type Plan } from "./admin-store";
import { bumpUsed, refundUsed, usedToday } from "./store";

export type Admit = { ok: true; limit: number; used: number } | { ok: false; error: string; status: number; code: string; limit?: number; used?: number; resetsAt?: number };

const IST_MS = 330 * 60_000;
/** When the India day ends (the next midnight, India time), as a timestamp. */
export const nextReset = (now: number): number => Date.parse(`${indiaDay(now)}T00:00:00Z`) - IST_MS + 86_400_000;

export function admit(input: { ws: string | null; user: string; plan: Plan; now: number; env?: NodeJS.ProcessEnv }): Admit {
  const env = input.env ?? process.env;
  if (!assistantEnabled(env) || !assistantOn()) return { ok: false, error: "The assistant is switched off.", status: 503, code: "disabled" };
  const lim = resolveLimits(input.ws, input.plan, input.now, env);
  if (!lim.enabled || lim.paused) { record(input.ws, { refused: 1 }, input.now); return { ok: false, error: "The assistant is paused for your account. Ask your admin.", status: 403, code: "paused" }; }
  const used = usedToday(input.user, input.now);
  if (used >= lim.daily) {
    record(input.ws, { refused: 1 }, input.now);
    return { ok: false, error: `You have used all ${lim.daily} messages for today. They reset at midnight, India time.`, status: 429, code: "daily_limit", limit: lim.daily, used, resetsAt: nextReset(input.now) };
  }
  if (lim.monthly > 0 && monthChats(input.ws, input.now) >= lim.monthly) {
    record(input.ws, { refused: 1 }, input.now);
    return { ok: false, error: `Your ${lim.monthly} messages for this month are used. They reset on the 1st, India time.`, status: 429, code: "monthly_limit", limit: lim.monthly, used: lim.monthly };
  }
  const now = bumpUsed(input.user, input.now);
  record(input.ws, { chat: 1 }, input.now);
  return { ok: true, limit: lim.daily, used: now };
}

/** The turn failed before any answer: give the message back. */
export function release(input: { ws: string | null; user: string; now: number }): void {
  refundUsed(input.user, input.now);
  unrecordChat(input.ws, input.now);
  record(input.ws, { errors: 1 }, input.now);
}
