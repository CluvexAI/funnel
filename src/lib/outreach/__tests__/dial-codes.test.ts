// The two Google search terms on the Prospects form: the address provider (@gmail.com) and the phone country code (+91), which follows the location.
import { describe, expect, it } from "vitest";
import { cleanDialCode, cleanEmailDomain, dialCodeFor } from "../dial-codes";
import { cleanFilters, emptyFilters, isEmpty } from "../search";
import { buildQuery } from "../serp";
import { describeFilters, serpFromFilters } from "../google-find";

describe("the phone code follows the location", () => {
  it("reads the country, from a bare country, from the end of City, State, Country, and from common aliases", () => {
    expect(dialCodeFor(["India"])).toBe("+91");
    expect(dialCodeFor(["Kolkata, West Bengal, India"])).toBe("+91");
    expect(dialCodeFor(["United States"])).toBe("+1");
    expect(dialCodeFor(["Austin, Texas, USA"])).toBe("+1");
    expect(dialCodeFor(["London, UK"])).toBe("+44");
    expect(dialCodeFor(["Dubai"])).toBe("+971");
    expect(dialCodeFor(["Berlin, Germany"])).toBe("+49");
    expect(dialCodeFor(["Singapore"])).toBe("+65");
  });
  it("knows well-known Indian places typed alone, uses the first place that names a country, and gives nothing for an unknown place", () => {
    expect(dialCodeFor(["Kolkata"])).toBe("+91");
    expect(dialCodeFor(["Pune", "Germany"])).toBe("+91");
    expect(dialCodeFor(["Atlantis"])).toBe("");
    expect(dialCodeFor([])).toBe("");
    expect(dialCodeFor([""])).toBe("");
    expect(dialCodeFor(["Indiana"])).toBe(""); // a word inside another word is not India
  });
});

describe("cleaning what is typed", () => {
  it("makes a phone code +digits and an address provider @domain, and drops anything else", () => {
    expect(cleanDialCode("+91")).toBe("+91");
    expect(cleanDialCode("91")).toBe("+91");
    expect(cleanDialCode("0044")).toBe("+44");
    expect(cleanDialCode("+91 98765")).toBe("");
    expect(cleanDialCode("abc")).toBe("");
    expect(cleanDialCode(5)).toBe("");
    expect(cleanEmailDomain("@Gmail.com")).toBe("@gmail.com");
    expect(cleanEmailDomain("yahoo.co.uk")).toBe("@yahoo.co.uk");
    expect(cleanEmailDomain("gmail")).toBe("");
    expect(cleanEmailDomain("a b@c")).toBe("");
    const f = cleanFilters({ email: "@GMAIL.com", phoneCode: "+91", jobTitles: ["x"] });
    expect(f).toMatchObject({ email: "@gmail.com", phoneCode: "+91" });
    expect(cleanFilters({ email: "<b>", phoneCode: "no" })).toMatchObject({ email: "", phoneCode: "" });
  });
  it("does not count them as a filter: a form with only the two terms is still empty", () => {
    expect(isEmpty({ ...emptyFilters(), email: "@gmail.com", phoneCode: "+91" })).toBe(true);
    expect(isEmpty({ ...emptyFilters(), email: "@gmail.com", phoneCode: "+91", jobTitles: ["SEO"] })).toBe(false);
  });
});

describe("in the Google search", () => {
  it("adds the address provider and the phone code to the search words, and tells the agent", () => {
    const flt = cleanFilters({ jobTitles: ["Marketer"], locations: ["India"], email: "@gmail.com", phoneCode: "+91" });
    const q = buildQuery(serpFromFilters(flt)).q;
    expect(q).toContain("site:linkedin.com/in/");
    expect(q).toContain('"@gmail.com"');
    expect(q).toContain('"+91"');
    expect(describeFilters(flt)).toMatch(/email provider: @gmail\.com.*phone country code: \+91/);
    // another country: other terms
    const us = buildQuery(serpFromFilters(cleanFilters({ jobTitles: ["Marketer"], locations: ["United States"], email: "@outlook.com", phoneCode: "+1" }))).q;
    expect(us).toContain('"@outlook.com"');
    expect(us).toContain('"+1"');
    expect(us).not.toContain("+91");
    // left empty: nothing added
    expect(buildQuery(serpFromFilters(cleanFilters({ jobTitles: ["Marketer"] }))).q).not.toMatch(/@|\+/);
  });
});
