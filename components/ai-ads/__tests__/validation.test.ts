// Launch pre-flight tests (plan §5.3 LC-2 validate, LC-4 approvals, §5.1 estimates).

import { describe, expect, it } from "vitest";
import { diffVsDefaults, estimateResults, needsApproval, validatePlan } from "../validation";
import { PRESETS, defaultPlan } from "../catalog";
import type { AdAccount, CampaignPlan } from "../types";

const account = (over: Partial<AdAccount> = {}): AdAccount => ({
  id: "acc-1",
  connectionId: "conn-1",
  platform: "meta",
  externalId: "act_1",
  name: "Test account",
  currency: "INR",
  timezone: "Asia/Kolkata",
  status: "active",
  billingOk: true,
  spendCap: 50000,
  capabilities: [],
  lastSyncAt: null,
  ...over,
});

const planWith = (over: Partial<CampaignPlan> = {}): CampaignPlan => ({ ...defaultPlan(), ...over });
const ctx = { accounts: [account()], dailyCap: 5000, maxBudgetChangePct: 20 };

describe("validatePlan", () => {
  it("passes a well-formed default plan", () => {
    const issues = validatePlan(planWith({ accountIds: ["acc-1"] }), ctx);
    expect(issues.filter((i) => i.level === "error")).toHaveLength(0);
  });

  it("errors when no account is selected for a platform", () => {
    const issues = validatePlan(planWith({ accountIds: [] }), ctx);
    expect(issues.some((i) => i.field === "accountIds" && i.level === "error")).toBe(true);
  });

  it("errors when the daily budget exceeds the guardrail cap", () => {
    const issues = validatePlan(
      planWith({ accountIds: ["acc-1"], budget: { ...defaultPlan().budget, daily: 9000 } }),
      ctx,
    );
    expect(issues.some((i) => i.field === "budget.daily" && i.message.includes("guardrail"))).toBe(true);
  });

  it("errors on an end date before the start date", () => {
    const plan = planWith({ accountIds: ["acc-1"] });
    plan.budget = { ...plan.budget, startAt: Date.now(), endAt: Date.now() - 86_400_000 };
    expect(validatePlan(plan, ctx).some((i) => i.field === "budget.endAt")).toBe(true);
  });

  it("errors on billing problems and warns on tiny budgets", () => {
    const issues = validatePlan(planWith({ accountIds: ["acc-1"] }), {
      ...ctx,
      accounts: [account({ billingOk: false })],
    });
    expect(issues.some((i) => i.message.includes("Billing"))).toBe(true);
    const tiny = validatePlan(
      planWith({ accountIds: ["acc-1"], budget: { ...defaultPlan().budget, daily: 50 } }),
      ctx,
    );
    expect(tiny.some((i) => i.field === "budget.daily" && i.level === "warning")).toBe(true);
  });

  it("requires keywords for Google Search and checks headline limits", () => {
    const plan = planWith({ platforms: ["google"], accountIds: ["acc-2"] });
    plan.targeting = { ...plan.targeting, keywords: [] };
    plan.creative = { ...plan.creative, headlines: ["Short", "A headline that is way over thirty characters"] };
    const issues = validatePlan(plan, {
      ...ctx,
      accounts: [account({ id: "acc-2", platform: "google", capabilities: ["keywords"] })],
    });
    expect(issues.some((i) => i.field === "targeting.keywords")).toBe(true);
    expect(issues.some((i) => i.field === "creative.headlines")).toBe(true);
  });
});

describe("estimateResults", () => {
  it("returns ordered, non-negative ranges", () => {
    const est = estimateResults(planWith({ accountIds: ["acc-1"] }));
    expect(est.reach[0]).toBeLessThanOrEqual(est.reach[1]);
    expect(est.leadsPerDay[0]).toBeLessThanOrEqual(est.leadsPerDay[1]);
    expect(est.cpl[0]).toBeGreaterThan(0);
    expect(est.monthlySpend).toBe(500 * 30);
  });

  it("scales with budget", () => {
    const small = estimateResults(planWith());
    const big = estimateResults(planWith({ budget: { ...defaultPlan().budget, daily: 2000 } }));
    expect(big.impressionsPerDay[0]).toBeGreaterThan(small.impressionsPerDay[0]);
  });

  it("varies with the platform mix (Google trades volume for intent)", () => {
    const meta = estimateResults(planWith({ accountIds: ["acc-1"], platforms: ["meta"] }));
    const google = estimateResults(planWith({ accountIds: ["acc-1"], platforms: ["google"] }));
    expect(google.impressionsPerDay[1]).toBeLessThan(meta.impressionsPerDay[1]);
    expect(google.leadsPerDay[0]).toBeGreaterThan(meta.leadsPerDay[0]);
  });

  it("varies with targeting breadth — broader buys volume at a weaker rate", () => {
    const base = defaultPlan().targeting;
    const narrow = estimateResults(
      planWith({
        accountIds: ["acc-1"],
        targeting: { ...base, locations: ["Kolkata, West Bengal"], ageRange: [30, 35], interests: [], languages: ["English"] },
      }),
    );
    const wide = estimateResults(
      planWith({
        accountIds: ["acc-1"],
        targeting: {
          ...base,
          locations: ["Kolkata", "Delhi", "Mumbai", "Chennai", "Pune"],
          ageRange: [18, 65],
          interests: ["a", "b", "c", "d", "e"],
          languages: ["English", "Hindi", "Bengali"],
        },
      }),
    );
    expect(wide.impressionsPerDay[0]).toBeGreaterThan(narrow.impressionsPerDay[0]);
    expect(narrow.cpl[0]).toBeLessThan(wide.cpl[0]);
    expect(narrow.leadsPerDay[1]).toBeGreaterThanOrEqual(wide.leadsPerDay[1]);
  });

  it("instant forms estimate more conversions than an off-platform URL", () => {
    const url = estimateResults(
      planWith({ accountIds: ["acc-1"], destination: { ...defaultPlan().destination, kind: "url", url: "https://cluvex.com" } }),
    );
    const form = estimateResults(
      planWith({ accountIds: ["acc-1"], destination: { ...defaultPlan().destination, kind: "instant_form" } }),
    );
    expect(form.leadsPerDay[0]).toBeGreaterThan(url.leadsPerDay[0]);
  });

  it("business-hours scheduling estimates a better CPL than always-on", () => {
    const always = estimateResults(
      planWith({ accountIds: ["acc-1"], budget: { ...defaultPlan().budget, schedule: "always" } }),
    );
    const biz = estimateResults(
      planWith({ accountIds: ["acc-1"], budget: { ...defaultPlan().budget, schedule: "business_hours" } }),
    );
    expect(biz.cpl[0]).toBeLessThan(always.cpl[0]);
    expect(biz.impressionsPerDay[0]).toBeLessThan(always.impressionsPerDay[0]);
  });

  it("extra ad accounts lift delivery without multiplying it", () => {
    const one = estimateResults(planWith({ accountIds: ["acc-1"] }));
    const three = estimateResults(planWith({ accountIds: ["acc-1", "acc-2", "acc-3"] }));
    expect(three.impressionsPerDay[0]).toBeGreaterThan(one.impressionsPerDay[0]);
    expect(three.impressionsPerDay[0]).toBeLessThan(one.impressionsPerDay[0] * 3);
  });
});

describe("needsApproval", () => {
  it("requires approval for first launch on an account", () => {
    const check = needsApproval(planWith(), { firstLaunchOnAccount: true, existingCampaignNames: [] });
    expect(check.required).toBe(true);
    expect(check.reasons.some((r) => r.includes("First launch"))).toBe(true);
  });

  it("requires approval for AI creatives and direct-active launches", () => {
    const plan = planWith();
    plan.creative.aiGenerated = true;
    plan.launchMode = "active";
    const check = needsApproval(plan, { firstLaunchOnAccount: false, existingCampaignNames: [] });
    expect(check.required).toBe(true);
    expect(check.reasons.length).toBeGreaterThanOrEqual(2);
  });

  it("requires approval above the budget threshold", () => {
    const plan = planWith({ budget: { ...defaultPlan().budget, daily: 9999 } });
    const check = needsApproval(plan, { firstLaunchOnAccount: false, existingCampaignNames: [] });
    expect(check.reasons.some((r) => r.includes("5,000"))).toBe(true);
  });
});

describe("diffVsDefaults", () => {
  it("reports no changes when the plan equals the preset", () => {
    const preset = PRESETS[0];
    const plan = planWith({
      goal: preset.plan.goal,
      budget: { ...defaultPlan().budget, ...preset.plan.budget },
      launchMode: preset.plan.launchMode,
      targeting: { ...defaultPlan().targeting, ...preset.plan.targeting },
    });
    const diffs = diffVsDefaults(plan, preset);
    expect(diffs).toEqual(["No changes vs preset defaults"]);
  });

  it("lists changed budget and goal", () => {
    const preset = PRESETS[0];
    const plan = planWith({ goal: "sales", budget: { ...defaultPlan().budget, daily: 1234 } });
    const diffs = diffVsDefaults(plan, preset);
    expect(diffs.some((d) => d.includes("Daily budget"))).toBe(true);
    expect(diffs.some((d) => d.includes("Goal"))).toBe(true);
  });
});
