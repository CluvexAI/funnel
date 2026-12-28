// The country and state lists behind the location dropdowns, and matching names that come from elsewhere to them.

import { describe, expect, it } from "vitest";
import { COUNTRIES, countryByCode, matchCountry, matchState, norm } from "../world";

describe("the data", () => {
  it("has every country with at least one state or region, and no repeats", () => {
    expect(COUNTRIES.length).toBeGreaterThanOrEqual(240);
    expect(COUNTRIES.every((c) => /^[A-Z]{2}$/.test(c.code) && c.name && c.states.length > 0)).toBe(true);
    expect(new Set(COUNTRIES.map((c) => c.code)).size).toBe(COUNTRIES.length);
    expect(new Set(COUNTRIES.map((c) => c.name)).size).toBe(COUNTRIES.length);
    for (const c of COUNTRIES) expect(new Set(c.states).size, c.name).toBe(c.states.length);
  });
  it("is sorted by name and has the countries a reseller searches in, with their states", () => {
    const names = COUNTRIES.map((c) => c.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en")));
    expect(countryByCode("in")?.states).toEqual(expect.arrayContaining(["Maharashtra", "Karnataka", "West Bengal", "Delhi", "Tamil Nadu"]));
    expect(countryByCode("US")?.states).toEqual(expect.arrayContaining(["California", "Texas", "New York"]));
    expect(countryByCode("GB")?.states.length).toBeGreaterThan(50);
    expect(countryByCode("AE")?.states).toEqual(expect.arrayContaining(["Dubai", "Abu Dhabi"]));
    expect(countryByCode("AU")?.states).toEqual(expect.arrayContaining(["New South Wales", "Victoria"]));
    expect(countryByCode("ZZ")).toBeUndefined();
  });
});

describe("matching names from elsewhere", () => {
  it("finds a country by its name, ignoring case, accents and punctuation", () => {
    expect(matchCountry("India")?.code).toBe("IN");
    expect(matchCountry("  india ")?.code).toBe("IN");
    expect(matchCountry("Germany")?.code).toBe("DE");
    expect(norm("Côte d'Ivoire")).toBe("cote d ivoire");
  });
  it("knows the other names a map service uses", () => {
    expect(matchCountry("USA")?.code).toBe("US");
    expect(matchCountry("United States of America")?.code).toBe("US");
    expect(matchCountry("UK")?.code).toBe("GB");
    expect(matchCountry("Russian Federation")?.code).toBe("RU");
    expect(matchCountry("Viet Nam")?.code).toBe("VN");
    expect(matchCountry("in")?.code).toBe("IN");
  });
  it("gives nothing for a name it does not know", () => {
    expect(matchCountry("Atlantis")).toBeUndefined();
    expect(matchCountry("")).toBeUndefined();
    expect(matchCountry(null)).toBeUndefined();
  });
  it("finds a state exactly, with or without 'State', and by one clear partial match", () => {
    const india = matchCountry("India");
    expect(matchState(india, "Maharashtra")).toBe("Maharashtra");
    expect(matchState(india, "maharashtra state")).toBe("Maharashtra");
    expect(matchState(india, "NCT of Delhi")).toBe("Delhi");
    expect(matchState(india, "Tamilnadu")).toBeUndefined();
    expect(matchState(matchCountry("United States"), "California")).toBe("California");
  });
  it("does not guess when a state is not in the country or the match is unclear", () => {
    const india = matchCountry("India");
    expect(matchState(india, "California")).toBeUndefined();
    expect(matchState(india, "Mah")).toBeUndefined();
    expect(matchState(undefined, "Maharashtra")).toBeUndefined();
    expect(matchState(india, "")).toBeUndefined();
  });
});
