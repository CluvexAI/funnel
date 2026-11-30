// Store Studio → Google Reviews: the 5-star filter and the review deep-link.
// Google has no API to create reviews, so the only legitimate outcomes are
// (a) reading a listing's reviews and keeping the 5-star ones and (b) opening
// Google's own review dialog — both pure functions tested here.
import { describe, expect, it } from "vitest";
import {
  mapFiveStarReview,
  onlyFiveStars,
  writeReviewUrl,
} from "@/lib/client-portals/google-reviews";
import { applySettingsPatch } from "@/lib/client-portals/workspace";
import type { PortalSettings } from "@/lib/client-portals/types";

function baseSettings(): PortalSettings {
  return {
    portalId: "prt_1",
    hours: {},
    delivery: { enabled: true, fee: 40, radiusKm: 8, freeAbove: null },
    payments: { cod: true, upi: true, upiId: "", links: true },
    notifications: { email: true, whatsapp: true, newOrderAlerts: true },
    branding: { primary: "#F97316", logoUrl: null, tagline: "" },
    exclusiveOwnerControl: false,
  };
}

function review(overrides: Record<string, unknown> = {}) {
  return {
    authorAttribution: { displayName: "Asha", uri: "https://profiles" },
    rating: 5,
    text: { text: "Excellent work, highly recommended!" },
    publishTime: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("onlyFiveStars — the 5-star rule", () => {
  it("keeps only 5-star reviews and drops the rest", () => {
    const all = [review({ rating: 5 }), review({ rating: 4 }), review({ rating: 3 }), review({ rating: 1 })];
    const mapped = all.map(mapFiveStarReview);
    const kept = onlyFiveStars(mapped);
    expect(kept).toHaveLength(1);
    expect(kept[0].rating).toBe(5);
    expect(kept[0].author).toBe("Asha");
  });

  it("returns an empty list when no review is 5-star", () => {
    const all = [review({ rating: 4 }), review({ rating: 2 })].map(mapFiveStarReview);
    expect(onlyFiveStars(all)).toEqual([]);
  });
});

describe("mapFiveStarReview — Places API → widget shape", () => {
  it("maps author, rating, text and publish time", () => {
    const r = mapFiveStarReview(review());
    expect(r.author).toBe("Asha");
    expect(r.authorUrl).toBe("https://profiles");
    expect(r.rating).toBe(5);
    expect(r.text).toBe("Excellent work, highly recommended!");
    expect(r.publishTime).toBe("2026-01-01T00:00:00Z");
  });

  it("tolerates missing fields without crashing", () => {
    const r = mapFiveStarReview({});
    expect(r.author).toBe("Google user");
    expect(r.rating).toBe(0);
    expect(r.text).toBe("");
    expect(r.publishTime).toBeNull();
  });
});

describe("writeReviewUrl — deep link to Google's own review dialog", () => {
  it("builds the writereview url with the place id", () => {
    expect(writeReviewUrl("ChIJN1t_tDeuEmsRUsoyG83frY4")).toBe(
      "https://search.google.com/local/writereview?placeid=ChIJN1t_tDeuEmsRUsoyG83frY4",
    );
  });

  it("url-encodes the place id and trims whitespace", () => {
    expect(writeReviewUrl("  abc 123  ")).toContain("placeid=abc%20123");
  });
});

describe("applySettingsPatch — Google Business connection persistence", () => {
  const biz = { placeId: "ChIJ123", name: "Kaltivater Groups", address: "Kolkata", connectedAt: 1 };

  it("connects a listing", () => {
    const s = baseSettings();
    applySettingsPatch(s, { googleBusiness: biz });
    expect(s.googleBusiness).toEqual(biz);
  });

  it("replaces an existing connection", () => {
    const s = baseSettings();
    applySettingsPatch(s, { googleBusiness: biz });
    applySettingsPatch(s, { googleBusiness: { ...biz, placeId: "ChIJ456" } });
    expect(s.googleBusiness?.placeId).toBe("ChIJ456");
  });

  it("disconnects on null and leaves it absent on a patch without the key", () => {
    const s = baseSettings();
    applySettingsPatch(s, { googleBusiness: biz });
    applySettingsPatch(s, { googleBusiness: null });
    expect(s.googleBusiness).toBeUndefined();
    // A unrelated patch must not wipe or resurrect the connection.
    applySettingsPatch(s, { branding: { primary: "#000", logoUrl: null, tagline: "" } });
    expect(s.googleBusiness).toBeUndefined();
  });
});
