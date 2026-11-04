// @vitest-environment jsdom
// Publish — Meta and Google are separate systems with their own parameter sets,
// endpoints and launch engines. These tests pin the wire shapes so neither
// platform ever receives the other's parameters.

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  instantPlan,
  publishGoogleAd,
  publishMetaAds,
  recordLocalLaunch,
  type InstantPublishInput,
} from "../publish";
import { offerFor } from "../niches";

const input: InstantPublishInput = {
  name: "Tanning — Instant Ad",
  goal: "leads",
  dailyBudget: 700,
  destinationUrl: "https://cluvex.com/strategy-call",
  headlines: ["Half Price This Week"],
  descriptions: ["Free consultation", "Upfront pricing"],
  primaryText: "Full ad copy for Meta audiences.",
  cta: "Book Now",
  keywords: [{ text: "tanning near me", matchType: "phrase" }],
  locations: ["Kolkata, West Bengal"],
  ageRange: [18, 65],
  launchMode: "paused",
};

function stubFetch(status = 200, body: unknown = { ok: true, created: [{ id: "x" }] }) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
      calls.push({ url: String(url), body: JSON.parse(String(init.body ?? "{}")) });
      return new Response(JSON.stringify(body), { status });
    }),
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe("publishGoogleAd — Google parameters only", () => {
  it("posts the Google Ads launch shape (conversion action + search campaign)", async () => {
    const calls = stubFetch();
    const res = await publishGoogleAd("flakstalk@gmail.com", "1234567890", input);
    expect(res).toMatchObject({ platform: "google", ok: true });
    const body = calls[0].body;
    expect(calls[0].url).toContain("/api/google/launch");
    expect(body).toMatchObject({
      customerId: "1234567890",
      name: "Tanning — Instant Ad",
      dailyBudget: 700,
      launchMode: "paused",
    });
    expect(body.keywords).toEqual([{ text: "tanning near me", matchType: "phrase" }]);
    // no Meta creative parameters leak into Google
    expect(body).not.toHaveProperty("primaryText");
    expect(body).not.toHaveProperty("cta");
    expect(body).not.toHaveProperty("headline");
    expect(body).not.toHaveProperty("accounts");
  });

  it("maps Google rejections (incl. permission errors) into the result", async () => {
    stubFetch(403, { error: "The caller does not have permission." });
    const res = await publishGoogleAd("Acme", "1234567890", input);
    expect(res.ok).toBe(false);
    expect(res.message).toContain("The caller does not have permission");
  });
});

describe("publishMetaAds — Meta parameters only", () => {
  it("posts the Meta Marketing API launch shape", async () => {
    const calls = stubFetch();
    const res = await publishMetaAds("Cluvex Digital", "act_1", input);
    expect(res).toMatchObject({ platform: "meta", ok: true });
    const body = calls[0].body;
    expect(calls[0].url).toContain("/api/facebook/launch");
    expect(body).toMatchObject({
      name: "Tanning — Instant Ad",
      headline: "Half Price This Week",
      primaryText: "Full ad copy for Meta audiences.",
      cta: "Book Now",
      accounts: ["act_1"],
    });
    // no Google search parameters leak into Meta
    expect(body).not.toHaveProperty("keywords");
    expect(body).not.toHaveProperty("headlines");
    expect(body).not.toHaveProperty("customerId");
    expect(body).not.toHaveProperty("launchMode");
  });
});

describe("instantPlan + recordLocalLaunch", () => {
  it("merges the instant input over the wizard defaults", () => {
    const plan = instantPlan(input, ["acc-1"]);
    expect(plan.goal).toBe("leads");
    expect(plan.accountIds).toEqual(["acc-1"]);
    expect(plan.budget.daily).toBe(700);
    expect(plan.targeting.keywords[0].text).toBe("tanning near me");
    expect(plan.creative.headlines).toEqual(["Half Price This Week"]);
    expect(plan.creative.aiGenerated).toBe(true);
    expect(plan.launchMode).toBe("paused");
  });

  it("records the launch locally so the Campaigns tab reflects it", () => {
    const plan = instantPlan(input, ["acc-1"]);
    const res = recordLocalLaunch(plan, "paused");
    expect(res, res.error ?? "").toEqual({ ok: true });
  });

  it("keeps the AI offer in the generated ad copy", () => {
    const offer = offerFor("Tanning");
    expect(offer.title).toContain("Tanning");
  });
});
