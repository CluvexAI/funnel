// Client Portals — order capture (shop/WhatsApp) and notification delivery (CP-7, CP-10, CP-13).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { canTransition, placeOrder, transitionOrder } from "@/lib/client-portals/orders";
import {
  flushNotificationQueue,
  queuePortalNotifications,
  RESEND_RATE_LIMIT,
  resendPortalNotifications,
} from "@/lib/client-portals/notifications";
import { captureWhatsappOrder, connectWhatsapp, syncWhatsappCatalog } from "@/lib/client-portals/whatsapp";
import { getPortalsDb, mutatePortalsDb, resetPortalsStore } from "@/lib/client-portals/store";
import type { PortalProduct } from "@/lib/client-portals/types";
import { seedPortal, TEST_NOW } from "./helpers";

let dir: string;
let previous: string | undefined;

function seedProducts(portalId: string): PortalProduct[] {
  const products: PortalProduct[] = [
    {
      id: "prd_1",
      portalId,
      categoryId: null,
      name: "Butter Naan",
      description: "Tandoor-baked",
      price: 45,
      currency: "INR",
      imageUrl: "",
      tags: ["veg"],
      variants: [],
      stock: null,
      isAvailable: true,
      position: 0,
    },
    {
      id: "prd_2",
      portalId,
      categoryId: null,
      name: "Butter Chicken",
      description: "Classic",
      price: 320,
      currency: "INR",
      imageUrl: "https://img.example/bc.jpg",
      tags: ["non-veg"],
      variants: [],
      stock: null,
      isAvailable: true,
      position: 1,
    },
    {
      id: "prd_3",
      portalId,
      categoryId: null,
      name: "Hidden Special",
      description: "",
      price: 999,
      currency: "INR",
      imageUrl: "",
      tags: [],
      variants: [],
      stock: null,
      isAvailable: false,
      position: 2,
    },
  ];
  mutatePortalsDb((db) => {
    db.products.push(...products);
    db.settings.push({
      portalId,
      hours: {},
      delivery: { enabled: true, fee: 40, radiusKm: 8, freeAbove: 500 },
      payments: { cod: true, upi: true, upiId: "asha@upi", links: true },
      notifications: { email: true, whatsapp: true, newOrderAlerts: true },
      branding: { primary: "#F97316", logoUrl: null, tagline: "Fresh daily" },
      exclusiveOwnerControl: false,
    });
  });
  return products;
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "portals-orders-"));
  previous = process.env.PORTALS_STORE_PATH;
  process.env.PORTALS_STORE_PATH = path.join(dir, "store.json");
  resetPortalsStore();
});

afterEach(() => {
  if (previous === undefined) delete process.env.PORTALS_STORE_PATH;
  else process.env.PORTALS_STORE_PATH = previous;
  rmSync(dir, { recursive: true, force: true });
});

describe("placeOrder", () => {
  it("computes totals with the delivery fee and free-above rule", () => {
    const portal = seedPortal();
    seedProducts(portal.id);

    const small = mutatePortalsDb((db) =>
      placeOrder(db, {
        portalId: portal.id,
        channel: "web",
        items: [{ productId: "prd_1", qty: 2 }],
        customer: { name: "Ravi", phone: "+91 90000 00001" },
        fulfillmentType: "delivery",
        paymentMethod: "cod",
        now: TEST_NOW,
      }),
    );
    expect(small.ok).toBe(true);
    if (!small.ok) return;
    expect(small.order.subtotal).toBe(90);
    expect(small.order.deliveryFee).toBe(40); // below ₹500 threshold
    expect(small.order.total).toBe(130);

    const big = mutatePortalsDb((db) =>
      placeOrder(db, {
        portalId: portal.id,
        channel: "web",
        items: [{ productId: "prd_2", qty: 2 }],
        customer: { name: "Ravi", phone: "+91 90000 00001" },
        fulfillmentType: "delivery",
        paymentMethod: "cod",
        now: TEST_NOW,
      }),
    );
    if (!big.ok) throw new Error("order failed");
    expect(big.order.deliveryFee).toBe(0); // ₹640 ≥ ₹500 → free delivery

    const pickup = mutatePortalsDb((db) =>
      placeOrder(db, {
        portalId: portal.id,
        channel: "web",
        items: [{ productId: "prd_1", qty: 1 }],
        customer: { name: "Ravi", phone: "+91 90000 00001" },
        fulfillmentType: "pickup",
        paymentMethod: "upi",
        now: TEST_NOW,
      }),
    );
    if (!pickup.ok) throw new Error("order failed");
    expect(pickup.order.deliveryFee).toBe(0);
  });

  it("rejects unavailable items and empty carts", () => {
    const portal = seedPortal();
    seedProducts(portal.id);
    const hidden = mutatePortalsDb((db) =>
      placeOrder(db, {
        portalId: portal.id,
        channel: "web",
        items: [{ productId: "prd_3", qty: 1 }],
        customer: { name: "Ravi", phone: "+91 90000 00002" },
        fulfillmentType: "pickup",
        paymentMethod: "cod",
        now: TEST_NOW,
      }),
    );
    expect(hidden.ok).toBe(false);

    const empty = mutatePortalsDb((db) =>
      placeOrder(db, {
        portalId: portal.id,
        channel: "web",
        items: [],
        customer: { name: "Ravi", phone: "+91 90000 00002" },
        fulfillmentType: "pickup",
        paymentMethod: "cod",
        now: TEST_NOW,
      }),
    );
    expect(empty.ok).toBe(false);
    expect(getPortalsDb().orders.length).toBe(0);
  });

  it("upserts the customer by phone across channels", () => {
    const portal = seedPortal();
    seedProducts(portal.id);
    mutatePortalsDb((db) => {
      placeOrder(db, {
        portalId: portal.id,
        channel: "web",
        items: [{ productId: "prd_1", qty: 1 }],
        customer: { name: "Ravi", phone: "+91 90000 00003" },
        fulfillmentType: "pickup",
        paymentMethod: "cod",
        now: TEST_NOW,
      });
      placeOrder(db, {
        portalId: portal.id,
        channel: "whatsapp",
        items: [{ productId: "prd_2", qty: 1 }],
        customer: { name: "Ravi Kumar", phone: "+91 90000 00003" },
        fulfillmentType: "pickup",
        paymentMethod: "cod",
        now: TEST_NOW + 1000,
      });
    });
    const db = getPortalsDb();
    expect(db.customers.length).toBe(1);
    expect(db.customers[0].name).toBe("Ravi Kumar"); // latest name wins
    expect(db.orders.length).toBe(2);
  });

  it("alerts the owner on new orders (inapp + WhatsApp)", () => {
    const portal = seedPortal();
    seedProducts(portal.id);
    mutatePortalsDb((db) => {
      placeOrder(db, {
        portalId: portal.id,
        channel: "web",
        items: [{ productId: "prd_1", qty: 1 }],
        customer: { name: "Ravi", phone: "+91 90000 00004" },
        fulfillmentType: "pickup",
        paymentMethod: "cod",
        now: TEST_NOW,
      });
    });
    const log = getPortalsDb().notifications;
    expect(log.some((n) => n.template === "new_order")).toBe(true);
    expect(log.some((n) => n.template === "new_order_owner")).toBe(true);
  });
});

describe("order transitions", () => {
  it("follows New → Confirmed → Preparing → Ready → Delivered", () => {
    const portal = seedPortal();
    seedProducts(portal.id);
    let orderId = "";
    mutatePortalsDb((db) => {
      const result = placeOrder(db, {
        portalId: portal.id,
        channel: "web",
        items: [{ productId: "prd_1", qty: 1 }],
        customer: { name: "Ravi", phone: "+91 90000 00005" },
        fulfillmentType: "pickup",
        paymentMethod: "cod",
        now: TEST_NOW,
      });
      if (result.ok) orderId = result.order.id;
    });

    for (const to of ["confirmed", "preparing", "ready", "delivered"] as const) {
      mutatePortalsDb((db) => {
        const result = transitionOrder(db, orderId, to, TEST_NOW);
        expect(result.ok).toBe(true);
      });
    }
    expect(getPortalsDb().orders[0].status).toBe("delivered");
    expect(getPortalsDb().orders[0].paymentStatus).toBe("paid"); // COD collected on delivery

    const jump = mutatePortalsDb((db) => transitionOrder(db, orderId, "new", TEST_NOW));
    expect(jump.ok).toBe(false); // can't move back from delivered
    expect(canTransition("new", "cancelled")).toBe(true);
    expect(canTransition("delivered", "cancelled")).toBe(false);
  });
});

describe("WhatsApp store adapter (CP-13)", () => {
  it("connects a number with simulated Cloud API credentials", () => {
    const portal = seedPortal();
    const result = mutatePortalsDb((db) =>
      connectWhatsapp(db, {
        portalId: portal.id,
        waNumber: "+91 98765 43210",
        agencyId: "agency_demo",
        actorId: "u_admin",
        now: TEST_NOW,
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.store.status).toBe("connected");
    expect(result.store.wabaId.startsWith("waba_sim_")).toBe(true);
    // tokens are encrypted at rest
    expect(result.store.tokenEnc).not.toContain("EAAG");
    expect(getPortalsDb().audit.some((a) => a.action === "whatsapp.connected")).toBe(true);
  });

  it("syncs the catalog with per-item results", () => {
    const portal = seedPortal();
    seedProducts(portal.id);
    mutatePortalsDb((db) =>
      connectWhatsapp(db, { portalId: portal.id, waNumber: "+91 98765 43210", agencyId: "agency_demo", actorId: "u_admin", now: TEST_NOW }),
    );
    const result = mutatePortalsDb((db) =>
      syncWhatsappCatalog(db, { portalId: portal.id, agencyId: "agency_demo", actorId: "u_admin", now: TEST_NOW }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.results.length).toBe(3);
    expect(result.results.filter((r) => r.ok).length).toBe(2); // hidden item fails
  });

  it("captures a WhatsApp conversation order into the portal", () => {
    const portal = seedPortal();
    seedProducts(portal.id);
    const result = mutatePortalsDb((db) =>
      captureWhatsappOrder(db, {
        portalId: portal.id,
        customerName: "Meera",
        customerPhone: "+91 90000 00006",
        items: [{ productId: "prd_2", qty: 1 }],
        fulfillmentType: "delivery",
        paymentMethod: "upi",
        address: { line1: "4 Park Street", city: "Kolkata", zip: "700016" },
        agencyId: "agency_demo",
        now: TEST_NOW,
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.order.channel).toBe("whatsapp");
    expect(getPortalsDb().orders[0].channel).toBe("whatsapp");
    expect(getPortalsDb().customers[0].optedIn).toBe(true); // WhatsApp implies opt-in
  });
});

describe("notifications (CP-10)", () => {
  it("sends links and the code as SEPARATE messages on both channels", () => {
    const portal = seedPortal();
    mutatePortalsDb((db) => queuePortalNotifications(db, portal, TEST_NOW, "http://localhost:3000"));
    const log = getPortalsDb().notifications;
    expect(log.length).toBe(4);
    const codeMessages = log.filter((n) => n.template === "portal_ready_code");
    const linkMessages = log.filter((n) => n.template === "portal_ready_links");
    expect(codeMessages.length).toBe(2);
    expect(linkMessages.length).toBe(2);
    // the code body never carries the plaintext code
    for (const n of codeMessages) expect(n.body).not.toContain("482913");
  });

  it("flush moves queued → delivered with provider IDs", () => {
    const portal = seedPortal();
    mutatePortalsDb((db) => queuePortalNotifications(db, portal, TEST_NOW, "http://localhost:3000"));
    expect(getPortalsDb().notifications.every((n) => n.status === "queued")).toBe(true);
    const sent = flushNotificationQueue(TEST_NOW + 1000);
    expect(sent).toBe(4);
    const log = getPortalsDb().notifications;
    expect(log.every((n) => n.status === "delivered")).toBe(true);
    expect(log.every((n) => n.providerMessageId != null)).toBe(true);
    expect(log.every((n) => n.deliveredAt === TEST_NOW + 1000)).toBe(true);
  });

  it("fails cleanly when the WhatsApp recipient isn't a phone number", () => {
    const portal = seedPortal({ phone: "not-a-phone" });
    mutatePortalsDb((db) => queuePortalNotifications(db, portal, TEST_NOW, "http://localhost:3000"));
    flushNotificationQueue(TEST_NOW);
    const log = getPortalsDb().notifications;
    const wa = log.filter((n) => n.channel === "whatsapp");
    expect(wa.every((n) => n.status === "failed")).toBe(true);
    expect(wa[0].error).toBeTruthy();
  });

  it("rate-limits resend to 5 per hour", () => {
    const portal = seedPortal();
    for (let i = 0; i < RESEND_RATE_LIMIT; i++) {
      expect(resendPortalNotifications(portal.id, TEST_NOW).ok).toBe(true);
    }
    const blocked = resendPortalNotifications(portal.id, TEST_NOW);
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toContain("limit");
    // after the window passes, resend works again
    expect(resendPortalNotifications(portal.id, TEST_NOW + 2 * 3600_000).ok).toBe(true);
  });
});
