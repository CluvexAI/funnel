// Marketing API launch adapter tests — request validation (untrusted client input),
// safe-by-default payloads (everything created PAUSED) and budget unit conversion.

import { describe, expect, it } from "vitest";
import {
  buildAdPayload,
  buildAdSetPayload,
  buildCampaignPayload,
  buildCreativePayload,
  buildSpecs,
  sanitizeLaunchRequest,
} from "../ads";

const validBody = {
  name: "Kolkata leads — free strategy call",
  goal: "leads",
  dailyBudget: 500,
  destinationUrl: "https://cluvex.com/strategy-call",
  headline: "Grow your business with Cluvex",
  primaryText: "Cluvex builds marketing systems that bring qualified enquiries every week.",
  cta: "Learn more",
  locations: ["Kolkata, West Bengal"],
  ageRange: [25, 55],
  accounts: ["act_123"],
};

describe("sanitizeLaunchRequest", () => {
  it("accepts a well-formed request and strips unknown account ids", () => {
    const result = sanitizeLaunchRequest({ ...validBody, accounts: ["act_123", "DROP TABLE", 42] });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.request.accounts).toEqual(["act_123"]);
  });

  it("rejects missing or oversized fields", () => {
    expect(sanitizeLaunchRequest(null).ok).toBe(false);
    expect(sanitizeLaunchRequest({ ...validBody, name: "" }).ok).toBe(false);
    expect(sanitizeLaunchRequest({ ...validBody, name: "x".repeat(201) }).ok).toBe(false);
    expect(sanitizeLaunchRequest({ ...validBody, headline: "" }).ok).toBe(false);
    expect(sanitizeLaunchRequest({ ...validBody, primaryText: "" }).ok).toBe(false);
    expect(sanitizeLaunchRequest({ ...validBody, goal: "world_domination" }).ok).toBe(false);
  });

  it("rejects invalid budgets and non-https destinations", () => {
    expect(sanitizeLaunchRequest({ ...validBody, dailyBudget: 0 }).ok).toBe(false);
    expect(sanitizeLaunchRequest({ ...validBody, dailyBudget: -5 }).ok).toBe(false);
    expect(sanitizeLaunchRequest({ ...validBody, dailyBudget: 99999 }).ok).toBe(false);
    expect(sanitizeLaunchRequest({ ...validBody, destinationUrl: "http://insecure.example" }).ok).toBe(false);
    expect(sanitizeLaunchRequest({ ...validBody, destinationUrl: "javascript:alert(1)" }).ok).toBe(false);
  });
});

describe("payload builders", () => {
  const request = (() => {
    const r = sanitizeLaunchRequest(validBody);
    if (!r.ok) throw new Error("fixture invalid");
    return r.request;
  })();
  const spec = buildSpecs(request, ["act_123"])[0];

  it("converts whole-currency budget to minor units", () => {
    expect(spec.dailyBudgetMinor).toBe(50000);
  });

  it("maps goals to outcome objectives", () => {
    expect(buildCampaignPayload(spec).objective).toBe("OUTCOME_LEADS");
    const sales = buildSpecs({ ...request, goal: "sales" }, ["act_123"])[0];
    expect(buildCampaignPayload(sales).objective).toBe("OUTCOME_SALES");
  });

  it("creates every object PAUSED (safe-by-default, plan §5.2)", () => {
    expect(buildCampaignPayload(spec).status).toBe("PAUSED");
    expect(buildAdSetPayload(spec, "cid-1").status).toBe("PAUSED");
    expect(buildAdPayload(spec, "asid-1", "cr-1").status).toBe("PAUSED");
  });

  it("states campaign-level bidding and ad-set budget sharing (v26.0 create rules)", () => {
    // Without bid_strategy Meta defaults the campaign to a bid-requiring strategy and
    // rejects its ad sets ("Bid amount required"); a campaign without its own budget
    // must declare is_adset_budget_sharing_enabled.
    const campaign = buildCampaignPayload(spec);
    expect(campaign.bid_strategy).toBe("LOWEST_COST_WITHOUT_CAP");
    expect(campaign.is_adset_budget_sharing_enabled).toBe("true");
    expect(campaign.daily_budget).toBeUndefined();
  });

  it("wires campaign → ad set → creative → ad together", () => {
    const adSet = buildAdSetPayload(spec, "cid-1");
    expect(adSet.campaign_id).toBe("cid-1");
    const creative = buildCreativePayload(spec);
    expect(JSON.stringify(creative)).toContain(request.destinationUrl);
    const ad = buildAdPayload(spec, "asid-1", "cr-1");
    expect(ad.adset_id).toBe("asid-1");
    expect(ad.creative).toContain("cr-1");
  });

  it("clamps age targeting into platform limits", () => {
    const weird = buildSpecs({ ...request, ageRange: [5, 99] as [number, number] }, ["act_123"])[0];
    const targeting = weird.targeting as { age_min: number; age_max: number };
    expect(targeting.age_min).toBe(13);
    expect(targeting.age_max).toBe(65);
  });
});
