// "Pay what you want" on a product: the buyer picks a price inside the seller's range. The server decides what an order is charged.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { placeOrder } from "@/lib/client-portals/orders";
import { pwywError, pwywPrice, pwywRange } from "@/lib/client-portals/pwyw";
import { buildShopCatalog } from "@/lib/client-portals/shop";
import { getPortalsDb, mutatePortalsDb, resetPortalsStore } from "@/lib/client-portals/store";
import type { PortalProduct } from "@/lib/client-portals/types";
import { seedPortal, TEST_NOW } from "./helpers";

describe("the range", () => {
  it("is usable only when on, with a minimum of at least 1 and a maximum above it", () => {
    expect(pwywRange({ enabled: true, min: 350, max: 1000 })).toEqual({ min: 350, max: 1000 });
    expect(pwywRange({ enabled: false, min: 350, max: 1000 })).toBeNull();
    expect(pwywRange({ enabled: true, min: 350, max: 200 })).toBeNull(); // your example: maximum below the minimum
    expect(pwywRange({ enabled: true, min: 0, max: 200 })).toBeNull();
    expect(pwywRange({ enabled: true, min: 100, max: 100 })).toBeNull();
    expect(pwywRange(undefined)).toBeNull();
  });
  it("says why a range can't be saved", () => {
    expect(pwywError({ enabled: true, min: 350, max: 200 })).toMatch(/maximum must be higher/);
    expect(pwywError({ enabled: true, min: 0, max: 200 })).toMatch(/at least ₹1/);
    expect(pwywError({ enabled: true, min: 350, max: 1000 })).toBe("");
    expect(pwywError({ enabled: false, min: 999, max: 1 })).toBe(""); // switched off: nothing to check
  });
});

describe("what one unit costs", () => {
  const on = { enabled: true, min: 350, max: 1000 };
  it("is the normal price for an ordinary product, whatever amount was sent", () => {
    expect(pwywPrice(undefined, 299, 5)).toEqual({ ok: true, price: 299 });
    expect(pwywPrice({ enabled: false, min: 0, max: 0 }, 299, 5)).toEqual({ ok: true, price: 299 });
  });
  it("is the amount the buyer chose, when inside the range", () => {
    expect(pwywPrice(on, 299, 500)).toEqual({ ok: true, price: 500 });
    expect(pwywPrice(on, 299, 350)).toEqual({ ok: true, price: 350 });
    expect(pwywPrice(on, 299, 1000)).toEqual({ ok: true, price: 1000 });
  });
  it("refuses an amount outside the range, or not a number", () => {
    for (const bad of [349, 1001, 0, -5, Number.NaN, "abc"]) expect(pwywPrice(on, 299, bad, "Ebook").ok, String(bad)).toBe(false);
    expect(pwywPrice(on, 299, 100, "Ebook")).toEqual({ ok: false, error: "Choose an amount between ₹350 and ₹1000 for Ebook." });
  });
  it("uses the normal price when it is inside the range and none was sent, else the minimum", () => {
    expect(pwywPrice(on, 500, undefined)).toEqual({ ok: true, price: 500 });
    expect(pwywPrice(on, 299, undefined)).toEqual({ ok: true, price: 350 });
  });
});

describe("an order for a pay-what-you-want product", () => {
  let dir: string;
  let previous: string | undefined;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "pwyw-"));
    previous = process.env.PORTALS_STORE_PATH;
    process.env.PORTALS_STORE_PATH = path.join(dir, "store.json");
    resetPortalsStore();
  });
  afterEach(() => {
    if (previous === undefined) delete process.env.PORTALS_STORE_PATH; else process.env.PORTALS_STORE_PATH = previous;
    rmSync(dir, { recursive: true, force: true });
  });

  const product = (portalId: string, over: Partial<PortalProduct> = {}): PortalProduct => ({
    id: "prd_pw", portalId, categoryId: null, name: "Notion Template", description: "", price: 299, currency: "INR", imageUrl: "", tags: [], variants: [],
    stock: null, isAvailable: true, position: 0, payWhatYouWant: { enabled: true, min: 350, max: 1000 }, ...over,
  });
  const order = (portalId: string, items: { productId: string; qty: number; amount?: number }[]) =>
    mutatePortalsDb((db) => placeOrder(db, { portalId, channel: "web", items, customer: { name: "Ravi", phone: "+91 90000 00001" }, fulfillmentType: "pickup", paymentMethod: "cod", now: TEST_NOW }));

  it("charges the chosen amount and never trusts one outside the range", () => {
    const portal = seedPortal();
    mutatePortalsDb((db) => { db.products.push(product(portal.id)); });
    const ok = order(portal.id, [{ productId: "prd_pw", qty: 2, amount: 600 }]);
    if (!ok.ok) throw new Error(ok.error);
    expect(ok.order.items[0].price).toBe(600);
    expect(ok.order.subtotal).toBe(1200);
    const cheap = order(portal.id, [{ productId: "prd_pw", qty: 1, amount: 1 }]);
    expect(cheap).toEqual({ ok: false, error: "Choose an amount between ₹350 and ₹1000 for Notion Template." });
    expect(getPortalsDb().orders).toHaveLength(1); // the refused order was not recorded
  });

  it("ignores an amount sent for an ordinary product", () => {
    const portal = seedPortal();
    mutatePortalsDb((db) => { db.products.push(product(portal.id, { payWhatYouWant: { enabled: false, min: 0, max: 0 } })); });
    const r = order(portal.id, [{ productId: "prd_pw", qty: 1, amount: 1 }]);
    if (!r.ok) throw new Error(r.error);
    expect(r.order.items[0].price).toBe(299);
  });

  it("never applies in an Online Store that sells: one fixed price, on the shop and on the order", () => {
    const portal = seedPortal({ storeOnly: true });
    mutatePortalsDb((db) => { db.products.push(product(portal.id)); }); // a range saved earlier: 350 to 1000, price 299
    const shop = buildShopCatalog(portal.slug);
    expect(shop?.items.find((i) => i.id === "prd_pw")?.pwyw).toBeUndefined();
    const r = order(portal.id, [{ productId: "prd_pw", qty: 1, amount: 299 }]); // 299 is outside the range, yet it is the price
    if (!r.ok) throw new Error(r.error);
    expect(r.order.items[0].price).toBe(299);
    const tamper = order(portal.id, [{ productId: "prd_pw", qty: 1, amount: 5 }]); // an amount from the browser is ignored
    if (!tamper.ok) throw new Error(tamper.error);
    expect(tamper.order.items[0].price).toBe(299);
  });

  it("shows the range on the public shop, and only for a usable range", () => {
    const portal = seedPortal();
    mutatePortalsDb((db) => {
      db.products.push(product(portal.id), product(portal.id, { id: "prd_bad", payWhatYouWant: { enabled: true, min: 350, max: 200 } }), product(portal.id, { id: "prd_plain", payWhatYouWant: undefined }));
    });
    const catalog = buildShopCatalog(portal.slug);
    const by = (id: string) => catalog?.items.find((i) => i.id === id);
    expect(by("prd_pw")?.pwyw).toEqual({ min: 350, max: 1000 });
    expect(by("prd_bad")?.pwyw).toBeUndefined();
    expect(by("prd_plain")?.pwyw).toBeUndefined();
  });
});
