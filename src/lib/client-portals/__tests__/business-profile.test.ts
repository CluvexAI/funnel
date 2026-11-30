import { describe, expect, it } from "vitest";
import { categoryById } from "../categories";
import { categoryFromGmbTypes, enrichCompanyDetails, lookupBusiness, groundingText, productAllowed, researchBusiness } from "../business-profile";
import { prepareCatalogue } from "../catalogue";

const cat = categoryById("restaurant")!;
const input = { businessName: "Rajdhani", city: "Pune", prompt: "Rajdhani chinese restaurant", cat };
const gmb = async () => ({ phone: "0204000000", address: "12 FC Road", city: "Pune", state: "Maharashtra", zip: "411004", name: "Rajdhani", primaryType: "chinese_restaurant", primaryTypeDisplay: "Chinese restaurant", types: ["chinese_restaurant", "restaurant"], website: "", summary: "" });

describe("researchBusiness", () => {
  it("merges GMB + web evidence", async () => {
    const p = await researchBusiness(input, { gmb, web: async () => ({ offerings: ["Hakka noodles", "Manchurian"], notOffered: ["North Indian curries"], summary: "Indo-Chinese" }) });
    expect(p.gmbCategory).toBe("Chinese restaurant");
    expect(p.offerings).toContain("Manchurian");
    expect(p.sources).toEqual(["prompt", "gmb", "web"]);
    expect(p.gmbCategoryId).toBe("restaurant");
    expect(groundingText(p)).toContain("does NOT offer");
  });
  it("never throws and degrades to prompt-only", async () => {
    const p = await researchBusiness(input, { gmb: async () => { throw new Error("x"); } });
    expect(p.confidence).toBe(0);
    expect(p.offerings).toEqual([]);
  });
  it("fills only empty company fields from the research", async () => {
    const p = await researchBusiness(input, { gmb, web: async () => null });
    const out = enrichCompanyDetails({ phone: "", website: "", address: "", city: "Pune", state: "", zip: "411001" }, p);
    expect(out.phone).toBe("0204000000");
    expect(out.address).toBe("12 FC Road");
    expect(out.zip).toBe("411001"); // owner's value kept
  });
  it("lookup returns everything the wizard can prefill", async () => {
    const r = await lookupBusiness("New Look Beauty Parlor Murshidabad", { gmb: async () => ({ data: { name: "New Look Unisex Salon & Spa", primaryType: "beauty_salon", primaryTypeDisplay: "Beauty salon", types: ["beauty_salon", "spa"], website: "https://x.in", summary: "", phone: "098765 43210", address: "Hariharpara", city: "Murshidabad", state: "West Bengal", zip: "742166" } }) });
    expect(r).toMatchObject({ found: true, categoryId: "salon", phone: "098765 43210", website: "https://x.in", zip: "742166" });
    expect((await lookupBusiness("nothing", { gmb: async () => ({ data: null }), osm: async () => null })).found).toBe(false);
  });
  it("without Google it still picks the category from the name, fills the address from OSM and says why", async () => {
    const r = await lookupBusiness("new look beauty parlor, hariharpara, murshidabad", { gmb: async () => ({ data: null, error: "GOOGLE_MAPS_API_KEY is not set" }), osm: async () => ({ address: "Hariharpara", city: "Murshidabad", state: "West Bengal", zip: "742166" }) });
    expect(r).toMatchObject({ categoryId: "salon", categorySource: "name", city: "Murshidabad", addressFrom: "osm", error: "GOOGLE_MAPS_API_KEY is not set" });
  });
  it("maps GMB types to categories", () => {
    expect(categoryFromGmbTypes(["hair_salon"])).toBe("salon");
    expect(categoryFromGmbTypes(["gym"])).toBe("fitness");
  });
});

describe("catalogue grounding", () => {
  const profile = { gmbCategory: "Chinese restaurant", gmbTypes: [], website: "", offerings: ["Hakka noodles"], notOffered: ["Butter chicken"], summary: "", sources: ["prompt", "gmb"] as ("prompt" | "gmb")[], confidence: 0.4, gmbCategoryId: null, details: { phone: "", address: "", city: "", state: "", zip: "" } };
  it("filters products the business does not offer", () => {
    expect(productAllowed(profile, "Butter Chicken", "")).toBe(false);
    expect(productAllowed(profile, "Veg Hakka Noodles", "")).toBe(true);
  });
  it("drops excluded products and never uses a generic image", async () => {
    const mk = (name: string) => ({ name, description: "d", categoryName: "Mains", type: "menu_item" as const, price: 200, compareAtPrice: null, badges: [], imageUrl: "https://x/y.jpg", confidence: 0.9, suggested: true });
    const out = await prepareCatalogue(
      { ...input, profile },
      { generate: async () => ({ engine: "claude", catalog: { category: "restaurant", categories: ["Mains"], products: [mk("Butter Chicken"), mk("Veg Hakka Noodles"), mk("Chilli Paneer"), mk("Schezwan Fried Rice"), mk("Spring Rolls")] } }) },
    );
    const names = out.prepared!.products.map((p) => p.name);
    expect(names).not.toContain("Butter Chicken");
    expect(out.prepared!.products.every((p) => !p.imageUrl.includes("x/y.jpg"))).toBe(true);
  });
});

import { rememberAnalysis, takeAnalysis } from "../analysis-cache";
describe("analysis cache", () => {
  it("hands the wizard's analysis to the launch once, then forgets it", async () => {
    const p = await researchBusiness(input, { gmb, web: async () => null });
    rememberAnalysis("k-1", p);
    expect(takeAnalysis("k-1")?.gmbCategory).toBe("Chinese restaurant");
    expect(takeAnalysis("k-1")).toBeNull();
    rememberAnalysis("k-2", p, 0);
    expect(takeAnalysis("k-2", 11 * 60_000)).toBeNull(); // expired
  });
});
