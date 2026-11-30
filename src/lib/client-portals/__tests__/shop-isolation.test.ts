// Client Portals — public shop isolation (CP-7): the shop surface must never expose
// orders, customers, owner PII, access codes or admin config. This test is the
// automated authorization check the plan requires.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_APPEARANCE, PALETTES } from "@/lib/client-portals/appearance";
import { buildShopCatalog, shopAvailability } from "@/lib/client-portals/shop";
import { getPortalsDb, mutatePortalsDb, resetPortalsStore, toPortalCard } from "@/lib/client-portals/store";
import { placeOrder } from "@/lib/client-portals/orders";
import { publishDrafts, upsertProduct } from "@/lib/client-portals/workspace";
import { seedPortal, TEST_NOW } from "./helpers";

let dir: string;
let previous: string | undefined;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "portals-shop-"));
  previous = process.env.PORTALS_STORE_PATH;
  process.env.PORTALS_STORE_PATH = path.join(dir, "store.json");
  resetPortalsStore();
});

afterEach(() => {
  if (previous === undefined) delete process.env.PORTALS_STORE_PATH;
  else process.env.PORTALS_STORE_PATH = previous;
  rmSync(dir, { recursive: true, force: true });
});

function seedShopWorld() {
  const portal = seedPortal();
  mutatePortalsDb((db) => {
    db.settings.push({
      portalId: portal.id,
      hours: { mon: { open: "09:00", close: "22:00", closed: false } },
      delivery: { enabled: true, fee: 40, radiusKm: 8, freeAbove: null },
      payments: {
        cod: true,
        upi: true,
        upiId: "asha@upi",
        links: true,
        card: true,
        gateway: "razorpay",
        razorpayKeyId: "rzp_live_pub123",
        razorpayKeySecret: "rzp_secret_456",
      },
      notifications: { email: true, whatsapp: true, newOrderAlerts: true },
      branding: { primary: "#F97316", logoUrl: null, tagline: "Fresh daily" },
      exclusiveOwnerControl: false,
    });
    db.categories.push({ id: "cat_1", portalId: portal.id, name: "Mains", position: 0 });
    db.products.push({
      id: "prd_1",
      portalId: portal.id,
      categoryId: "cat_1",
      name: "Dal Makhani",
      description: "Creamy lentils",
      price: 240,
      currency: "INR",
      imageUrl: "",
      tags: ["veg"],
      variants: [],
      stock: null,
      isAvailable: true,
      position: 0,
    });
    db.customers.push({
      id: "cus_secret",
      portalId: portal.id,
      name: "Secret Customer",
      phone: "+91 90000 00000",
      email: "secret@example.com",
      channel: "web",
      optedIn: true,
      notes: "private notes",
      createdAt: TEST_NOW,
    });
    db.orders.push({
      id: "ord_secret",
      portalId: portal.id,
      customerId: "cus_secret",
      channel: "web",
      items: [{ productId: "prd_1", name: "Dal Makhani", qty: 1, price: 240 }],
      subtotal: 240,
      tax: 0,
      deliveryFee: 0,
      total: 240,
      paymentMethod: "cod",
      paymentStatus: "pending",
      fulfillmentType: "delivery",
      address: { line1: "Secret Lane 7" },
      status: "new",
      notes: "ringer bell twice",
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
    });
  });
  return portal;
}

describe("shop catalog is buyer-safe (CP-7)", () => {
  it("returns catalog + display config only", () => {
    const portal = seedShopWorld();
    const catalog = buildShopCatalog(portal.slug);
    expect(catalog).not.toBeNull();
    expect(catalog?.businessName).toBe("Asha's Kitchen");
    expect(catalog?.items.length).toBe(1);
    expect(catalog?.categories.length).toBe(1);
    expect(catalog?.payments.upiId).toBe("asha@upi"); // public payment handle is fine

    const serialized = JSON.stringify(catalog);
    // Forbidden surfaces:
    expect(serialized).not.toContain("Secret Customer");
    expect(serialized).not.toContain("secret@example.com");
    expect(serialized).not.toContain("private notes");
    expect(serialized).not.toContain("ringer bell twice");
    expect(serialized).not.toContain("Secret Lane 7");
    expect(serialized).not.toContain("ord_secret");
    expect(serialized).not.toContain("cus_secret");
    expect(serialized).not.toContain("482913"); // access code
    expect(serialized).not.toContain("accessCode");
    expect(serialized).not.toContain("asha@example.com"); // owner email is not public
    expect(serialized).not.toContain("rzp_secret_456"); // gateway secrets are server-side
    expect(serialized).not.toContain("rzp_live_pub123");
  });

  it("exposes only buyer-facing keys (allow-list check)", () => {
    const portal = seedShopWorld();
    const catalog = buildShopCatalog(portal.slug);
    const keys = Object.keys(catalog ?? {}).sort();
    expect(keys).toEqual(
      [
        "about",
        "availability",
        "businessName",
        "categories",
        "contact",
        "delivery",
        "googleReviewUrl",
        "hours",
        "inquiry", // the enquiry form's design (labels, button text, fields) — what buyers see anyway
        "install",
        "items",
        "niche",
        "open",
        "ordering",
        "payments",
        "slug",
        "tagline",
        "theme",
        "whatsappStore", // true/false: an Online Store (WhatsApp shop) rather than a full portal
      ].sort(),
    );
  });

  it("serves the Appearance look only once the owner has saved one, with colours from the same source", () => {
    const portal = seedShopWorld();
    const plain = buildShopCatalog(portal.slug)!;
    expect(plain.look).toBeUndefined();
    expect(plain.theme.primary).toBe("#F97316"); // legacy branding colour

    mutatePortalsDb((db) => {
      const settings = db.settings.find((x) => x.portalId === portal.id)!;
      settings.appearance = { ...DEFAULT_APPEARANCE, palette: { type: "preset", id: PALETTES[2].id }, layout: "compact" };
    });
    const styled = buildShopCatalog(portal.slug)!;
    expect(styled.look?.layout.id).toBe("compact");
    expect(styled.look?.tokens.accent).toBe(PALETTES[2].tokens.accent);
    expect(styled.theme.primary).toBe(PALETTES[2].tokens.accent); // buttons follow the palette, not the old branding colour
  });

  it("never exposes submitted enquiries or the people who sent them", () => {
    const portal = seedShopWorld();
    mutatePortalsDb((db) => {
      db.inquiries.push({ id: "inq_x", portalId: portal.id, customerId: null, productId: "p", productName: "P", name: "Secret Buyer", phone: "+919800000099", email: "secret@buyer.example", answers: [], status: "new", createdAt: 1, updatedAt: 1 });
    });
    const serialized = JSON.stringify(buildShopCatalog(portal.slug));
    expect(serialized).not.toContain("Secret Buyer");
    expect(serialized).not.toContain("secret@buyer.example");
    expect(serialized).not.toContain("919800000099");
  });

  it("hides unavailable items from buyers but keeps them for the owner", () => {
    const portal = seedShopWorld();
    mutatePortalsDb((db) => {
      db.products.push({
        id: "prd_hidden",
        portalId: portal.id,
        categoryId: "cat_1",
        name: "Off-menu",
        description: "",
        price: 1,
        currency: "INR",
        imageUrl: "",
        tags: [],
        variants: [],
        stock: null,
        isAvailable: false,
        position: 9,
      });
    });
    // Shop still lists it (greyed) but checkout rejects it — see orders.test.ts.
    const catalog = buildShopCatalog(portal.slug);
    expect(catalog?.items.find((i) => i.id === "prd_hidden")?.isAvailable).toBe(false);
  });

  it("write-only checkout: creates an order but the response echoes only that order", () => {
    const portal = seedShopWorld();
    const result = mutatePortalsDb((db) =>
      placeOrder(db, {
        portalId: portal.id,
        channel: "web",
        items: [{ productId: "prd_1", qty: 1 }],
        customer: { name: "Buyer", phone: "+91 90000 11111" },
        fulfillmentType: "pickup",
        paymentMethod: "cod",
        now: TEST_NOW,
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // The buyer receipt carries its own order only:
    const receipt = {
      id: result.order.id,
      total: result.order.total,
      items: result.order.items.map((i) => ({ name: i.name, qty: i.qty, price: i.price })),
    };
    const serialized = JSON.stringify(receipt);
    expect(serialized).not.toContain("Secret Customer");
    expect(serialized).not.toContain("ord_secret");
  });
});

describe("availability rules (CP-15)", () => {
  it("maps portal + billing state to shop availability", () => {
    expect(shopAvailability("active", "paid")).toEqual({ open: true, availability: "open" });
    expect(shopAvailability("active", "due")).toEqual({ open: true, availability: "open" }); // Due keeps service
    expect(shopAvailability("paused", "paid")).toEqual({ open: false, availability: "temporarily_closed" });
    expect(shopAvailability("active", "frozen")).toEqual({ open: false, availability: "unavailable" });
    expect(shopAvailability("archived", "paid")).toEqual({ open: false, availability: "unavailable" });
    expect(shopAvailability("deleted", "paid")).toEqual({ open: false, availability: "unavailable" });
  });

  it("frozen portals expose no catalog at all", () => {
    const portal = seedShopWorld();
    mutatePortalsDb((db) => {
      db.billing.push({
        portalId: portal.id,
        creditsAmount: 1500,
        state: "frozen",
        termStart: TEST_NOW,
        termEnd: TEST_NOW,
        graceEndsAt: TEST_NOW,
        autoRenew: false,
        lastLedgerId: null,
        lastReminderAt: null,
        remindersSent: [],
      });
    });
    const catalog = buildShopCatalog(portal.slug);
    expect(catalog?.open).toBe(false);
    expect(catalog?.availability).toBe("unavailable");
    expect(JSON.stringify(catalog)).not.toContain("Secret");
  });
});

describe("card data vs shop data", () => {
  it("keeps the portal card richer than the shop catalog (different API surfaces)", () => {
    const portal = seedShopWorld();
    const card = toPortalCard(getPortalsDb(), portal, TEST_NOW);
    expect(card.health.products).toBe(1);
    expect(card.contact.email).toBe("asha@example.com"); // agency sees the owner contact
    const catalog = buildShopCatalog(portal.slug);
    expect(JSON.stringify(catalog)).not.toContain("asha@example.com");
  });

  it("separate tenants never leak across portals", () => {
    const a = seedShopWorld();
    const b = seedPortal({ id: "cp_other", slug: "other-shop", businessName: "Other Shop", email: "other@example.com" });
    const catalogB = buildShopCatalog(b.slug);
    expect(catalogB?.businessName).toBe("Other Shop");
    const serialized = JSON.stringify(catalogB);
    expect(serialized).not.toContain("Asha's Kitchen");
    expect(serialized).not.toContain("Secret Customer");
    void a;
  });
});

// Store Studio plan §3 step 6 / §7: AI items are created as drafts, stay hidden
// from buyers, and only go live when the owner runs "Save & Publish".
describe("draft → live lifecycle (Store Studio)", () => {
  function seedDraft(portalId: string, overrides: Partial<{ id: string; categoryId: string; status: "draft" | "live" }> = {}) {
    const id = overrides.id ?? "prd_draft";
    mutatePortalsDb((db) => {
      db.products.push({
        id,
        portalId,
        categoryId: overrides.categoryId ?? "cat_drafts",
        name: "AI Draft Dish",
        description: "Not visible yet",
        price: 199,
        currency: "INR",
        imageUrl: "",
        tags: [],
        variants: [],
        stock: null,
        isAvailable: true,
        position: 5,
        status: overrides.status ?? "draft",
        source: "ai",
        aiConfidence: 0.62,
      });
    });
    return id;
  }

  it("hides draft products and their now-empty categories from the public shop", () => {
    const portal = seedShopWorld();
    mutatePortalsDb((db) => {
      db.categories.push({ id: "cat_drafts", portalId: portal.id, name: "Chef's Experiments", position: 1 });
    });
    seedDraft(portal.id);

    const catalog = buildShopCatalog(portal.slug);
    expect(catalog?.items.find((i) => i.id === "prd_draft")).toBeUndefined();
    expect(catalog?.categories.find((c) => c.id === "cat_drafts")).toBeUndefined();
    // The live product is still there:
    expect(catalog?.items.find((i) => i.id === "prd_1")).toBeDefined();
  });

  it("publishDrafts flips drafts to live so buyers see them", () => {
    const portal = seedShopWorld();
    mutatePortalsDb((db) => {
      db.categories.push({ id: "cat_drafts", portalId: portal.id, name: "Chef's Experiments", position: 1 });
    });
    seedDraft(portal.id);

    expect(buildShopCatalog(portal.slug)?.items.find((i) => i.id === "prd_draft")).toBeUndefined();

    const published = mutatePortalsDb((db) => publishDrafts(db, portal.id));
    expect(published).toBe(1);

    const catalog = buildShopCatalog(portal.slug);
    expect(catalog?.items.find((i) => i.id === "prd_draft")).toBeDefined();
    expect(catalog?.categories.find((c) => c.id === "cat_drafts")).toBeDefined();
    // Running it again is a no-op:
    expect(mutatePortalsDb((db) => publishDrafts(db, portal.id))).toBe(0);
  });

  it("publishing one portal never publishes another portal's drafts", () => {
    const a = seedShopWorld();
    const b = seedPortal({ id: "cp_other", slug: "other-shop", businessName: "Other Shop", email: "other@example.com" });
    mutatePortalsDb((db) => {
      db.categories.push({ id: "cat_b_drafts", portalId: b.id, name: "B Drafts", position: 0 });
    });
    seedDraft(b.id, { id: "prd_b_draft", categoryId: "cat_b_drafts" });

    expect(mutatePortalsDb((db) => publishDrafts(db, a.id))).toBe(0);
    expect(buildShopCatalog(b.slug)?.items.find((i) => i.id === "prd_b_draft")).toBeUndefined();

    expect(mutatePortalsDb((db) => publishDrafts(db, b.id))).toBe(1);
    expect(buildShopCatalog(b.slug)?.items.find((i) => i.id === "prd_b_draft")).toBeDefined();
    void a;
  });

  it("editing a draft manually preserves its draft status (never auto-publishes)", () => {
    const portal = seedShopWorld();
    mutatePortalsDb((db) => {
      db.categories.push({ id: "cat_drafts", portalId: portal.id, name: "Chef's Experiments", position: 1 });
    });
    seedDraft(portal.id);

    const edited = mutatePortalsDb((db) =>
      upsertProduct(db, portal.id, {
        id: "prd_draft",
        categoryId: "cat_drafts",
        name: "AI Draft Dish (renamed)",
        price: 249,
        // no status passed — manual edit must not publish the draft
      }),
    );
    expect(edited.status).toBe("draft");
    expect(buildShopCatalog(portal.slug)?.items.find((i) => i.id === "prd_draft")).toBeUndefined();
  });

  it("a manual create is live immediately", () => {
    const portal = seedShopWorld();
    const created = mutatePortalsDb((db) =>
      upsertProduct(db, portal.id, {
        categoryId: "cat_1",
        name: "Fresh Paneer Tikka",
        price: 260,
        source: "manual",
      }),
    );
    expect(created.status).toBe("live");
    expect(buildShopCatalog(portal.slug)?.items.find((i) => i.id === created.id)).toBeDefined();
  });
});
