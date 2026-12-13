// Starter products for an Online Store: researched first, prepared from what the shop sells, filtered by what the business does not offer.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BusinessProfile, ResearchInput } from "@/lib/client-portals/business-profile";
import type { GenerateFn } from "@/lib/client-portals/catalogue";
import { createOnlineStore } from "@/lib/client-portals/online-store";
import { prepareStoreCatalogue } from "@/lib/client-portals/online-store-catalogue";
import { getPortalsDb, mutatePortalsDb, resetPortalsStore } from "@/lib/client-portals/store";

const profile = (over: Partial<BusinessProfile> = {}): BusinessProfile => ({
  gmbCategory: "Sweet shop", gmbTypes: [], website: "", offerings: ["Kaju katli", "Barfi"], notOffered: ["Home delivery box"], summary: "", sources: ["prompt", "gmb"],
  confidence: 0.6, gmbCategoryId: null, details: { phone: "", address: "", city: "", state: "", zip: "" }, ...over,
});
const item = (name: string) => ({ name, description: `${name}, made fresh`, categoryName: "Popular", type: "menu_item" as const, price: 499, compareAtPrice: 599, badges: ["bestseller"], imageUrl: "", confidence: 0.9 });
const gen = (names: string[]): GenerateFn => async () => ({ engine: "claude", catalog: { category: "retail", categories: ["Popular"], products: names.map(item) } as never });

describe("preparing starter products", () => {
  it("researches the business first, then prepares products from what it sells, dropping what the business does not offer", async () => {
    const research = vi.fn(async (_i: ResearchInput) => profile());
    const out = await prepareStoreCatalogue(
      { storeName: "Sharma Sweets", sells: "Sweets", city: "Pune" },
      { research, generate: gen(["Kaju Katli Box", "Motichoor Ladoo", "Home Delivery Box", "Rasgulla Tin"]) },
    );
    expect(research).toHaveBeenCalledTimes(1);
    expect(research.mock.calls[0][0]).toMatchObject({ businessName: "Sharma Sweets", city: "Pune" });
    const names = out.prepared!.products.map((p) => p.name);
    expect(names).toEqual(expect.arrayContaining(["Kaju Katli Box", "Motichoor Ladoo", "Rasgulla Tin"]));
    expect(names).not.toContain("Home Delivery Box"); // the research says the business does not offer it
  });

  it("answers no products (not an error) when too few usable ones come back", async () => {
    const out = await prepareStoreCatalogue({ storeName: "Sharma Sweets", sells: "Sweets", city: "Pune" }, { research: async () => profile(), generate: gen(["Only One"]) });
    expect(out.prepared).toBeNull();
    expect(out.detail).toMatch(/template-fallback/);
  });

  it("still prepares products when the research fails", async () => {
    const out = await prepareStoreCatalogue(
      { storeName: "Sharma Sweets", sells: "Sweets", city: "Pune" },
      { research: async () => { throw new Error("Google is down"); }, generate: gen(["Kaju Katli Box", "Motichoor Ladoo", "Rasgulla Tin"]) },
    );
    expect(out.prepared?.products).toHaveLength(3);
  });

  it("does nothing without a store name", async () => {
    const generate = vi.fn(gen(["A", "B", "C"]));
    const out = await prepareStoreCatalogue({ storeName: "  ", sells: "", city: "" }, { research: async () => profile(), generate });
    expect(out.prepared).toBeNull();
    expect(generate).not.toHaveBeenCalled();
  });
});

describe("a store made with starter products", () => {
  let dir: string;
  let previous: string | undefined;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "os-starter-"));
    previous = process.env.PORTALS_STORE_PATH;
    process.env.PORTALS_STORE_PATH = path.join(dir, "portals.json");
    resetPortalsStore();
  });
  afterEach(() => {
    if (previous === undefined) delete process.env.PORTALS_STORE_PATH; else process.env.PORTALS_STORE_PATH = previous;
    rmSync(dir, { recursive: true, force: true });
  });

  it("gets its categories, products, discount prices and badges, even on a blank template", async () => {
    const out = await prepareStoreCatalogue({ storeName: "Sharma Sweets", sells: "Sweets", city: "Pune" }, { research: async () => profile(), generate: gen(["Kaju Katli Box", "Motichoor Ladoo", "Rasgulla Tin"]) });
    const r = mutatePortalsDb((db) => createOnlineStore(db, {
      snapshotId: "snap_blank", storeName: "Sharma Sweets", sells: "Sweets", city: "Pune", whatsapp: "+919876543210", ownerName: "Asha", email: "a@example.com",
      includeSampleData: true, preparedCatalogue: out.prepared, idempotencyKey: "k1", agencyId: "rs_1", actorId: "u_1", now: Date.now(),
    }));
    if (!r.ok) throw new Error(r.errors.join(" "));
    const db = getPortalsDb();
    const products = db.products.filter((p) => p.portalId === r.portal.id);
    expect(products.map((p) => p.name).sort()).toEqual(["Kaju Katli Box", "Motichoor Ladoo", "Rasgulla Tin"]);
    expect(db.categories.filter((c) => c.portalId === r.portal.id).map((c) => c.name)).toContain("Popular");
    expect(products[0]).toMatchObject({ price: 499, compareAtPrice: 599, badges: ["bestseller"] });
  });
});
