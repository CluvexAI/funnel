// AI Content Agent — offline guarantees: the builtin copy engine always fills
// tagline/story/highlights, imagery falls back to designed SVG art, and the brand
// video flow degrades to null without FAL_KEY. Deliberately network-free — every
// provider key is stripped in beforeEach so the fallback engines are what runs.

import { beforeEach, describe, expect, it } from "vitest";
import {
  generateBrandVideo,
  generateStoreContent,
  generateStoreImage,
} from "@/lib/client-portals/ai-content";

beforeEach(() => {
  // A bare server must produce usable content — no provider keys allowed here.
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.OPENAI_API_KEY;
  delete process.env.FAL_KEY;
});

const RESTAURANT = {
  businessName: "Sharma's Kitchen",
  niche: "restaurant",
  city: "Pune",
  prompt: "North Indian restaurant, family recipes, biryani and kebabs",
  products: [
    { name: "Dum Biryani", type: "menu_item" },
    { name: "Paneer Tikka", type: "menu_item" },
    { name: "Gulab Jamun", type: "menu_item" },
  ],
};

const AGENCY = {
  businessName: "Pixel & Co",
  niche: "digital marketing agency",
  city: "Bengaluru",
  prompt: "digital marketing agency doing SEO retainers and ad campaigns",
  products: [{ name: "SEO Retainer", type: "service" }],
};

describe("generateStoreContent — builtin engine", () => {
  it("fills tagline, story and highlights with real copy", async () => {
    const draft = await generateStoreContent(RESTAURANT);

    expect(draft.engine).toBe("builtin");
    expect(draft.tagline.length).toBeGreaterThan(0);
    expect(draft.tagline.length).toBeLessThanOrEqual(60);
    // Story is "2–4 warm sentences worth of text", not a stub.
    expect(draft.story.length).toBeGreaterThan(80);
    expect((draft.story.match(/[.!?]/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(draft.highlights.length).toBeGreaterThanOrEqual(3);
    for (const chip of draft.highlights) {
      expect(chip.length).toBeGreaterThan(0);
      expect(chip.length).toBeLessThanOrEqual(40);
    }
  });

  it("aligns productCopy 1:1 with the input products", async () => {
    const draft = await generateStoreContent(RESTAURANT);

    expect(draft.productCopy.map((p) => p.name)).toEqual(RESTAURANT.products.map((p) => p.name));
    for (const copy of draft.productCopy) {
      expect(copy.description.length).toBeGreaterThan(0);
      expect(copy.description.length).toBeLessThanOrEqual(120);
      expect(copy.badges.every((b) => ["bestseller", "chefs_pick", "new"].includes(b))).toBe(true);
      expect(copy.badges.length).toBeLessThanOrEqual(2);
    }
  });

  it("writes different story wording per industry (restaurant vs agency)", async () => {
    const food = await generateStoreContent(RESTAURANT);
    const agency = await generateStoreContent(AGENCY);

    expect(food.story).not.toBe(agency.story);
    expect(/kitchen|plate|dish|cook|menu|flavour/i.test(food.story)).toBe(true);
    expect(/growth|strateg|client|result|number/i.test(agency.story)).toBe(true);
    expect(food.tagline).not.toBe(agency.tagline);
  });

  it("handles a store with no products without empty copy", async () => {
    const draft = await generateStoreContent({ ...AGENCY, products: [] });

    expect(draft.tagline.length).toBeGreaterThan(0);
    expect(draft.story.length).toBeGreaterThan(0);
    expect(draft.highlights.length).toBeGreaterThanOrEqual(3);
    expect(draft.productCopy).toEqual([]);
  });
});

describe("generateStoreImage — art fallback", () => {
  it("returns designed SVG art when OPENAI_API_KEY is unset", async () => {
    const art = await generateStoreImage({
      kind: "product",
      name: "Dum Biryani",
      type: "menu_item",
      businessName: RESTAURANT.businessName,
      niche: RESTAURANT.niche,
    });

    expect(art.engine).toBe("art");
    expect(art.url.startsWith("data:image/svg+xml")).toBe(true);
    // The data URL must decode to a real <svg> document — never a gray stub.
    const svg = Buffer.from(art.url.slice(art.url.indexOf(",") + 1), "base64").toString("utf8");
    expect(svg).toContain("<svg");
    expect(svg).toContain("</svg>");
  });

  it("keeps the art data URL under 200KB and deterministic per name", async () => {
    const opts = {
      kind: "cover" as const,
      name: "Sharma's Kitchen",
      businessName: RESTAURANT.businessName,
      niche: RESTAURANT.niche,
    };
    const first = await generateStoreImage(opts);
    const second = await generateStoreImage(opts);

    expect(first.url.length).toBeLessThanOrEqual(200 * 1024);
    expect(first.url).toBe(second.url);
  });
});

describe("generateBrandVideo — graceful degradation", () => {
  it("returns null without FAL_KEY instead of throwing", async () => {
    await expect(
      generateBrandVideo({
        businessName: RESTAURANT.businessName,
        niche: RESTAURANT.niche,
        prompt: "warm family kitchen, slow camera move",
      }),
    ).resolves.toBeNull();
  });
});
