// Store Studio plan §3 — AI Product Agent: industry classification, the shared
// validation guardrail (schema/dedupe/clamp/cap/confidence) and Claude JSON parsing.
import { afterEach, describe, expect, it } from "vitest";
import {
  classifyIndustry,
  describeProduct,
  generateCatalogFromPrompt,
  imageForProduct,
  inferProductType,
  MAX_DESCRIPTION_CHARS,
  MAX_ITEMS_PER_RUN,
  PRICE_MAX,
  PRICE_MIN,
  validateGeneratedProducts,
} from "@/lib/client-portals/ai-products";
import { generateWithClaude, parseClaudeCatalog } from "@/lib/client-portals/ai-products-server";

function baseInput(overrides: Partial<Parameters<typeof generateCatalogFromPrompt>[0]> = {}) {
  return {
    prompt: "",
    portalNiche: "",
    businessName: "",
    categoryHint: "",
    ...overrides,
  };
}

describe("generateCatalogFromPrompt — industry classification", () => {
  it("turns a restaurant prompt into restaurant categories and dishes", () => {
    const catalog = generateCatalogFromPrompt(
      baseInput({ prompt: "North Indian restaurant in Kolkata, 15 items, veg and non-veg" }),
    );

    expect(catalog.category).toBe("restaurant");
    expect(catalog.categories).toContain("Biryani & Rice");
    expect(catalog.products.length).toBeGreaterThan(0);
    for (const p of catalog.products) {
      expect(p.type).toBe("menu_item");
      expect(catalog.categories).toContain(p.categoryName);
    }
    // The menu actually contains dishes (acceptance: restaurant → dishes)
    expect(catalog.products.some((p) => /biryani|paneer|tikka|kebab/i.test(p.name))).toBe(true);
  });

  it("turns an agency prompt into service packages, not dishes", () => {
    const catalog = generateCatalogFromPrompt(
      baseInput({ prompt: "digital marketing agency, retainers and audits" }),
    );

    expect(catalog.category).toBe("agency");
    expect(catalog.products.length).toBeGreaterThan(0);
    for (const p of catalog.products) {
      expect(p.type).toBe("service");
      expect(/starter|biryani|dessert|rice/i.test(p.name + p.categoryName)).toBe(false);
    }
  });

  it("classifies salon and fitness businesses", () => {
    const salon = generateCatalogFromPrompt(baseInput({ prompt: "women's salon and spa" }));
    expect(salon.category).toBe("salon");
    expect(salon.products.every((p) => p.type === "service")).toBe(true);

    const fitness = generateCatalogFromPrompt(baseInput({ prompt: "gym and personal trainer" }));
    expect(fitness.category).toBe("fitness");
    expect(fitness.products.every((p) => p.type === "service")).toBe(true);
  });

  it("honours an explicit non-food product type over the food default", () => {
    const catalog = generateCatalogFromPrompt(
      baseInput({ prompt: "handmade goods", explicitType: "service" }),
    );
    expect(catalog.category).toBe("agency");
  });

  it("routes physical goods to the retail catalog instead of dishes", () => {
    const catalog = generateCatalogFromPrompt(
      baseInput({ prompt: "boutique clothing store", explicitType: "physical" }),
    );
    expect(catalog.category).toBe("retail");
    expect(catalog.products.length).toBeGreaterThan(0);
    expect(catalog.products.some((p) => p.type === "physical")).toBe(true);
    // A shop must never be offered items from the restaurant catalog.
    expect(
      /biryani|paneer|tikka|dessert|kebab|naan/i.test(
        catalog.products.map((p) => `${p.name} ${p.categoryName}`).join(" "),
      ),
    ).toBe(false);
    for (const p of catalog.products) expect(catalog.categories).toContain(p.categoryName);
  });
});

describe("classifyIndustry — the Agent's business type", () => {
  it("detects each business type from the niche and what the store sells", () => {
    expect(classifyIndustry({ prompt: "", portalNiche: "Restaurant & Food", categoryHint: "restaurant" })).toBe(
      "restaurant",
    );
    expect(
      classifyIndustry({ prompt: "Digital Growth & Funnel Audit", portalNiche: "Professional Services", categoryHint: "services" }),
    ).toBe("agency");
    expect(classifyIndustry({ prompt: "", portalNiche: "Beauty & Wellness", categoryHint: "" })).toBe("salon");
    expect(classifyIndustry({ prompt: "", portalNiche: "Health & Fitness", categoryHint: "" })).toBe("fitness");
    expect(classifyIndustry({ prompt: "", portalNiche: "Retail & Shopping", categoryHint: "" })).toBe("retail");
  });

  it("returns null when the signal is too weak, so the caller decides", () => {
    expect(classifyIndustry({ prompt: "", portalNiche: "Other", categoryHint: "" })).toBeNull();
  });

  it("keeps a restaurant a restaurant even when it mentions digital", () => {
    expect(
      classifyIndustry({ prompt: "restaurant taking digital ordering", portalNiche: "", categoryHint: "" }),
    ).toBe("restaurant");
  });
});

describe("imageForProduct — photo that fits the product", () => {
  it("gives different products different photos", () => {
    expect(imageForProduct("Farmhouse Deluxe Pizza")).not.toBe(imageForProduct("Garlic Butter Naan"));
    expect(imageForProduct("Farmhouse Deluxe Pizza")).toBe(imageForProduct("Margherita Pizza"));
  });

  it("falls back to the product type when the name says nothing", () => {
    expect(imageForProduct("", "menu_item")).not.toBe(imageForProduct("", "service"));
    expect(imageForProduct("zzz-unmatched", "physical")).toMatch(/^https:\/\//);
  });

  it("never returns one of the dead or duplicated image urls", () => {
    const dead = ["photo-1605197154344-979de5df1026", "photo-1576107232684-1279f3908594"];
    const names = ["Gulab Jamun (2 Pcs)", "Peri Peri Loaded Fries", "Dal Makhani Grand", "Jeera Rice with Dal Tadka"];
    for (const name of names) {
      const url = imageForProduct(name, "menu_item");
      expect(url).toMatch(/^https:\/\//);
      expect(dead.some((d) => url.includes(d))).toBe(false);
    }
  });
});

describe("inferProductType — the type a product really is", () => {
  it("reads agency services from the name, not the missing type column", () => {
    // The exact products that shipped as untyped seed data and rendered as food.
    expect(inferProductType("Monthly Retainer")).toBe("service");
    expect(inferProductType("Digital Audit")).toBe("service");
    expect(inferProductType("Campaign Setup")).toBe("service");
  });

  it("reads dishes from the name", () => {
    expect(inferProductType("Butter Chicken")).toBe("menu_item");
    expect(inferProductType("Masala Dosa")).toBe("menu_item");
    expect(inferProductType("Gulab Jamun (2 Pcs)")).toBe("menu_item");
  });

  it("reads digital and physical goods from the name", () => {
    expect(inferProductType("Instagram Reels E-book")).toBe("digital");
    expect(inferProductType("Salon Gift Voucher")).toBe("physical");
  });

  it("falls back to the industry only when the name says nothing", () => {
    expect(inferProductType("", "restaurant")).toBe("menu_item");
    expect(inferProductType("", "agency")).toBe("service");
    expect(inferProductType("zzz-unmatched", "retail")).toBe("physical");
  });

  it("keeps a food name a dish even in an agency store (name beats industry)", () => {
    expect(inferProductType("Client Lunch Buffet", "agency")).toBe("menu_item");
  });
});

describe("describeProduct — relevant copy when a product has none", () => {
  it("tailors the copy to the product, not one sentence for the whole store", () => {
    expect(describeProduct("Monthly Retainer", "service")).toMatch(/monthly|priority|progress/i);
    expect(describeProduct("Digital Audit", "service")).toMatch(/review|action plan/i);
    expect(describeProduct("Instagram Ads Campaign", "service")).toMatch(/campaign|reach|results/i);
  });

  it("never describes a service as food", () => {
    expect(describeProduct("Monthly Retainer", "service")).not.toMatch(/ingredients|freshly prepared/i);
  });

  it("always fits the validator's description cap", () => {
    const names = ["Monthly Retainer", "Digital Audit", "Campaign Setup", "Butter Chicken", "", "zzz-unmatched"];
    const types = ["menu_item", "service", "digital", "physical"] as const;
    for (const name of names) {
      for (const type of types) {
        const copy = describeProduct(name, type);
        expect(copy.length).toBeGreaterThan(0);
        expect(copy.length).toBeLessThanOrEqual(MAX_DESCRIPTION_CHARS);
      }
    }
  });

  it("returns a https url for imagery via the same name+type path", () => {
    expect(imageForProduct("Monthly Retainer", inferProductType("Monthly Retainer"))).toMatch(/^https:\/\//);
    expect(imageForProduct("Monthly Retainer", inferProductType("Monthly Retainer"))).not.toBe(
      imageForProduct("Butter Chicken", "menu_item"),
    );
  });
});

describe("suggested catalog imagery — every product its own live photo", () => {
  it("shares no image between products and ships none of the dead ids", () => {
    const dead = ["photo-1605197154344-979de5df1026", "photo-1576107232684-1279f3908594"];
    const prompts = ["restaurant", "digital marketing agency", "women's salon", "gym trainer", "retail boutique"];
    const seen = new Set<string>();
    for (const prompt of prompts) {
      const catalog = generateCatalogFromPrompt(baseInput({ prompt }));
      expect(catalog.products.length).toBeGreaterThan(0);
      for (const p of catalog.products) {
        expect(dead.some((d) => p.imageUrl.includes(d))).toBe(false);
        expect(seen.has(p.imageUrl)).toBe(false);
        seen.add(p.imageUrl);
      }
    }
  });
});

describe("validateGeneratedProducts — guardrails", () => {
  // Overrides may be deliberately malformed (wrong types) to exercise the validator.
  const item = (overrides: Record<string, unknown> = {}) =>
    ({
      name: "Paneer Tikka",
      description: "Smoky grilled paneer.",
      categoryName: "Starters",
      type: "menu_item",
      price: 249,
      compareAtPrice: 299,
      badges: ["bestseller"],
      imageUrl: "https://images.unsplash.com/photo.jpg",
      suggested: true,
      confidence: 0.9,
      ...overrides,
    }) as unknown;

  it("drops items that duplicate products the store already sells", () => {
    const result = validateGeneratedProducts(
      [item(), item({ name: "PANEER   tikka" })],
      [{ name: "Paneer Tikka" }],
    );    expect(result.products).toHaveLength(0);
    expect(result.droppedDuplicates).toBe(2);
  });

  it("drops duplicates within a single batch", () => {
    const result = validateGeneratedProducts([item(), item({ price: 259 })]);
    expect(result.products).toHaveLength(1);
    expect(result.droppedDuplicates).toBe(1);
  });

  it("clamps prices into the allowed range and drops malformed entries", () => {
    const result = validateGeneratedProducts([
      item({ name: "Too Cheap", price: -50 }),
      item({ name: "Too Pricey", price: PRICE_MAX * 10 }),
      item({ name: "No Price", price: "free" }),
      item({ name: "NaN Price", price: Number.NaN }),
      "not-an-object",
    ]);

    expect(result.products.map((p) => p.name)).toEqual(["Too Cheap", "Too Pricey"]);
    expect(result.products[0].price).toBe(PRICE_MIN);
    expect(result.products[1].price).toBe(PRICE_MAX);
    expect(result.droppedInvalid).toBe(3);
  });

  it("clears a compare-at price that is not actually higher", () => {
    const result = validateGeneratedProducts([
      item({ name: "No Discount", price: 249, compareAtPrice: 199 }),
    ]);
    expect(result.products[0].compareAtPrice).toBeNull();
  });

  it("keeps descriptions under 120 characters", () => {
    const long = "A very tasty dish. ".repeat(20);
    const result = validateGeneratedProducts([item({ description: long })]);
    expect(result.products[0].description.length).toBeLessThanOrEqual(MAX_DESCRIPTION_CHARS);
    expect(result.products[0].description.endsWith("…")).toBe(true);
  });

  it("caps a run at MAX_ITEMS_PER_RUN items", () => {
    const many = Array.from({ length: 40 }, (_, i) => item({ name: `Item ${i}`, price: 100 + i }));
    const result = validateGeneratedProducts(many);
    expect(result.products).toHaveLength(MAX_ITEMS_PER_RUN);
  });

  it("flags low-confidence items and always marks prices as suggested", () => {
    const result = validateGeneratedProducts([
      item({ name: "Sure Thing", confidence: 0.95 }),
      item({ name: "Maybe?", confidence: 0.4 }),
      item({ name: "No Score" }),
    ]);
    expect(result.lowConfidence).toBe(1); // only "Maybe?" is below the 0.7 threshold
    expect(result.products.every((p) => p.suggested)).toBe(true);
  });

  it("filters badges and image URLs to safe values", () => {
    const result = validateGeneratedProducts([
      item({ badges: ["bestseller", "fake-badge", 42], imageUrl: "javascript:alert(1)" }),
    ]);
    expect(result.products[0].badges).toEqual(["bestseller"]);
    expect(result.products[0].imageUrl).toBe("");
  });
});

describe("Claude output parsing", () => {
  const payload = {
    businessCategory: "restaurant",
    categories: ["Starters", "Desserts"],
    products: [{ name: "Gulab Jamun" }],
  };

  it("parses bare JSON", () => {
    expect(parseClaudeCatalog(JSON.stringify(payload))).toMatchObject(payload);
  });

  it("parses JSON wrapped in markdown fences and chatter", () => {
    const text = `Sure! Here is your catalog:\n\`\`\`json\n${JSON.stringify(payload)}\n\`\`\`\nEnjoy!`;
    expect(parseClaudeCatalog(text)).toMatchObject(payload);
  });

  it("rejects malformed or wrong-shaped output", () => {
    expect(() => parseClaudeCatalog("I could not help with that.")).toThrow();
    expect(() => parseClaudeCatalog('{"categories": []}')).toThrow(/products/);
    expect(() => parseClaudeCatalog("{invalid json")).toThrow();
  });
});

describe("generateWithClaude — key handling", () => {
  const original = process.env.ANTHROPIC_API_KEY;

  afterEach(() => {
    if (original === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = original;
  });

  it("returns null without an API key so callers use the built-in engine", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const result = await generateWithClaude({ prompt: "restaurant menu" });
    expect(result).toBeNull();
  });
});
