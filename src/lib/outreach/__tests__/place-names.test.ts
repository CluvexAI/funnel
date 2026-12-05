import { describe, expect, it } from "vitest";
import { correctPlace, placeNames } from "../place-names";
import { cleanFilters } from "../search";
import { locationTerms } from "../linkedin-db";
import { missingNeeds, needFrom } from "../serp";

describe("place spelling", () => {
  it("puts an obvious typo right and leaves other places alone", () => {
    expect(correctPlace("mombai")).toBe("Mumbai");
    expect(correctPlace("Kolkatta")).toBe("Kolkata");
    expect(correctPlace("Mumbai")).toBe("Mumbai");
    expect(correctPlace("Bombay")).toBe("Bombay");
    expect(correctPlace("Springfield")).toBe("Springfield");
    expect(correctPlace("Pune, India")).toBe("Pune, India");
  });
  it("knows other names of a place", () => {
    expect(placeNames("Mumbai")).toEqual(expect.arrayContaining(["mumbai", "bombay"]));
    expect(locationTerms(cleanFilters({ locations: ["mombai"] }).locations)).toEqual(expect.arrayContaining(["mumbai", "bombay"]));
  });
  it("keeps a Google result that says Bombay when Mumbai was asked for (even typed as mombai)", () => {
    const need = needFrom({ location: locationTerms(cleanFilters({ locations: ["mombai"] }).locations).join(", ") });
    expect(missingNeeds({ email: "", phone: "", location: "" }, "Founder at X · Bombay, Maharashtra, India", { ...need, email: [], phone: [] })).toEqual([]);
  });
});
