// Google Places adapter — text-search mapping and the graceful
// "not configured" state (create wizard, Find Address step).

import { describe, expect, it } from "vitest";
import { mapTextSearchPlace, searchPlaces } from "@/lib/client-portals/places";

describe("Places text-search mapping", () => {
  it("maps address components to the wizard suggestion shape", () => {
    const suggestion = mapTextSearchPlace({
      id: "ChIJ123",
      displayName: { text: "Anushree's Fine Dine" },
      formattedAddress: "21 MG Road, Shivajinagar, Bengaluru, Karnataka 560001, India",
      addressComponents: [
        { longText: "21", types: ["street_number"] },
        { longText: "Mahatma Gandhi Road", types: ["route"] },
        { longText: "Shivajinagar", types: ["sublocality_level_1", "political"] },
        { longText: "Bengaluru", types: ["locality", "political"] },
        { longText: "Karnataka", shortText: "KA", types: ["administrative_area_level_1", "political"] },
        { longText: "India", shortText: "IN", types: ["country", "political"] },
        { longText: "560001", types: ["postal_code"] },
      ],
      location: { latitude: 12.9756, longitude: 77.6066 },
    });
    expect(suggestion).toEqual({
      placeId: "ChIJ123",
      name: "Anushree's Fine Dine",
      address: "21 Mahatma Gandhi Road Shivajinagar",
      city: "Bengaluru",
      state: "Karnataka",
      country: "India",
      zip: "560001",
      lat: 12.9756,
      lng: 77.6066,
    });
  });

  it("falls back to the formatted address when street components are missing", () => {
    const suggestion = mapTextSearchPlace({
      id: "ChIJ456",
      displayName: { text: "Spice Route Kitchen" },
      formattedAddress: "14 Park Street, Kolkata, West Bengal 700016, India",
      addressComponents: [
        { longText: "Kolkata", types: ["postal_town", "political"] }, // UK/IN style city
        { longText: "West Bengal", types: ["administrative_area_level_1", "political"] },
        { longText: "India", types: ["country", "political"] },
        { longText: "700016", types: ["postal_code"] },
      ],
      location: { latitude: 22.5535, longitude: 88.3524 },
    });
    expect(suggestion.address).toBe("14 Park Street, Kolkata, West Bengal 700016, India");
    expect(suggestion.city).toBe("Kolkata");
    expect(suggestion.zip).toBe("700016");
  });

  it("tolerates sparse results", () => {
    const suggestion = mapTextSearchPlace({});
    expect(suggestion).toEqual({
      placeId: "",
      name: "",
      address: "",
      city: "",
      state: "",
      country: "",
      zip: "",
      lat: 0,
      lng: 0,
    });
  });
});

describe("searchPlaces", () => {
  it("reports configured: false without a key and never calls Google", async () => {
    await expect(searchPlaces("Bandra", "")).resolves.toEqual({ configured: false, suggestions: [] });
  });

  it("returns an empty list for blank input even when configured", async () => {
    await expect(searchPlaces("  ", "fake-key")).resolves.toEqual({ configured: true, suggestions: [] });
  });
});
