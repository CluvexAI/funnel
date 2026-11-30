import { beforeEach, describe, expect, it, vi } from "vitest";
import { analyzeForAds, imageScene, publicAnalysis, resetAdBriefCache } from "../ad-brief";
import type { BusinessProfile } from "../business-profile";

const profile = (over: Partial<BusinessProfile> = {}): BusinessProfile => ({
  gmbCategory: "Internet marketing service",
  gmbTypes: [],
  website: "https://cluvex.example",
  offerings: ["SEO", "Meta ads", "Websites"],
  notOffered: ["Print design", "Graphic printing"],
  summary: "A digital marketing agency.",
  sources: ["prompt", "gmb"],
  confidence: 0.8,
  gmbCategoryId: null,
  details: { phone: "+91 99999 99999", address: "1 Main St", city: "Kolkata", state: "WB", zip: "700001" },
  ...over,
});

const portal = { id: "p1", businessName: "Cluvex", city: "Kolkata", niche: "Digital Marketing Agency" };

describe("analyzeForAds", () => {
  beforeEach(() => resetAdBriefCache());

  it("researches the business once and reuses the result (copy and image ask back to back)", async () => {
    const research = vi.fn(async () => profile());
    const a = await analyzeForAds(portal, "Digital Marketing Agency", research);
    const b = await analyzeForAds(portal, "digital marketing agency", research);
    expect(a).toBe(b);
    expect(research).toHaveBeenCalledTimes(1);
  });

  it("keeps portals and niches apart", async () => {
    const research = vi.fn(async () => profile());
    await analyzeForAds(portal, "Yoga", research);
    await analyzeForAds({ ...portal, id: "p2" }, "Yoga", research);
    expect(research).toHaveBeenCalledTimes(2);
  });

  it("retries sooner when the first result had no evidence", async () => {
    const research = vi.fn(async () => profile({ confidence: 0, offerings: [] }));
    const t0 = 1_000_000;
    await analyzeForAds(portal, "Yoga", research, t0);
    await analyzeForAds(portal, "Yoga", research, t0 + 5 * 60 * 1000); // still cached
    expect(research).toHaveBeenCalledTimes(1);
    await analyzeForAds(portal, "Yoga", research, t0 + 11 * 60 * 1000); // expired
    expect(research).toHaveBeenCalledTimes(2);
  });
});

describe("what the browser may see", () => {
  it("publicAnalysis leaves out contact details and the website", () => {
    const pub = publicAnalysis(profile());
    expect(JSON.stringify(pub)).not.toMatch(/99999|Main St|cluvex\.example/);
    expect(pub.offerings).toEqual(["SEO", "Meta ads", "Websites"]);
  });

  it("caps how much evidence is returned", () => {
    const pub = publicAnalysis(profile({ offerings: Array.from({ length: 20 }, (_, i) => `o${i}`), summary: "x".repeat(900) }));
    expect(pub.offerings).toHaveLength(6);
    expect(pub.summary.length).toBeLessThanOrEqual(280);
  });
});

describe("imageScene", () => {
  it("depicts only what the business offers and forbids what it doesn't", () => {
    const scene = imageScene(profile(), "Free SEO audit!", "Digital Marketing Agency");
    expect(scene).toContain("Free SEO audit!");
    expect(scene).toContain("Depict only things from: SEO, Meta ads, Websites");
    expect(scene).toContain("Never show: Print design, Graphic printing");
  });

  it("still works with no research at all", () => {
    expect(imageScene(null, "Book today!", "Yoga")).toContain("Yoga");
  });
});
