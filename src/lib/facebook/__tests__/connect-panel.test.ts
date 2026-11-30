// Connect panel logic tests — Meta objective → console Goal mapping used when the
// "which campaigns to sync" selection is committed.

import { describe, expect, it } from "vitest";
import { metaObjectiveToGoal, pickDefaultAccount } from "@/components/ai-ads/fb-connect-panel";
import { toSyncCampaign } from "@/components/ai-ads/fb-sync";

describe("metaObjectiveToGoal", () => {
  it("maps lead objectives to leads", () => {
    expect(metaObjectiveToGoal("OUTCOME_LEADS")).toBe("leads");
    expect(metaObjectiveToGoal("LEAD_GENERATION")).toBe("leads");
  });

  it("maps sales / conversion objectives to sales", () => {
    expect(metaObjectiveToGoal("OUTCOME_SALES")).toBe("sales");
    expect(metaObjectiveToGoal("CONVERSIONS")).toBe("sales");
    expect(metaObjectiveToGoal("PRODUCT_CATALOG_SALES")).toBe("sales");
  });

  it("maps call objectives to calls", () => {
    expect(metaObjectiveToGoal("OUTCOME_CALLS")).toBe("calls");
    expect(metaObjectiveToGoal("STORE_TRAFFIC")).toBe("calls");
  });

  it("defaults to traffic", () => {
    expect(metaObjectiveToGoal("OUTCOME_TRAFFIC")).toBe("traffic");
    expect(metaObjectiveToGoal("BRAND_AWARENESS")).toBe("traffic");
    expect(metaObjectiveToGoal("")).toBe("traffic");
  });
});

describe("pickDefaultAccount", () => {
  const accounts = [{ id: "a1" }, { id: "a2" }, { id: "a3" }];

  it("picks the first account that has campaigns (already-running campaigns show first)", () => {
    expect(pickDefaultAccount(accounts, { a1: 0, a2: 9, a3: 1 })).toBe("a2");
  });

  it("falls back to the first account when none have campaigns", () => {
    expect(pickDefaultAccount(accounts, { a1: 0, a2: 0, a3: 0 })).toBe("a1");
    expect(pickDefaultAccount(accounts, {})).toBe("a1");
  });

  it("returns null when there are no accounts", () => {
    expect(pickDefaultAccount([], {})).toBeNull();
  });
});

describe("toSyncCampaign", () => {
  it("maps a Graph campaign onto the store sync shape", () => {
    const sync = toSyncCampaign({
      id: "120251190664790263",
      name: "23rd Sept",
      status: "ACTIVE",
      effectiveStatus: "ACTIVE",
      objective: "OUTCOME_SALES",
      dailyBudget: 600,
      createdAt: 1758000000000,
      updatedAt: 1759000000000,
    });
    expect(sync).toEqual({
      externalId: "120251190664790263",
      name: "23rd Sept",
      status: "ACTIVE",
      effectiveStatus: "ACTIVE",
      objective: "sales",
      dailyBudget: 600,
      createdAt: 1758000000000,
      updatedAt: 1759000000000,
    });
  });
});
