// Policy Guard tests (plan §5.1 LC-5): risky claims are flagged with the offending phrase,
// compliant rewrites can be applied, and landing-page consent checks block lead campaigns.

import { describe, expect, it } from "vitest";
import { applySuggestion, checkCreative, checkDestination, hasBlockingFlags } from "../policy";
import { defaultPlan } from "../catalog";

const cleanCreative = () => ({
  headlines: ["Grow your business with Cluvex", "Book a free strategy call"],
  primaryText: "Cluvex builds marketing systems that bring qualified enquiries every week.",
  descriptions: ["Free 30-minute consultation"],
  cta: "Learn more",
  language: "English",
  aiGenerated: true,
});

describe("checkCreative", () => {
  it("passes compliant copy", () => {
    expect(checkCreative(cleanCreative())).toHaveLength(0);
  });

  it("flags guaranteed income claims with the offending phrase", () => {
    const flags = checkCreative({
      ...cleanCreative(),
      primaryText: "Get guaranteed results with our proven system and earn ₹2,00,000 every month.",
    });
    const ids = flags.map((f) => f.ruleId);
    expect(ids).toContain("earnings-guarantee");
    expect(ids).toContain("income-amount");
    expect(hasBlockingFlags(flags)).toBe(true);
    const guarantee = flags.find((f) => f.ruleId === "earnings-guarantee");
    expect(guarantee?.phrase.toLowerCase()).toContain("guaranteed");
    expect(guarantee?.suggestion.length).toBeGreaterThan(0);
  });

  it("flags personal attributes and misleading urgency", () => {
    const flags = checkCreative({
      ...cleanCreative(),
      headlines: ["You're broke? We can help"],
      primaryText: "Only 3 spots left today only — act now before it is too late.",
    });
    const ids = flags.map((f) => f.ruleId);
    expect(ids).toContain("personal-attributes");
    expect(ids).toContain("misleading-urgency");
  });

  it("flags health claims as blocking", () => {
    const flags = checkCreative({ ...cleanCreative(), primaryText: "This miracle pill will cure your back pain." });
    expect(flags.map((f) => f.ruleId)).toContain("health-claim");
    expect(hasBlockingFlags(flags)).toBe(true);
  });
});

describe("applySuggestion", () => {
  it("rewrites the flagged phrase in the right field", () => {
    const creative = {
      ...cleanCreative(),
      primaryText: "Get guaranteed results with our system.",
    };
    const flag = checkCreative(creative)[0];
    const fixed = applySuggestion(creative, flag);
    expect(fixed.primaryText).not.toContain("guaranteed");
    expect(checkCreative(fixed).some((f) => f.ruleId === flag.ruleId)).toBe(false);
    expect(fixed.headlines).toEqual(creative.headlines);
  });
});

describe("checkDestination", () => {
  it("requires consent text and a privacy link for lead campaigns", () => {
    const plan = { ...defaultPlan(), goal: "leads" as const };
    plan.destination = { kind: "lead_magnet", ref: "x", consentText: "", privacyUrl: "" };
    const ids = checkDestination(plan).map((f) => f.ruleId);
    expect(ids).toContain("consent-text");
    expect(ids).toContain("privacy-link");
  });

  it("requires https for custom URLs", () => {
    const plan = { ...defaultPlan(), goal: "traffic" as const };
    plan.destination = { kind: "url", ref: "x", url: "http://insecure.example" };
    expect(checkDestination(plan).map((f) => f.ruleId)).toContain("page-https");
  });

  it("passes a compliant lead destination", () => {
    const plan = defaultPlan();
    expect(checkDestination(plan)).toHaveLength(0);
  });
});
