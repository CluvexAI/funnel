import { describe, expect, it } from "vitest";
import { mapBusiness, searchBusinesses } from "../search";

const place = (over = {}) => ({
  id: "p1", displayName: { text: "Sharma Dental" }, formattedAddress: "Baner, Pune", nationalPhoneNumber: "099999 99999",
  websiteUri: "https://sharma.in", rating: 4.6, userRatingCount: 120, googleMapsUri: "https://maps.google.com/?cid=1", businessStatus: "OPERATIONAL", ...over,
});

describe("mapBusiness", () => {
  it("ranks a business with no website and few reviews far above an established one", () => {
    const weak = mapBusiness(place({ websiteUri: undefined, userRatingCount: 4, rating: 3.6 }))!;
    const strong = mapBusiness(place())!;
    expect(weak.score).toBeGreaterThan(strong.score + 30);
    expect(weak.opportunities).toEqual(expect.arrayContaining(["No website", "Only 4 reviews", "Rated 3.6"]));
  });
  it("treats a social page as a weak web presence", () => {
    expect(mapBusiness(place({ websiteUri: "https://instagram.com/sharma" }))!.opportunities).toContain("Only a social/free-builder page");
  });
  it("drops closed businesses and entries without an id or name", () => {
    expect(mapBusiness(place({ businessStatus: "CLOSED_PERMANENTLY" }))).toBeNull();
    expect(mapBusiness(place({ id: undefined }))).toBeNull();
    expect(mapBusiness(place({ displayName: undefined }))).toBeNull();
  });
  it("keeps the score within 0-100 and demotes businesses nobody can phone", () => {
    const noPhone = mapBusiness(place({ nationalPhoneNumber: undefined, internationalPhoneNumber: undefined }))!;
    expect(noPhone.score).toBeLessThan(mapBusiness(place())!.score);
    const extreme = mapBusiness(place({ websiteUri: undefined, userRatingCount: 1, rating: 2 }))!;
    for (const b of [extreme, noPhone]) {
      expect(b.score).toBeGreaterThanOrEqual(0);
      expect(b.score).toBeLessThanOrEqual(100);
    }
  });
});

describe("searchBusinesses", () => {
  it("reports not configured without a key, and makes no request", async () => {
    expect(await searchBusinesses({ query: "dentist", location: "Pune" }, "")).toEqual({ configured: false, businesses: [], nextPageToken: null });
  });
  it("asks for both fields when configured", async () => {
    expect(await searchBusinesses({ query: "", location: "Pune" }, "k")).toMatchObject({ configured: true, error: expect.any(String) });
  });
});
