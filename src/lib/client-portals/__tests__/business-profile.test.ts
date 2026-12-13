import { describe, expect, it } from "vitest";
import { categoryById } from "../categories";
import { categoryFromGmbTypes, enrichCompanyDetails, lookupBusiness, groundingText, productAllowed, researchBusiness } from "../business-profile";
import { isQualityProduct, prepareCatalogue } from "../catalogue";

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
    const mk = (name: string) => ({ name, description: `${name}, freshly made to order.`, categoryName: "Mains", type: "menu_item" as const, price: 200, compareAtPrice: null, badges: [], imageUrl: "https://x/y.jpg", confidence: 0.9, suggested: true });
    const out = await prepareCatalogue(
      { ...input, profile },
      { generate: async () => ({ engine: "claude", catalog: { category: "restaurant", categories: ["Mains"], products: [mk("Butter Chicken"), mk("Veg Hakka Noodles"), mk("Chilli Paneer"), mk("Schezwan Fried Rice"), mk("Spring Rolls")] } }) },
    );
    const names = out.prepared!.products.map((p) => p.name);
    expect(names).not.toContain("Butter Chicken");
    expect(out.prepared!.products.every((p) => !p.imageUrl.includes("x/y.jpg"))).toBe(true);
  });
});


describe("catalogue quality gate", () => {
  const mk = (name: string, description = `${name}, freshly made to order.`, imageUrl = "") => ({ name, description, categoryName: "Mains", type: "menu_item" as const, price: 200, compareAtPrice: null, badges: [], imageUrl, confidence: 0.9, suggested: true });
  const catalog = (...products: ReturnType<typeof mk>[]) => async () => ({ engine: "claude" as const, catalog: { category: "restaurant", categories: ["Mains"], products } });

  it("accepts a real item and rejects placeholders, empty or repeated descriptions, and one-word names", () => {
    expect(isQualityProduct({ name: "Veg Hakka Noodles", description: "Wok-tossed noodles with crisp vegetables." })).toBe(true);
    expect(isQualityProduct({ name: "Product 1", description: "A very nice product for you." })).toBe(false);
    expect(isQualityProduct({ name: "Service A", description: "A very nice service for you." })).toBe(false);
    expect(isQualityProduct({ name: "Chilli Paneer", description: "" })).toBe(false);
    expect(isQualityProduct({ name: "Chilli Paneer", description: "Chilli Paneer" })).toBe(false);
    expect(isQualityProduct({ name: "Tea", description: "Hot tea served in a kulhad cup." })).toBe(true);
    expect(isQualityProduct({ name: "Ab", description: "Two letters is not a real name." })).toBe(false);
  });

  it("leaves weak items out, keeps the rest, and says so on the job", async () => {
    const out = await prepareCatalogue(input, { generate: catalog(mk("Veg Hakka Noodles"), mk("Chilli Paneer"), mk("Schezwan Fried Rice"), mk("Product 2"), mk("Spring Rolls", "")) });
    expect(out.prepared!.products.map((p) => p.name)).toEqual(["Veg Hakka Noodles", "Chilli Paneer", "Schezwan Fried Rice"]);
    expect(out.detail).toMatch(/^ai · 3 products in 1 categories · \d with a matching photo · 2 weak item\(s\) left out$/);
  });

  it("tries once more when the first answer has too few usable items, then uses the better one", async () => {
    let calls = 0;
    const generate = async () => { calls++; return (calls === 1 ? catalog(mk("Product 1"), mk("Product 2"), mk("Veg Hakka Noodles")) : catalog(mk("Veg Hakka Noodles"), mk("Chilli Paneer"), mk("Schezwan Fried Rice")))(); };
    const out = await prepareCatalogue(input, { generate });
    expect(calls).toBe(2);
    expect(out.prepared?.products).toHaveLength(3);
  });

  it("falls back to the template, with the reason, when even the second try is too weak", async () => {
    let calls = 0;
    const out = await prepareCatalogue(input, { generate: async () => { calls++; return catalog(mk("Product 1"), mk("Item"), mk("Veg Hakka Noodles"))(); } });
    expect(calls).toBe(2);
    expect(out.prepared).toBeNull();
    expect(out.detail).toMatch(/^template-fallback: AI returned only 1 usable product/);
  });

  it("does not retry when the model timed out (no time left to do it twice)", async () => {
    let calls = 0;
    const out = await prepareCatalogue(input, { timeoutMs: 20, generate: () => { calls++; return new Promise(() => {}); } });
    expect(calls).toBe(1);
    expect(out.detail).toMatch(/template-fallback: timed out/);
  });

  it("hands the business location to the generator", async () => {
    let seen = "";
    await prepareCatalogue({ ...input, location: "Pune, Maharashtra, India" }, { generate: async (ctx) => { seen = ctx.location ?? ""; return catalog(mk("Veg Hakka Noodles"), mk("Chilli Paneer"), mk("Schezwan Fried Rice"))(); } });
    expect(seen).toBe("Pune, Maharashtra, India");
  });

  it("counts the items that have a matching photo, and never keeps a made-up one", async () => {
    const out = await prepareCatalogue({ ...input, profile: { gmbCategory: "Chinese restaurant", gmbTypes: [], website: "", offerings: [], notOffered: [], summary: "", sources: ["prompt"] as ("prompt")[], confidence: 0.6 } as never },
      { generate: catalog(mk("Veg Hakka Noodles", undefined, "https://made.up/a.jpg"), mk("Chilli Paneer", undefined, "https://made.up/b.jpg"), mk("Schezwan Fried Rice", undefined, "https://made.up/c.jpg")) });
    expect(out.prepared!.products.every((p) => !p.imageUrl.includes("made.up"))).toBe(true);
    expect(out.detail).toMatch(/\d with a matching photo/);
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

import { addGeneratedImages, type PreparedCatalogue } from "../catalogue";
describe("generated product pictures", () => {
  const prod = (name: string, imageUrl = "") => ({ name, description: `${name}, freshly made to order.`, categoryName: "Mains", type: "menu_item" as const, price: 200, compareAtPrice: null, badges: [], imageUrl, confidence: 0.9, status: "live" as const });
  const catalogue = (...p: ReturnType<typeof prod>[]): PreparedCatalogue => ({ source: "ai", engine: "claude", categories: ["Mains"], products: p });
  const ctx = { businessName: "Rajdhani", niche: "Restaurant" };

  it("gives a picture only to products that have none, and leaves a failed picture out", async () => {
    const c = catalogue(prod("Veg Hakka Noodles"), prod("Chilli Paneer", "https://real/photo.jpg"), prod("Spring Rolls"), prod("Manchow Soup"));
    const asked: string[] = [];
    const r = await addGeneratedImages(c, ctx, { image: async ({ name }) => { asked.push(name); return name === "Spring Rolls" ? null : `/api/uploads/${name.replace(/ /g, "-")}.png`; } });
    expect(asked.sort()).toEqual(["Manchow Soup", "Spring Rolls", "Veg Hakka Noodles"]);
    expect(r).toEqual({ wanted: 3, generated: 2 });
    expect(c.products.map((p) => p.imageUrl)).toEqual(["/api/uploads/Veg-Hakka-Noodles.png", "https://real/photo.jpg", "", "/api/uploads/Manchow-Soup.png"]);
  });
  it("one picture that throws does not stop the others", async () => {
    const c = catalogue(prod("A One"), prod("B Two"), prod("C Three"));
    const r = await addGeneratedImages(c, ctx, { concurrency: 1, image: async ({ name }) => { if (name === "B Two") throw new Error("boom"); return "/api/uploads/x.png"; } });
    expect(r.generated).toBe(2);
    expect(c.products[1].imageUrl).toBe("");
  });
  it("stops starting new pictures when the time limit is reached", async () => {
    const c = catalogue(prod("A One"), prod("B Two"), prod("C Three"), prod("D Four"));
    let started = 0;
    const r = await addGeneratedImages(c, ctx, { concurrency: 1, budgetMs: 30, image: async () => { started++; await new Promise((res) => setTimeout(res, 40)); return "/api/uploads/x.png"; } });
    expect(started).toBeLessThan(4);
    expect(r.wanted).toBe(4);
  });
  it("does nothing when every product already has a photo", async () => {
    const c = catalogue(prod("A One", "https://a"), prod("B Two", "https://b"), prod("C Three", "https://c"));
    expect(await addGeneratedImages(c, ctx, { image: async () => { throw new Error("must not run"); } })).toEqual({ wanted: 0, generated: 0 });
  });
});

import { analystVerdict, type BusinessProfile } from "../business-profile";
describe("Business Analyst 360 verdict", () => {
  const base: BusinessProfile = { gmbCategory: "Chinese restaurant", gmbTypes: [], website: "", offerings: ["Hakka noodles"], notOffered: [], summary: "", sources: ["prompt", "gmb", "website", "web"], confidence: 0.85, gmbCategoryId: null, details: { phone: "", address: "", city: "", state: "", zip: "" } };
  it("is GO when several sources agree", () => {
    expect(analystVerdict(base).level).toBe("go");
  });
  it("needs the owner when only the description exists", () => {
    const v = analystVerdict({ ...base, sources: ["prompt"], confidence: 0.2, offerings: [] });
    expect(v.level).toBe("needs_owner");
    expect(v.reasons.join(" ")).toMatch(/owner/i);
  });
  it("warns when Google's category differs from the chosen one, or one source backs it", () => {
    expect(analystVerdict({ ...base, gmbCategoryId: "restaurant" as never }, "salon").level).toBe("warn");
    expect(analystVerdict({ ...base, sources: ["prompt", "gmb"] }).level).toBe("warn");
  });
});

describe("one picture per item", () => {
  const mk = (name: string, imageUrl: string) => ({ name, description: `About ${name}`, categoryName: "Hair", type: "service" as const, price: 100, compareAtPrice: null, badges: [], imageUrl, confidence: 0.9, status: "live" as const });
  it("drops a photo shared by several items and generates a different one for each", async () => {
    const c = { source: "ai" as const, engine: "claude", categories: ["Hair"], products: [mk("Women's Haircut", "/stock/salon.jpg"), mk("Men's Haircut", "/stock/salon.jpg"), mk("Hair Spa", "/stock/salon.jpg"), mk("Facial", "/stock/facial.jpg")] } as unknown as PreparedCatalogue;
    const seen: string[] = [];
    const r = await addGeneratedImages(c, { businessName: "Zion Beauty", niche: "Salon" }, { image: async (o) => { seen.push(`${o.name}|${o.description}`); return `/gen/${o.name}.png`; } });
    expect(r).toEqual({ wanted: 3, generated: 3 });
    expect(c.products.map((p) => p.imageUrl)).toEqual(["/gen/Women's Haircut.png", "/gen/Men's Haircut.png", "/gen/Hair Spa.png", "/stock/facial.jpg"]);
    expect(new Set(c.products.map((p) => p.imageUrl)).size).toBe(4);
    expect(seen.every((x) => x.includes("About"))).toBe(true);
  });
  it("leaves an item without a picture, never a shared one, when generation fails", async () => {
    const c = { source: "ai" as const, engine: "claude", categories: ["Hair"], products: [mk("A One", "/s.jpg"), mk("B Two", "/s.jpg"), mk("C Three", "/s.jpg")] } as unknown as PreparedCatalogue;
    await addGeneratedImages(c, { businessName: "Z", niche: "Salon" }, { image: async () => null });
    expect(c.products.map((p) => p.imageUrl)).toEqual(["", "", ""]);
  });
});
