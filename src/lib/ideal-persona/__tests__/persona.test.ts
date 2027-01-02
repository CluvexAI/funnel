// What the person types is cleaned, what the model answers is checked, and the copyable brief is complete.

import { describe, expect, it } from "vitest";
import { checkAnswer, checkInput, checkPersona, clean, LIMITS, MAX_PERSONAS, personaBrief, type PersonaSet } from "../persona";

const good = { businessName: "Bright Dental", offer: "Teeth whitening and braces for adults who want a straighter smile.", market: "Pune, India", problem: "They are embarrassed to smile in photos." };
const persona = (over: Record<string, unknown> = {}) => ({
  name: "Priya, the busy professional", tagline: "I have no time to waste", whoTheyAre: "A 34 year old marketing manager who wants straighter teeth before her wedding.",
  demographics: { age: "30-40", role: "Marketing manager", income: "Mid", location: "Pune", household: "Couple" },
  goals: ["A straighter smile", "Few visits"], pains: ["Long treatment", "Hidden costs"], triggers: ["An engagement"], objections: ["Price"],
  channels: ["Instagram", "Google search"], messaging: { headline: "Straighter in months", hooks: ["Few visits"], proof: ["Before and after photos"], avoid: ["Cheap"] }, notAFit: ["Price shoppers"], ...over,
});

describe("checkInput", () => {
  it("accepts a complete form and tidies it", () => {
    const r = checkInput({ ...good, businessName: "  Bright   <b>Dental</b> ", count: 3 });
    expect(r).toMatchObject({ ok: true, count: 3 });
    expect(r.ok && r.input.businessName).toBe("Bright b Dental /b");
  });

  it("makes one persona per form by default and keeps line breaks in the long boxes only", () => {
    const r = checkInput({ ...good, bestCustomers: "Busy parents\n\n\n\nReferrals" });
    expect(r.ok && r.count).toBe(1);
    expect(r.ok && r.input.bestCustomers).toBe("Busy parents\n\nReferrals");
  });

  it("says what is missing in plain words", () => {
    expect(checkInput({ ...good, businessName: "" })).toEqual({ ok: false, error: "Enter the business name." });
    expect(checkInput({ ...good, offer: "dentist" })).toMatchObject({ ok: false, error: expect.stringContaining("what the business sells") });
    expect(checkInput({ ...good, market: " " })).toMatchObject({ ok: false, error: expect.stringContaining("where the customers are") });
    expect(checkInput({ ...good, problem: "" })).toMatchObject({ ok: false, error: expect.stringContaining("what problem your customer has") });
    expect(checkInput({ ...good, problem: "too short" })).toMatchObject({ ok: false });
    for (const count of [0, 4, 1.5, "x", -1]) expect(checkInput({ ...good, count }), String(count)).toMatchObject({ ok: false, error: `Ask for 1 to ${MAX_PERSONAS} personas.` });
  });

  it("clamps every field to its limit and ignores non-text", () => {
    const r = checkInput({ ...good, offer: "x".repeat(5000), priceBand: 42, goal: { a: 1 } });
    expect(r.ok && r.input.offer.length).toBe(LIMITS.offer);
    expect(r.ok && r.input.priceBand).toBe("");
    expect(r.ok && r.input.goal).toBe("");
  });
});

describe("checking the model's answer", () => {
  it("keeps a good persona, clamps long text and strips markup", () => {
    const p = checkPersona(persona({ name: "<script>alert(1)</script>Priya", goals: ["a".repeat(900), "", 7, "ok"], channels: Array.from({ length: 20 }, (_, i) => `c${i}`) }));
    expect(p?.name).toBe("script alert(1) /script Priya");
    expect(p?.name).not.toMatch(/[<>]/);
    expect(p?.goals).toEqual(["a".repeat(200), "ok"]);
    expect(p?.channels).toHaveLength(6);
  });

  it("refuses a persona that is missing its name, its description, or both what they want and what hurts", () => {
    expect(checkPersona(persona({ name: "" }))).toBeNull();
    expect(checkPersona(persona({ whoTheyAre: " " }))).toBeNull();
    expect(checkPersona(persona({ goals: [] }))).toBeNull();
    expect(checkPersona(persona({ pains: "none" }))).toBeNull();
    for (const junk of [null, undefined, 5, "text", [], true]) expect(checkPersona(junk)).toBeNull();
  });

  it("copes with missing or wrong-typed sections", () => {
    const p = checkPersona(persona({ demographics: "n/a", messaging: null, notAFit: "x" }));
    expect(p?.demographics).toEqual({ age: "", role: "", income: "", location: "", household: "" });
    expect(p?.messaging).toEqual({ headline: "", hooks: [], proof: [], avoid: [] });
    expect(p?.notAFit).toEqual([]);
  });

  it("takes at most the number asked for and drops unusable personas and blank assumptions", () => {
    const a = checkAnswer({ personas: [persona(), { nope: 1 }, persona({ name: "Second" }), persona({ name: "Third" })], assumptions: ["A", "", 4, "B"] }, 2);
    expect(a?.personas.map((p) => p.name)).toEqual(["Priya, the busy professional", "Second"]);
    expect(a?.assumptions).toEqual(["A", "B"]);
  });

  it("is null when nothing is usable", () => {
    expect(checkAnswer({ personas: [] }, 2)).toBeNull();
    expect(checkAnswer({ personas: [{ name: "x" }] }, 2)).toBeNull();
    expect(checkAnswer("text", 2)).toBeNull();
    expect(checkAnswer(null, 2)).toBeNull();
  });
});

describe("the copyable brief", () => {
  const set: Pick<PersonaSet, "input" | "personas" | "assumptions"> = {
    input: { businessName: "Bright Dental", offer: "Whitening\nand braces", bestCustomers: "", market: "Pune", priceBand: "", goal: "", extra: "" },
    personas: [checkPersona(persona())!],
    assumptions: ["You serve adults only"],
  };

  it("has the business, each persona's sections and the assumptions", () => {
    const text = personaBrief(set);
    for (const part of ["IDEAL CUSTOMER PERSONAS: Bright Dental", "Market: Pune", "Offer: Whitening and braces", "PERSONA 1: Priya, the busy professional", "Age: 30-40 | Role: Marketing manager",
      "What they want\n- A straighter smile", "What frustrates them\n- Long treatment", "Where to reach them\n- Instagram", "Headline to try: Straighter in months", "Do not say\n- Cheap", "Not a good fit\n- Price shoppers",
      "ASSUMPTIONS (check these against your real customers)\n- You serve adults only"]) expect(text, part).toContain(part);
    expect(text.endsWith("\n")).toBe(true);
  });

  it("leaves out sections that are empty", () => {
    const bare = personaBrief({ ...set, assumptions: [], personas: [checkPersona(persona({ triggers: [], channels: [], notAFit: [], messaging: { headline: "", hooks: [], proof: [], avoid: [] } }))!] });
    expect(bare).not.toContain("What makes them look now");
    expect(bare).not.toContain("Headline to try");
    expect(bare).not.toContain("ASSUMPTIONS");
  });
});

describe("clean", () => {
  it("is plain text on one line", () => {
    expect(clean("a\u0000b\n\tc  <i>d</i>", 50)).toBe("a b c i d /i");
    expect(clean(5, 10)).toBe("");
    expect(clean("abcdef", 3)).toBe("abc");
  });
});
