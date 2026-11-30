// The built-in plain-words reader: title, place and phone code reach the Google query.
import { describe, expect, it } from "vitest";
import { builtinSerp } from "../extras";
import { buildQuery } from "../serp";
import { parseQuery } from "../search";

const q = (s: string) => buildQuery(builtinSerp(s)).q;

describe("plain words to a Google search", () => {
  it("keeps the title, the place and the phone code", () => {
    expect(q("Founder in Kolkata +91")).toBe('site:linkedin.com/in/ (intitle:Founder OR intitle:"Owner / Founder") "Kolkata" "+91"');
  });
  it("does not take filler words as part of the place", () => {
    expect(parseQuery("founders in Kolkata with phone").filters.locations).toEqual(["Kolkata"]);
    expect(q("founders in Kolkata with phone")).toContain('"Kolkata"');
    expect(q("founders in Kolkata with phone")).not.toContain("with phone");
  });
  it("leaves a sentence with no place alone", () => {
    expect(parseQuery("founders").filters.locations).toEqual([]);
  });
});
