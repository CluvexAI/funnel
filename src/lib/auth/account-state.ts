// When a reseller's trial (or paid year) ends, the account is blocked on its own: no admin action or scheduled job has to
// flip it. The stored state stays as the admin left it; what the app *acts on* is this effective state, computed from
// the end date every time a session is read. An admin extending the trial (or marking the account paid) moves the end
// date forward, so the block lifts at once.

import type { AccountState, AuthUser } from "./store";

type StateFields = Pick<AuthUser, "kind" | "accountState" | "trialEndsAt" | "paidUntil">;

export function effectiveAccountState(u: StateFields, now: number = Date.now()): AccountState | undefined {
  if (u.kind !== "reseller") return u.accountState;
  if (u.accountState === "trial" && u.trialEndsAt != null && now >= u.trialEndsAt) return "expired";
  if (u.accountState === "paid" && u.paidUntil != null && now >= u.paidUntil) return "expired";
  return u.accountState;
}

/** Which period ended, for the wording of the blocked screen: a free trial, or a paid plan that wasn't renewed. */
export function endedPeriod(u: Pick<AuthUser, "paidUntil">): "trial" | "paid" {
  return u.paidUntil != null ? "paid" : "trial";
}
