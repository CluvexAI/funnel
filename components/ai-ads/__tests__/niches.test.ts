// Instant Ad Builder — the niche catalog and the AI agent's niche → campaign
// translation. Deterministic and platform-sized (RSA headlines ≤ 30 chars).

import { describe, expect, it } from "vitest";
import { NICHE_CATEGORIES, findNiche, nicheAdDraft, nichePlanSeed, offerFor } from "../niches";

describe("niche catalog", () => {
  it("groups niches by category and keeps every label unique", () => {
    expect(NICHE_CATEGORIES.length).toBeGreaterThanOrEqual(6);
    const labels = NICHE_CATEGORIES.flatMap((c) => c.niches.map((n) => n.label));
    expect(labels).toContain("Tanning");
    expect(labels).toContain("Nail Salon");
    expect(labels).toContain("Bathroom Remodel");
    expect(new Set(labels).size).toBe(labels.length);
    for (const niche of NICHE_CATEGORIES.flatMap((c) => c.niches)) {
      expect(niche.id).toBeTruthy();
      expect(niche.label.trim()).toBe(niche.label);
    }
  });

  it("finds a niche by label or id", () => {
    expect(findNiche("Tanning")?.label).toBe("Tanning");
    expect(findNiche("beauty-tanning")?.label).toBe("Tanning");
    expect(findNiche("nope")).toBeNull();
  });
});

describe("nicheAdDraft — the AI agent's niche draft", () => {
  it("drafts niche copy, search keywords and a budget", () => {
    const draft = nicheAdDraft("Tanning");
    expect(draft.goal).toBe("leads");
    expect(draft.headlines).toHaveLength(3);
    for (const h of draft.headlines) expect(h.length).toBeLessThanOrEqual(30);
    expect(draft.headlines.join(" ")).toContain("Tanning");
    expect(draft.primaryText.toLowerCase()).toContain("tanning");
    expect(draft.keywords.map((k) => k.text)).toEqual([
      "tanning near me",
      "best tanning",
      "tanning services",
    ]);
    expect(draft.dailyBudget).toBeGreaterThan(0);
    expect(draft.descriptions.length).toBeGreaterThanOrEqual(2);
  });

  it("maps the draft onto wizard plan overrides", () => {
    const seed = nichePlanSeed(nicheAdDraft("Tanning"));
    expect(seed.goal).toBe("leads");
    expect(seed.creative?.headlines).toHaveLength(3);
    expect(seed.creative?.aiGenerated).toBe(true);
    expect(seed.targeting?.keywords).toHaveLength(3);
    expect(seed.budget?.daily).toBe(500);
  });
});

describe("offerFor — the AI agent's offer (click 2)", () => {
  it("drafts an editable offer for the niche", () => {
    const offer = offerFor("Tanning");
    expect(offer.title).toContain("Tanning");
    expect(offer.cta).toBeTruthy();
    expect(offer.urgency).toBeTruthy();
    expect(offer.includes.split("\n").length).toBeGreaterThanOrEqual(2);
  });

  it("weaves a custom offer through the generated ad", () => {
    const draft = nicheAdDraft("Tanning", {
      title: "Half Price This Week",
      includes: "A\nB",
      cta: "Claim Now",
      urgency: "Ends Sunday",
    });
    expect(draft.headlines[0]).toBe("Half Price This Week");
    expect(draft.primaryText).toContain("Ends Sunday");
    expect(draft.primaryText).toContain("Claim Now");
    expect(draft.descriptions.join(" ")).toContain("Claim Now");
  });
});
