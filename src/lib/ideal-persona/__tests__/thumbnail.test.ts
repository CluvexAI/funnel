// The persona thumbnail: the same persona always gets the same picture, different personas get different ones, and text always fits.

import { describe, expect, it } from "vitest";
import { hashOf, thumbSpec, wrap } from "../thumbnail";
import { buildPrompt } from "../generate";

const p = (name: string, tagline = "I have no time for long treatment", role = "Manager", age = "30-40") => ({ name, tagline, demographics: { age, role, income: "", location: "", household: "" } });

describe("thumbSpec", () => {
  it("is the same every time for the same persona, and different for another", () => {
    expect(thumbSpec(p("Priya, the busy professional"))).toEqual(thumbSpec(p("Priya, the busy professional")));
    const a = thumbSpec(p("Priya, the busy professional")), b = thumbSpec(p("Rohan, the careful parent"));
    expect(a.colors).not.toEqual(b.colors);
    expect(hashOf("a")).not.toBe(hashOf("b"));
  });

  it("shows the first name big and the label and role under it", () => {
    const s = thumbSpec(p("Priya, the busy professional"));
    expect(s.first).toBe("Priya");
    expect(s.title).toBe("busy professional");
    expect(s.sub).toBe("Manager · 30-40");
    expect(s.initials).toBe("P");
  });

  it("copes with a name with no label, no role and non-Latin letters", () => {
    expect(thumbSpec(p("Meera", "x", "", "")).sub).toBe("");
    expect(thumbSpec(p("प्रिया शर्मा")).initials).toBe("पश");
    expect(thumbSpec(p("   ")).initials).toBe("?");
  });
});

describe("wrap", () => {
  it("breaks at words, limits the lines and ends with an ellipsis when it cut", () => {
    expect(wrap("one two three", 20, 2)).toEqual(["one two three"]);
    const lines = wrap("a very long line of words that keeps going well past the end of the space we have", 20, 2);
    expect(lines).toHaveLength(2);
    expect(lines.every((l) => l.length <= 21)).toBe(true);
    expect(lines[1].endsWith("…")).toBe(true);
    expect(wrap("", 10, 2)).toEqual([]);
    expect(wrap("Supercalifragilisticexpialidocious", 10, 2)[0].length).toBeGreaterThan(0);
  });
});

describe("the prompt for the next persona", () => {
  const input = { businessName: "Bright Dental", offer: "Whitening and braces for adults.", market: "Pune", bestCustomers: "", priceBand: "", goal: "", extra: "", segment: "first-time buyers", problem: "embarrassed to smile", hesitation: "fear of pain" };
  it("includes the answers to the questions and the personas already made, so the new one is different", () => {
    const text = buildPrompt(input, 1, ["Priya: I have no time"]);
    expect(text).toContain("Write 1 ideal customer persona for this business.");
    expect(text).toContain("Which kind of customer this persona is about: first-time buyers");
    expect(text).toContain("What usually stops them buying: fear of pain");
    expect(text).toContain("already made for this business");
    expect(text).toContain("- Priya: I have no time");
  });
  it("leaves the already-made part out for the first persona", () => {
    expect(buildPrompt(input, 1)).not.toContain("already made");
  });
});
