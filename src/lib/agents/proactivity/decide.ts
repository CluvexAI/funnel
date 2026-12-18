// The decision engine for an agent that runs on rules (no model): the standing orders are fixed conditions on what an event carries.
// All conditions must hold for the agent to act. Pure: no model, no cost, the same answer every time. Server and browser safe.

import { CONDITION_OPS, type Condition, type PendingEvent } from "./types";

export interface RuleDecision { act: boolean; reason: string }

const text = (v: unknown): string => (v == null ? "" : String(v)).trim().toLowerCase();

/** True when one condition holds for the event's data. A missing field fails every condition except "is not" and "does not contain". */
export function holds(c: Condition, data: PendingEvent["data"]): boolean {
  const have = text(data[c.field]);
  const want = text(c.value);
  switch (c.op) {
    case "is": return have !== "" && have === want;
    case "is-not": return have !== want;
    case "contains": return have !== "" && have.includes(want);
    case "not-contains": return !have.includes(want);
    case "at-least":
    case "at-most": {
      const a = Number(have), b = Number(want);
      if (have === "" || !Number.isFinite(a) || !Number.isFinite(b)) return false;
      return c.op === "at-least" ? a >= b : a <= b;
    }
  }
}

export const describe = (c: Condition): string => `${c.field} ${CONDITION_OPS[c.op]} ${c.value}`;

/** Decides whether an event is worth acting on. No conditions means every such event is. */
export function decideByRules(conditions: Condition[], data: PendingEvent["data"]): RuleDecision {
  const failed = conditions.filter((c) => !holds(c, data));
  if (failed.length) return { act: false, reason: `Left alone: ${failed.map(describe).join("; ")} did not hold.` };
  return { act: true, reason: conditions.length ? `All standing conditions held (${conditions.map(describe).join("; ")}).` : "No conditions set, so every such event counts." };
}
