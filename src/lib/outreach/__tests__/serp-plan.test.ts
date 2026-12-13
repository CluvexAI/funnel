import { describe, expect, it } from "vitest";
import { buildQuery, emptySerp } from "../serp";
import { placeAliases, planVariants, titleSynonyms } from "../serp-plan";

const base = () => ({ ...emptySerp(), intitle: "developer", email: "@gmail.com", location: "Kolkata", phone: "+91" });

describe("planVariants", () => {
  it("starts with the exact search and widens one thing at a time", () => {
    const v = planVariants(base(), ["kolkata"]);
    expect(v[0].label).toBe("exact search");
    expect(buildQuery(v[0].query).q).toBe(buildQuery(base()).q);
    expect(v.length).toBeGreaterThan(2);
    expect(v.length).toBeLessThanOrEqual(6);
  });
  it("keeps the email and phone terms in every variant", () => {
    for (const x of planVariants(base(), ["kolkata"])) {
      const q = buildQuery(x.query).q;
      expect(q).toContain("@gmail.com");
      expect(q).toContain("+91");
    }
  });
  it("adds the other names of the place, and a saved result may show them", () => {
    const v = planVariants(base(), ["kolkata"]);
    const wide = v.find((x) => x.label === "other names of the place");
    expect(wide?.places).toEqual(expect.arrayContaining(["kolkata", "calcutta", "west bengal"]));
    expect(buildQuery(wide!.query).q).toMatch(/calcutta/i);
  });
  it("no two variants are the same Google query", () => {
    const qs = planVariants(base(), ["kolkata"]).map((x) => buildQuery(x.query).q);
    expect(new Set(qs).size).toBe(qs.length);
  });
  it("a search with nothing to widen is one variant", () => {
    expect(planVariants({ ...emptySerp(), any: "founder" }, [])).toHaveLength(1);
  });
  it("synonyms and aliases", () => {
    expect(titleSynonyms(["developer"])).toEqual(expect.arrayContaining(["developer", "software engineer"]));
    expect(placeAliases(["mumbai"])).toEqual(expect.arrayContaining(["bombay", "maharashtra"]));
    expect(placeAliases(["unknownville"])).toEqual([]);
  });
});

describe("wide and strict plans", () => {
  it("wide: the first variant keeps the email and phone, every later one leaves them out and searches by title and place", () => {
    const v = planVariants(base(), ["kolkata"], 6, [], true);
    expect(v[0].label).toBe("with the email and phone you asked for");
    expect(buildQuery(v[0].query).q).toContain("@gmail.com");
    expect(v[1].label).toBe("job title and place only");
    for (const x of v.slice(1)) { const q = buildQuery(x.query).q; expect(q).not.toContain("@gmail.com"); expect(q).not.toContain("+91"); expect(q).toMatch(/kolkata/i); }
    expect(v.length).toBeGreaterThan(3);
  });
  it("wide with no email or phone term is the same plan as before", () => {
    const noContact = { ...base(), email: "", phone: "" };
    expect(planVariants(noContact, ["kolkata"], 6, [], true).map((x) => x.label)).toEqual(planVariants(noContact, ["kolkata"]).map((x) => x.label));
  });
});
