// Campaign mutations on the Marketing API — deletion must use POST {status: DELETED}
// (Meta rejects DELETE on the campaign node with "#100 Invalid parameter"), and Meta's
// human-readable error_user_msg must reach the user instead of the generic message.

import { afterEach, describe, expect, it, vi } from "vitest";
import { buildAdSetClonePayload, buildCampaignClonePayload, deleteMetaCampaign, setMetaCampaignStatus } from "../ads";
import { classifyGraphError } from "../logic";

type FetchCall = [input: string | URL | Request, init?: RequestInit];

function stubFetch(responses: { status: number; body: unknown }[]): FetchCall[] {
  const calls: FetchCall[] = [];
  let i = 0;
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    calls.push([input, init]);
    const r = responses[Math.min(i++, responses.length - 1)];
    return new Response(JSON.stringify(r.body), { status: r.status });
  }));
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("deleteMetaCampaign", () => {
  it("deletes via POST status=DELETED — never a DELETE request", async () => {
    const calls = stubFetch([{ status: 200, body: { success: true } }]);
    await deleteMetaCampaign("tok", "120250805204340171");

    expect(calls).toHaveLength(1);
    const [input, init] = calls[0];
    expect(String(input)).toBe("https://graph.facebook.com/v26.0/120250805204340171");
    expect(init?.method).toBe("POST");
    expect(String(init?.body)).toContain("status=DELETED");
  });

  it("surfaces Meta's error_user_msg when the delete is rejected", async () => {
    stubFetch([
      {
        status: 400,
        body: { error: { message: "Invalid parameter", error_user_msg: "You can't delete this campaign because it has active ads." } },
      },
    ]);
    await expect(deleteMetaCampaign("tok", "120250805204340171")).rejects.toThrow(
      /You can't delete this campaign/,
    );
  });
});

describe("setMetaCampaignStatus", () => {
  it("POSTs the status update to the campaign node", async () => {
    const calls = stubFetch([{ status: 200, body: { success: true } }]);
    await setMetaCampaignStatus("tok", "120251190664790263", "PAUSED");
    const [input, init] = calls[0];
    expect(String(input)).toBe("https://graph.facebook.com/v26.0/120251190664790263");
    expect(init?.method).toBe("POST");
    expect(String(init?.body)).toContain("status=PAUSED");
  });
});

describe("classifyGraphError", () => {
  it("prefers the human-readable error_user_msg over the generic message", () => {
    const info = classifyGraphError(400, {
      error: { message: "Invalid parameter", error_user_msg: "Campaign budget must be positive." },
    });
    expect(info.message).toBe("Campaign budget must be positive.");
  });

  it("falls back to the generic message when no user message exists", () => {
    const info = classifyGraphError(400, { error: { message: "Invalid parameter" } });
    expect(info.message).toBe("Invalid parameter");
  });
});

describe("buildCampaignClonePayload", () => {
  const src = {
    name: "23rd Sept",
    objective: "OUTCOME_SALES",
    special_ad_categories: [],
    daily_budget: "60000",
    bid_strategy: "LOWEST_COST_WITHOUT_CAP",
  };

  it("copies objective and budget, and names the copy", () => {
    const p = buildCampaignClonePayload(src);
    expect(p.name).toBe("23rd Sept (copy)");
    expect(p.objective).toBe("OUTCOME_SALES");
    expect(p.status).toBe("PAUSED");
    expect(p.daily_budget).toBe("60000");
  });

  it("carries the campaign-level bid_strategy (the v26.0 bidding knob)", () => {
    expect(buildCampaignClonePayload(src).bid_strategy).toBe("LOWEST_COST_WITHOUT_CAP");
    // Without it Meta defaults the copy to a bid-requiring strategy and rejects ad sets
    // with "Bid amount required".
    expect(buildCampaignClonePayload({ ...src, bid_strategy: undefined }).bid_strategy).toBe("LOWEST_COST_WITHOUT_CAP");
  });

  it("declares ad-set budget sharing only when the campaign has no budget", () => {
    expect(buildCampaignClonePayload(src).is_adset_budget_sharing_enabled).toBeUndefined();
    expect(buildCampaignClonePayload({ ...src, daily_budget: undefined }).is_adset_budget_sharing_enabled).toBe("true");
  });
});

describe("buildAdSetClonePayload", () => {
  const base = {
    name: "Ad set",
    targeting: { geo_locations: { countries: ["IN"] } },
    billing_event: "IMPRESSIONS",
    optimization_goal: "OFFSITE_CONVERSIONS",
    promoted_object: { pixel_id: "2622955851476967", custom_event_type: "START_TRIAL" },
  };

  it("attaches the target campaign and paused status", () => {
    const p = buildAdSetClonePayload(base, "c9", "LOWEST_COST_WITHOUT_CAP");
    expect(p.campaign_id).toBe("c9");
    expect(p.status).toBe("PAUSED");
    expect(p.promoted_object).toEqual(base.promoted_object);
  });

  it("never sends ad-set-level bid_strategy (ignored on v26.0)", () => {
    const p = buildAdSetClonePayload({ ...base, bid_strategy: "LOWEST_COST_WITH_BID_CAP", bid_amount: "500" }, "c1", "LOWEST_COST_WITH_BID_CAP");
    expect(p.bid_strategy).toBeUndefined();
  });

  it("carries bid_amount only when the campaign strategy is a bid cap/target", () => {
    for (const strategy of ["LOWEST_COST_WITH_BID_CAP", "TARGET_COST", "COST_CAP"]) {
      const p = buildAdSetClonePayload({ ...base, bid_amount: "500" }, "c1", strategy);
      expect(p.bid_amount).toBe("500");
    }
  });

  it("drops bid_amount under auto-bid (Meta rejects it there)", () => {
    const p = buildAdSetClonePayload({ ...base, bid_amount: "500" }, "c1", "LOWEST_COST_WITHOUT_CAP");
    expect(p.bid_amount).toBeUndefined();
    for (const bid_amount of [undefined, null, 0, "0", ""]) {
      expect(buildAdSetClonePayload({ ...base, bid_amount }, "c1", "LOWEST_COST_WITH_BID_CAP").bid_amount).toBeUndefined();
    }
  });

  it("copies ad-set budgets when present", () => {
    const p = buildAdSetClonePayload({ ...base, daily_budget: "30000" }, "c1", "LOWEST_COST_WITHOUT_CAP");
    expect(p.daily_budget).toBe("30000");
    expect(p.lifetime_budget).toBeUndefined();
  });
});
