import { describe, expect, it } from "vitest";
import { defaultCoverUrl } from "../default-cover";

describe("defaultCoverUrl", () => {
  it("gives every create-flow business type its own photo", () => {
    const types = ["restaurant", "retail", "salon", "fitness", "agency", "coaching", "clinic", "education", "property", "home"];
    const urls = types.map((category) => defaultCoverUrl({ category }));
    expect(new Set(urls).size).toBe(types.length);
    for (const u of urls) expect(u).toMatch(/^https:\/\/images\.unsplash\.com\/photo-/);
  });

  it("uses the category when there is one, whatever the niche text says", () => {
    expect(defaultCoverUrl({ category: "salon", niche: "Digital Marketing Agency" })).toBe(defaultCoverUrl({ category: "salon" }));
  });

  it("reads the niche for a custom business type", () => {
    expect(defaultCoverUrl({ niche: "New Look Beauty Parlor" })).toBe(defaultCoverUrl({ category: "salon" }));
    expect(defaultCoverUrl({ niche: "Pizzeria and cafe" })).toBe(defaultCoverUrl({ category: "restaurant" }));
    expect(defaultCoverUrl({ niche: "SEO agency" })).toBe(defaultCoverUrl({ category: "agency" }));
  });

  it("always returns a photo, even for an unknown business", () => {
    expect(defaultCoverUrl({})).toMatch(/^https:\/\//);
    expect(defaultCoverUrl({ category: "nope", niche: "xyzzy" })).toMatch(/^https:\/\//);
  });
});
