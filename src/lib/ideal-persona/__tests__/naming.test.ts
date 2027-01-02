// A persona is a customer type described in the owner's words, not an invented person: no first name, and the prompt is framed as the owner wrote it.

import { describe, expect, it } from "vitest";
import { buildPrompt, SCHEMA_HINT, SYSTEM } from "../generate";
import { thumbSpec } from "../thumbnail";
import type { PersonaInput } from "../persona";

const input = { businessName: "Growth Lab", offer: "a course that shows people how to start a digital agency", problem: "I want to earn from home but do not know how to start an agency", market: "", bestCustomers: "", priceBand: "", goal: "", extra: "" } as unknown as PersonaInput;

describe("persona naming and framing", () => {
  it("asks for a customer-type title, never a personal name", () => {
    expect(SCHEMA_HINT).toContain("Never a personal name");
    expect(SCHEMA_HINT).not.toMatch(/Priya|first name/i);
    expect(SYSTEM).toMatch(/never a personal name/i);
    expect(buildPrompt(input, 1)).toMatch(/Do not give the persona a personal name/);
  });

  it("frames the request the way the owner wrote it: I am selling X, answer as my ideal customer suffering from Y", () => {
    const p = buildPrompt(input, 1);
    expect(p).toContain("I am selling a course that shows people how to start a digital agency.");
    expect(p).toContain("suffering from the problem of I want to earn from home");
  });

  it("leaves the frame out when the product or problem is missing", () => {
    expect(buildPrompt({ ...input, problem: "" } as PersonaInput, 1)).not.toContain("I am selling");
  });

  it("a type title becomes the card headline with the description under it", () => {
    const t = thumbSpec({ name: "Agency Starter, the aspiring agency owner", tagline: "I want to earn from home.", demographics: { age: "32", role: "Aspiring agency owner", income: "", location: "", household: "" } });
    expect(t.first).toBe("Agency Starter");
    expect(t.initials).toBe("AS");
    expect(t.title).toContain("aspiring agency owner");
  });
});
