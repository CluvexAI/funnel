import { describe, expect, it } from "vitest";
import { analyze, goalOf, proposeActions, DEFAULT_EMPLOYEE } from "../employee";
import { dateRangeKeys } from "../insights";
import type { AdsState, Campaign, InsightRow } from "../types";

const camp = (id: string, dailyBudget = 1000): Campaign => ({
  id, accountId: "acc-1", externalId: id, platform: "meta", name: `Camp ${id}`, objective: "sales", status: "active",
  deliveryStatus: "ok", healthIssues: [], dailyBudget, startAt: 0, labels: [], managedByAi: false, imported: false, updatedAt: 0,
});

function rows(campaignId: string, spend: number, revenue: number, clicks = 400): InsightRow[] {
  const days = dateRangeKeys(14);
  return days.map((date) => ({ date, accountId: "acc-1", campaignId, impressions: clicks * 20 / days.length * days.length, clicks: clicks / days.length, spend: spend / days.length, leads: 1, qualified: 1, won: 1, revenue: revenue / days.length }));
}

const state = (campaigns: Campaign[], insights: InsightRow[], over: Partial<AdsState> = {}): AdsState => ({
  version: 1, connections: [], accounts: [], assets: [], drafts: [], campaigns, adGroups: [], ads: [], keywords: [], insights,
  recommendations: [], rules: [], guardrails: [], actionLog: [], syncRuns: [], conversionMapping: {}, killSwitch: false, selectedAccountId: null, templates: [],
  ...over,
});

describe("AI Employee (Sales / ROAS)", () => {
  const goal = { ...DEFAULT_EMPLOYEE, targetRoas: 3, monthlyBudget: 200_000 };

  it("defaults the goal when none is saved", () => {
    expect(goalOf(state([], []))).toEqual(DEFAULT_EMPLOYEE);
  });

  it("scores each campaign against the target ROAS", () => {
    const s = state(
      [camp("camp-a"), camp("camp-b"), camp("camp-c"), camp("camp-d"), camp("camp-e")],
      [...rows("camp-a", 10000, 50000), ...rows("camp-b", 10000, 5000), ...rows("camp-c", 10000, 20000), ...rows("camp-d", 10000, 30000), ...rows("camp-e", 100, 0, 5)],
    );
    const v = Object.fromEntries(analyze(s, goal).verdicts.map((x) => [x.campaign.id, x.verdict]));
    expect(v).toEqual({ "camp-a": "scale", "camp-b": "pause", "camp-c": "improve", "camp-d": "hold", "camp-e": "learning" });
  });

  it("proposes a guardrail-safe budget raise, a pause and a creative refresh as pending recommendations", () => {
    const s = state([camp("camp-a"), camp("camp-b"), camp("camp-c")], [...rows("camp-a", 10000, 50000), ...rows("camp-b", 10000, 5000), ...rows("camp-c", 10000, 20000)]);
    const recs = proposeActions(s, analyze(s, goal), goal, 1);
    const byType = Object.fromEntries(recs.map((r) => [r.type, r]));
    expect(byType.set_budget.action?.after).toEqual({ dailyBudget: 1200 }); // +20%, the guardrail step
    expect(byType.pause_campaign.action?.after).toEqual({ status: "paused" });
    expect(byType.creative_refresh.action).toBeNull();
    expect(recs.every((r) => r.status === "pending" && r.id.startsWith("emp-"))).toBe(true);
  });

  it("does not propose scaling past the monthly budget or the daily cap", () => {
    const s = state([camp("camp-a", 4900)], rows("camp-a", 10000, 50000));
    expect(proposeActions(s, analyze(s, goal), { ...goal, monthlyBudget: 100_000 }, 1)).toEqual([]); // 4900*30 already > 100k
    const capped = proposeActions(s, analyze(s, goal), goal, 1);
    expect(capped[0].action?.after).toEqual({ dailyBudget: 5000 }); // clamped to the org daily cap
  });
});
