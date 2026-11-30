// Google Ads launch writes — the "Launch + conversion action" flow. The
// conversion action is created exactly as the product spec's "Create a new
// conversion" dialog (name "campaign conversion <ts>", source Converted lead,
// Many per click, same value 1, 90-day click-through window), then the search
// campaign structure. Calls are verified against the routed <resource>:mutate
// shapes; nothing hits the network.

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ageRangeBuckets,
  conversionActionSpec,
  createGoogleLaunch,
  defaultConversionName,
  type GoogleLaunchSpec,
} from "../ads-write";

afterEach(() => {
  vi.unstubAllGlobals();
});

interface RecordedCall {
  url: string;
  body: Record<string, unknown>;
}

function stubAds() {
  const calls: RecordedCall[] = [];
  const names: Record<string, string> = {
    conversionActions: "customers/1234567890/conversionActions/111",
    campaignBudgets: "customers/1234567890/campaignBudgets/222",
    campaigns: "customers/1234567890/campaigns/333",
    campaignCriteria: "customers/1234567890/campaignCriteria/444",
    adGroups: "customers/1234567890/adGroups/555",
    adGroupCriteria: "customers/1234567890/adGroupCriteria/666",
    adGroupAds: "customers/1234567890/adGroupAds/777",
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
      const u = String(url);
      const body = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>;
      calls.push({ url: u, body });
      if (u.includes("googleAds:search")) {
        // Geo lookup: resolve only "Kolkata".
        const results = String(body.query ?? "").includes("Kolkata")
          ? [{ geoTargetConstant: { resourceName: "geoTargetConstants/1207" } }]
          : [];
        return new Response(JSON.stringify({ results }), { status: 200 });
      }
      const key = Object.keys(names).find((k) => u.includes(`/${k}:mutate`)) ?? "campaigns";
      return new Response(JSON.stringify({ results: [{ resourceName: names[key] }] }), { status: 200 });
    }),
  );
  return calls;
}

const spec = (over: Partial<GoogleLaunchSpec> = {}): GoogleLaunchSpec => ({
  customerId: "1234567890",
  campaignName: "meta_leads_kolkata_20261028",
  dailyBudget: 500,
  destinationUrl: "https://cluvex.com/strategy-call",
  headlines: ["Grow your business with Cluvex", "Book a free strategy call", "Marketing systems that work"],
  descriptions: ["Free 30-minute consultation", "No lock-in contracts"],
  locations: ["Kolkata, West Bengal"],
  ageRange: [25, 25],
  keywords: [{ text: "lead generation services", matchType: "phrase" }],
  status: "PAUSED",
  ...over,
});

const createsOf = (calls: RecordedCall[], resource: string) =>
  calls
    .filter((c) => c.url.includes(`/${resource}:mutate`))
    .map((c) => (c.body.operations as { create: Record<string, unknown> }[])[0].create);

describe("conversion action — the spec's Create a new conversion dialog", () => {
  it("matches the dialog defaults (Converted lead, Many per click, value 1, 90-day window)", () => {
    expect(conversionActionSpec("campaign conversion 28/10/2026, 18:40:17", 1)).toEqual({
      name: "campaign conversion 28/10/2026, 18:40:17",
      category: "CONVERTED_LEAD",
      type: "WEBPAGE",
      status: "ENABLED",
      countingType: "MANY_PER_CLICK",
      clickThroughLookbackWindowDays: "90",
      valueSettings: { alwaysUseDefaultValue: true, defaultValue: 1 },
    });
  });

  it("auto-names conversions like the dialog", () => {
    const now = new Date(2026, 9, 28, 18, 40, 17).getTime();
    expect(defaultConversionName(now)).toBe("campaign conversion 28/10/2026, 18:40:17");
  });
});

describe("createGoogleLaunch", () => {
  it("creates conversion action first, then budget → campaign → ad group → keywords → ad", async () => {
    const calls = stubAds();
    const created = await createGoogleLaunch("tok", spec(), new Date(2026, 9, 28).getTime());
    expect(created.conversionAction).toContain("conversionActions/111");
    expect(created.campaign).toContain("campaigns/333");
    expect(created.ad).toContain("adGroupAds/777");

    const order = calls
      .filter((c) => c.url.includes(":mutate"))
      .map((c) => Object.keys({ conversionActions: 1, campaignBudgets: 1, campaigns: 1, campaignCriteria: 1, adGroups: 1, adGroupCriteria: 1, adGroupAds: 1 }).find((k) => c.url.includes(`/${k}:mutate`)));
    expect(order[0]).toBe("conversionActions");
    expect(order[1]).toBe("campaignBudgets");
    expect(order[2]).toBe("campaigns");
    expect(order[order.length - 1]).toBe("adGroupAds");
  });

  it("sends the daily budget in micros and keeps the campaign paused by default", async () => {
    const calls = stubAds();
    await createGoogleLaunch("tok", spec(), 0);
    expect(createsOf(calls, "campaignBudgets")[0]).toMatchObject({ amountMicros: "500000000" });
    const campaign = createsOf(calls, "campaigns")[0] as Record<string, unknown>;
    expect(campaign).toMatchObject({
      name: "meta_leads_kolkata_20261028",
      advertisingChannelType: "SEARCH",
      status: "PAUSED",
      manualCpc: { enhancedCpcEnabled: false },
    });
    // bidding_strategy_type is output-only — sending it trips a VALIDATION_ERROR
    expect(campaign).not.toHaveProperty("biddingStrategyType");
    // an explicit active launch is the only way to enable delivery
    const calls2 = stubAds();
    await createGoogleLaunch("tok", spec({ status: "ENABLED" }), 0);
    expect(createsOf(calls2, "campaigns")[0]).toMatchObject({ status: "ENABLED" });
  });

  it("maps keyword match types and resolves geo targeting by name", async () => {
    const calls = stubAds();
    const created = await createGoogleLaunch(
      "tok",
      spec({
        keywords: [
          { text: "lead generation services", matchType: "phrase" },
          { text: "digital marketing agency near me", matchType: "exact" },
        ],
        locations: ["Kolkata, West Bengal", "Nowhere"],
        ageRange: [25, 25],
      }),
      0,
    );
    expect(createsOf(calls, "adGroupCriteria")).toMatchObject([
      { keyword: { text: "lead generation services", matchType: "PHRASE" } },
      { keyword: { text: "digital marketing agency near me", matchType: "EXACT" } },
    ]);
    expect(createsOf(calls, "campaignCriteria")).toMatchObject([
      { locationInfo: { geoTargetConstant: "geoTargetConstants/1207" } },
      { ageRange: { type: "AGE_RANGE_25_34" } },
    ]);
    expect(created.warnings.some((w) => w.includes("Nowhere"))).toBe(true);
  });

  it("pads the responsive search ad to Google's minimums with a warning", async () => {
    const calls = stubAds();
    const created = await createGoogleLaunch(
      "tok",
      spec({ headlines: ["One headline"], descriptions: ["One description"] }),
      0,
    );
    const ad = createsOf(calls, "adGroupAds")[0] as {
      ad: { responsiveSearchAd: { headlines: unknown[]; descriptions: unknown[] } };
    };
    expect(ad.ad.responsiveSearchAd.headlines).toHaveLength(3);
    expect(ad.ad.responsiveSearchAd.descriptions).toHaveLength(2);
    expect(created.warnings.filter((w) => w.includes("minimum"))).toHaveLength(2);
  });

  it("retries writes with login-customer-id when access is manager-mediated", async () => {
    const calls: { init: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string | URL | Request, init: RequestInit = {}) => {
        calls.push({ init });
        const headers = (init.headers ?? {}) as Record<string, string>;
        if (!headers["login-customer-id"]) {
          return new Response(
            JSON.stringify({ error: { code: 403, message: "The caller does not have permission.", status: "PERMISSION_DENIED" } }),
            { status: 403 },
          );
        }
        return new Response(JSON.stringify({ results: [{ resourceName: "customers/1234567890/campaigns/333" }] }), { status: 200 });
      }),
    );
    const created = await createGoogleLaunch("tok", spec(), 0, ["9999999999"]);
    expect(created.campaign).toContain("campaigns/333");
    const retried = calls.filter(
      (c) => ((c.init.headers ?? {}) as Record<string, string>)["login-customer-id"] === "9999999999",
    );
    expect(retried.length).toBeGreaterThan(0);
  });
});

describe("ageRangeBuckets", () => {
  it("covers the buckets overlapping the plan's age range", () => {
    expect(ageRangeBuckets(25, 55)).toEqual([
      "AGE_RANGE_25_34",
      "AGE_RANGE_35_44",
      "AGE_RANGE_45_54",
      "AGE_RANGE_55_64",
    ]);
    expect(ageRangeBuckets(65, 65)).toEqual(["AGE_RANGE_65_UP"]);
  });
});
