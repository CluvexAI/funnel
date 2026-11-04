// meta-ads-actions — every action must change Ads Manager for real. These tests lock
// the Graph call shapes: delete via POST status=DELETED (never DELETE), campaign-level
// bid_strategy, bid_amount gating, budget sharing, paging, cleanup-on-failure, and
// Meta's human-readable errors surfacing to the caller.

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildAdSetClonePayload,
  buildAdSetCreatePayload,
  buildCampaignClonePayload,
  buildCampaignCreatePayload,
  cloneCampaign,
  createCampaign,
  createDataset,
  deleteCampaign,
  getDataset,
  listCampaigns,
  listBusinessDatasets,
  listDatasets,
  MetaAdsError,
  pauseCampaign,
  resumeCampaign,
  updateCampaign,
} from "./meta-ads-actions.mjs";

function stubFetch(responses) {
  /** @type {[input: string | URL | Request, init?: RequestInit][]} */
  const calls = [];
  let i = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input, init) => {
      calls.push([input, init]);
      const r = responses[Math.min(i++, responses.length - 1)];
      return new Response(JSON.stringify(r.body), { status: r.status });
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("deleteCampaign", () => {
  it("deletes via POST status=DELETED — never a DELETE request (rule 1)", async () => {
    const calls = stubFetch([{ status: 200, body: { success: true } }]);
    await deleteCampaign("tok", "120250805204340171");
    expect(calls).toHaveLength(1);
    const [input, init] = calls[0];
    expect(String(input)).toBe("https://graph.facebook.com/v26.0/120250805204340171");
    expect(init?.method).toBe("POST");
    expect(String(init?.body)).toContain("status=DELETED");
  });

  it("surfaces Meta's human-readable error and flags re-auth on 190", async () => {
    stubFetch([
      {
        status: 400,
        body: { error: { message: "Invalid parameter", error_user_msg: "You can't delete this campaign.", code: 190, error_subcode: 463 } },
      },
    ]);
    const err = await deleteCampaign("tok", "1").catch((e) => e);
    expect(err).toBeInstanceOf(MetaAdsError);
    expect(err.message).toBe("You can't delete this campaign.");
    expect(err.reauthRequired).toBe(true);
    expect(err.code).toBe(190);
  });
});

describe("status + update", () => {
  it("pause/resume POST the status to the campaign node", async () => {
    const calls = stubFetch([{ status: 200, body: { success: true } }]);
    await pauseCampaign("tok", "123");
    await resumeCampaign("tok", "123");
    expect(String(calls[0][0])).toContain("/123");
    expect(String(calls[0][1]?.body)).toContain("status=PAUSED");
    expect(String(calls[1][1]?.body)).toContain("status=ACTIVE");
  });

  it("update sends name and the budget in Meta minor units (×100)", async () => {
    const calls = stubFetch([{ status: 200, body: { success: true } }]);
    await updateCampaign("tok", "123", { name: "Renamed", dailyBudget: 600 });
    const body = String(calls[0][1]?.body);
    expect(body).toContain("name=Renamed");
    expect(body).toContain("daily_budget=60000");
  });

  it("an empty patch calls nothing (and claims nothing)", async () => {
    const calls = stubFetch([{ status: 200, body: { success: true } }]);
    expect(await updateCampaign("tok", "123", {})).toBeNull();
    expect(calls).toHaveLength(0);
  });
});

describe("create payloads (rules 2–4)", () => {
  it("campaign create is PAUSED and states campaign-level bidding", () => {
    const p = buildCampaignCreatePayload({ name: "X", objective: "OUTCOME_SALES", dailyBudget: 500 });
    expect(p.status).toBe("PAUSED");
    expect(p.bid_strategy).toBe("LOWEST_COST_WITHOUT_CAP");
    expect(p.daily_budget).toBe(50000);
    expect(p.is_adset_budget_sharing_enabled).toBeUndefined();
  });

  it("a budget-less campaign declares ad-set budget sharing (rule 4)", () => {
    const p = buildCampaignCreatePayload({ name: "X" });
    expect(p.is_adset_budget_sharing_enabled).toBe("true");
    expect(p.daily_budget).toBeUndefined();
  });

  it("ad sets carry their budget and never bid fields (rule 3)", () => {
    const p = buildAdSetCreatePayload({ name: "X", dailyBudget: 500, pixelId: "px1", customEventType: "LEAD" }, "c1");
    expect(p.campaign_id).toBe("c1");
    expect(p.status).toBe("PAUSED");
    expect(p.daily_budget).toBe(50000);
    expect(p.optimization_goal).toBe("OFFSITE_CONVERSIONS");
    expect(p.promoted_object).toEqual({ pixel_id: "px1", custom_event_type: "LEAD" });
    expect(p.bid_amount).toBeUndefined();
    expect(p.bid_strategy).toBeUndefined();
  });
});

describe("clone payloads (rules 2–3)", () => {
  it("copies the campaign-level bid_strategy, defaulting to auto-bid", () => {
    const src = { name: "23rd Sept", objective: "OUTCOME_SALES", daily_budget: "60000", bid_strategy: "LOWEST_COST_WITHOUT_CAP" };
    expect(buildCampaignClonePayload(src).bid_strategy).toBe("LOWEST_COST_WITHOUT_CAP");
    expect(buildCampaignClonePayload({ ...src, bid_strategy: undefined }).bid_strategy).toBe("LOWEST_COST_WITHOUT_CAP");
  });

  it("carries bid_amount to ad sets only under bid-capping strategies", () => {
    const s = { name: "A", targeting: {}, billing_event: "IMPRESSIONS", optimization_goal: "OFFSITE_CONVERSIONS", bid_amount: "500" };
    for (const strategy of ["LOWEST_COST_WITH_BID_CAP", "TARGET_COST", "COST_CAP"]) {
      expect(buildAdSetClonePayload(s, "c1", strategy).bid_amount).toBe("500");
    }
    expect(buildAdSetClonePayload(s, "c1", "LOWEST_COST_WITHOUT_CAP").bid_amount).toBeUndefined();
    expect(buildAdSetClonePayload({ ...s, bid_amount: "0" }, "c1", "LOWEST_COST_WITH_BID_CAP").bid_amount).toBeUndefined();
  });

  it("never sends ad-set-level bid_strategy (ignored on v26.0)", () => {
    const p = buildAdSetClonePayload({ name: "A", bid_strategy: "TARGET_COST", bid_amount: "5" }, "c1", "TARGET_COST");
    expect(p.bid_strategy).toBeUndefined();
  });
});

describe("listCampaigns (rule 5)", () => {
  it("follows paging, dedupes, and maps budgets to whole currency", async () => {
    stubFetch([
      {
        status: 200,
        body: {
          data: [
            { id: "1", name: "A", status: "ACTIVE", daily_budget: "60000", created_time: 1700000000, updated_time: 1700000100 },
            { id: "2", name: "B", status: "PAUSED" },
          ],
          paging: { next: "x", cursors: { after: "c1" } },
        },
      },
      {
        status: 200,
        body: { data: [{ id: "2", name: "B", status: "PAUSED" }, { id: "3", name: "C" }], paging: { cursors: { after: "c2" } } },
      },
    ]);
    const out = await listCampaigns("tok", "act_123");
    expect(out.map((c) => c.id)).toEqual(["1", "2", "3"]);
    expect(out[0].dailyBudget).toBe(600);
    expect(out[0].createdAt).toBe(1700000000000);
    expect(out[0].updatedAt).toBe(1700000100000);
    expect(out[2].dailyBudget).toBeNull();
  });
});

describe("createCampaign", () => {
  it("creates campaign → ad set → creative → ad, all PAUSED, and returns the ids", async () => {
    const calls = stubFetch([
      { status: 200, body: { id: "camp1" } },
      { status: 200, body: { id: "as1" } },
      { status: 200, body: { id: "cr1" } },
      { status: 200, body: { id: "ad1" } },
    ]);
    const ids = await createCampaign("tok", "act_123", {
      name: "Launch",
      objective: "OUTCOME_LEADS",
      dailyBudget: 500,
      destinationUrl: "https://example.com",
      headline: "H",
      primaryText: "T",
    });
    expect(ids).toEqual({ campaignId: "camp1", adSetId: "as1", creativeId: "cr1", adId: "ad1" });
    expect(calls.map((c) => String(c[0])).every((u) => u.includes("/act_123/"))).toBe(true);
    // every delivery object is created PAUSED (the creative has no status field)
    for (const i of [0, 1, 3]) {
      expect(String(calls[i][1]?.body)).toContain("status=PAUSED");
    }
    expect(String(calls[0][1]?.body)).toContain("bid_strategy=LOWEST_COST_WITHOUT_CAP");
    expect(String(calls[1][1]?.body)).toContain("daily_budget=50000");
  });

  it("deletes the partial campaign when a later step fails", async () => {
    const calls = stubFetch([
      { status: 200, body: { id: "camp1" } },
      { status: 400, body: { error: { message: "boom", error_user_msg: "Ad set rejected" } } },
      { status: 200, body: { success: true } }, // cleanup delete
    ]);
    const err = await createCampaign("tok", "act_123", { name: "X", destinationUrl: "https://e.com", headline: "H", primaryText: "T" }).catch((e) => e);
    expect(err.message).toBe("Ad set rejected");
    // last call = the cleanup delete of the partial campaign
    expect(String(calls[2][0])).toContain("/camp1");
    expect(String(calls[2][1]?.body)).toContain("status=DELETED");
  });
});

describe("cloneCampaign", () => {
  it("clones campaign + ad sets + ads and never leaves a partial copy behind", async () => {
    const calls = stubFetch([
      { status: 200, body: { name: "23rd Sept", objective: "OUTCOME_SALES", daily_budget: "60000", bid_strategy: "LOWEST_COST_WITHOUT_CAP" } },
      { status: 200, body: { id: "copy1" } },
      { status: 200, body: { data: [{ id: "as-src", name: "AS", targeting: {}, billing_event: "IMPRESSIONS", optimization_goal: "OFFSITE_CONVERSIONS", promoted_object: { pixel_id: "p" } }] } },
      { status: 200, body: { id: "as-new" } },
      { status: 200, body: { data: [{ id: "ad-src", name: "AD", adset_id: "as-src", creative: { id: "cr-1" } }] } },
      { status: 200, body: { id: "ad-new" } },
    ]);
    const r = await cloneCampaign("tok", "act_123", "src1");
    expect(r).toEqual({ campaignId: "copy1", adSetCount: 1, adCount: 1 });
    expect(String(calls[1][1]?.body)).toContain("bid_strategy=LOWEST_COST_WITHOUT_CAP");
    expect(String(calls[1][1]?.body)).toContain("name=23rd+Sept+%28copy%29");
    expect(String(calls[3][1]?.body)).toContain("campaign_id=copy1");
    expect(String(calls[5][1]?.body)).toContain("creative=%7B%22creative_id%22%3A%22cr-1%22%7D");
  });

  it("cleans up the partial copy when an ad set fails (and rethrows Meta's error)", async () => {
    const calls = stubFetch([
      { status: 200, body: { name: "Src", objective: "OUTCOME_SALES", daily_budget: "60000" } },
      { status: 200, body: { id: "copy1" } },
      { status: 200, body: { data: [{ id: "as-src", name: "AS", targeting: {} }] } },
      { status: 400, body: { error: { message: "Invalid parameter", error_user_msg: "Bid amount required" } } },
      { status: 200, body: { success: true } }, // cleanup delete
    ]);
    const err = await cloneCampaign("tok", "act_123", "src1").catch((e) => e);
    expect(err.message).toBe("Bid amount required");
    expect(String(calls[4][0])).toContain("/copy1");
    expect(String(calls[4][1]?.body)).toContain("status=DELETED");
  });
});

describe("datasets (Meta Pixel)", () => {
  it("createDataset POSTs to the adspixels edge and returns id + name", async () => {
    const calls = stubFetch([{ status: 200, body: { id: "1738184730779934" } }]);
    const d = await createDataset("tok", "act_123", "Sales Campaign 27-10-26");
    expect(d).toEqual({ id: "1738184730779934", name: "Sales Campaign 27-10-26" });
    expect(String(calls[0][0])).toBe("https://graph.facebook.com/v26.0/act_123/adspixels");
    expect(String(calls[0][1]?.body)).toContain("name=Sales+Campaign+27-10-26");
  });

  it("createDataset rejects an empty name without calling Meta", async () => {
    const calls = stubFetch([{ status: 200, body: {} }]);
    await expect(createDataset("tok", "act_123", "   ")).rejects.toThrow(/name is required/i);
    expect(calls).toHaveLength(0);
  });

  it("listDatasets maps name/id/code/created and follows paging", async () => {
    stubFetch([
      {
        status: 200,
        body: {
          data: [{ id: "1", name: "A", creation_time: 1700000000, last_fired_time: 1700000100 }],
          paging: { next: "x", cursors: { after: "c1" } },
        },
      },
      { status: 200, body: { data: [{ id: "2", name: "B", code: "<script>fbq('init','2')</script>" }] } },
    ]);
    const out = await listDatasets("tok", "act_123", { includeCode: true });
    expect(out.map((d) => d.id)).toEqual(["1", "2"]);
    expect(out[0]).toEqual({ id: "1", name: "A", code: null, createdAt: 1700000000000, lastFiredAt: 1700000100000 });
    expect(out[1].code).toContain("fbq('init','2')");
  });

  it("getDataset fetches the node with its pixel code (the 'Copy code' snippet)", async () => {
    const calls = stubFetch([{ status: 200, body: { id: "9", name: "N", code: "fbq('init', '9')" } }]);
    const d = await getDataset("tok", "9");
    expect(d).toEqual({ id: "9", name: "N", code: "fbq('init', '9')", createdAt: null, lastFiredAt: null });
    const url = decodeURIComponent(String(calls[0][0]));
    expect(url).toContain("/v26.0/9?");
    expect(url).toContain("fields=id,name,code");
  });

  it("listBusinessDatasets reads the business portfolio list", async () => {
    const calls = stubFetch([{ status: 200, body: { data: [{ id: "1", name: "Funnel A", creation_time: 1700000000 }] } }]);
    const out = await listBusinessDatasets("tok", "1024342030753199");
    expect(out).toEqual([{ id: "1", name: "Funnel A", code: null, createdAt: 1700000000000, lastFiredAt: null }]);
    expect(String(calls[0][0])).toContain("/1024342030753199/owned_pixels");
  });

  it("surfaces Meta's #6200 one-dataset-per-account rule on create", async () => {
    stubFetch([{ status: 400, body: { error: { message: "(#6200) A pixel already exists for this account", code: 6200 } } }]);
    const err = await createDataset("tok", "act_123", "Dup").catch((e) => e);
    expect(err).toBeInstanceOf(MetaAdsError);
    expect(err.message).toContain("already exists");
    expect(err.code).toBe(6200);
  });
});
