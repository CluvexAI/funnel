import { describe, expect, it } from "vitest";
import { categoryForTemplate } from "../categories";
import { TEMPLATE_SEEDS } from "../templates";

describe("categoryForTemplate", () => {
  it("keeps a salon and a digital marketing agency apart", () => {
    expect(categoryForTemplate("Hair Salon", "Beauty & Fashion")).toBe("salon");
    expect(categoryForTemplate("SaaS", "Marketing Agency")).toBe("agency");
    expect(categoryForTemplate("Public Relations Firm", "Marketing Agency")).toBe("agency");
  });
  it("lets the template name refine within its gallery family", () => {
    expect(categoryForTemplate("Pest Control", "Home Services")).toBe("pest");
    expect(categoryForTemplate("Roofing", "Home Services")).toBe("home");
    expect(categoryForTemplate("Yoga", "Health & Wellness")).toBe("fitness");
    expect(categoryForTemplate("Boutique", "Beauty & Fashion")).toBe("retail");
  });
  it("never lets a keyword override the chip's family", () => {
    expect(categoryForTemplate("Real Estate Attorney", "Legal")).toBeNull();
  });
  it("returns null for families the create flow has no category for", () => {
    expect(categoryForTemplate("Tax Accounting", "Finance")).toBeNull();
    expect(categoryForTemplate("Towing Service", "Automotive")).toBeNull();
  });
  it("classifies every gallery template to a known category or null without throwing", () => {
    for (const s of TEMPLATE_SEEDS) expect(() => categoryForTemplate(s.name, s.chip)).not.toThrow();
  });
});
