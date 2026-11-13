import { describe, expect, it } from "vitest";
import { effectiveAccountState, endedPeriod } from "../account-state";

const DAY = 86_400_000;
const now = Date.parse("2026-11-13T10:00:00Z");
const reseller = (over: Partial<Parameters<typeof effectiveAccountState>[0]>) =>
  ({ kind: "reseller" as const, accountState: "trial" as const, trialEndsAt: null, paidUntil: null, ...over });

describe("effectiveAccountState", () => {
  it("keeps a running trial open, then blocks it the moment the end date passes", () => {
    expect(effectiveAccountState(reseller({ trialEndsAt: now + DAY }), now)).toBe("trial");
    expect(effectiveAccountState(reseller({ trialEndsAt: now - 1 }), now)).toBe("expired");
    expect(effectiveAccountState(reseller({ trialEndsAt: now }), now)).toBe("expired");
  });

  it("blocks a paid plan that wasn't renewed, not one that is still running", () => {
    expect(effectiveAccountState(reseller({ accountState: "paid", paidUntil: now + 30 * DAY }), now)).toBe("paid");
    expect(effectiveAccountState(reseller({ accountState: "paid", paidUntil: now - DAY }), now)).toBe("expired");
  });

  it("an admin extending the trial lifts the block at once", () => {
    const lapsed = reseller({ trialEndsAt: now - 3 * DAY });
    expect(effectiveAccountState(lapsed, now)).toBe("expired");
    expect(effectiveAccountState({ ...lapsed, trialEndsAt: now + 7 * DAY }, now)).toBe("trial");
  });

  it("never expires accounts with no end date, suspended accounts, or anyone who isn't a reseller", () => {
    expect(effectiveAccountState(reseller({ trialEndsAt: null }), now)).toBe("trial");
    expect(effectiveAccountState(reseller({ accountState: "suspended", trialEndsAt: now - DAY }), now)).toBe("suspended");
    expect(effectiveAccountState({ kind: "admin", accountState: "trial", trialEndsAt: now - DAY, paidUntil: null }, now)).toBe("trial");
    expect(effectiveAccountState({ kind: "client", accountState: undefined, trialEndsAt: null, paidUntil: null }, now)).toBeUndefined();
  });

  it("an account an admin already marked expired stays expired", () => {
    expect(effectiveAccountState(reseller({ accountState: "expired" }), now)).toBe("expired");
  });
});

describe("endedPeriod", () => {
  it("tells a lapsed paid plan from a lapsed trial", () => {
    expect(endedPeriod({ paidUntil: now - DAY })).toBe("paid");
    expect(endedPeriod({ paidUntil: null })).toBe("trial");
  });
});
