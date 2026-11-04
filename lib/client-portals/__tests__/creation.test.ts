// Client Portals — creation transaction (CP-1): atomic, idempotent, Due fallback.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPortal, createPortalStandalone, patchPortal, type CreatePortalInput } from "@/lib/client-portals/creation";
import { findBilling, getPortalsDb, resetPortalsStore, SEED_CREDIT_BALANCE, mutatePortalsDb } from "@/lib/client-portals/store";

const NOW = new Date(2026, 9, 29, 12, 0, 0).getTime();
const DAY = 86_400_000;

let dir: string;
let previous: string | undefined;

function input(overrides: Partial<CreatePortalInput> = {}): CreatePortalInput {
  return {
    snapshotId: "snap_tpl_015",
    firstName: "Anushree",
    lastName: "Sharma",
    email: "anushree@example.com",
    businessName: "Anushree's Fine Dine",
    niche: "Restaurant & Food",
    phone: "+91 98765 43210",
    website: "",
    timezone: "Asia/Kolkata",
    address: "21 MG Road",
    city: "Bengaluru",
    state: "Karnataka",
    country: "India",
    zip: "560001",
    includeSampleData: true,
    accountType: "business",
    idempotencyKey: "create-1",
    agencyId: "agency_demo",
    actorId: "u_admin",
    now: NOW,
    ...overrides,
  };
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "portals-create-"));
  previous = process.env.PORTALS_STORE_PATH;
  process.env.PORTALS_STORE_PATH = path.join(dir, "store.json");
  resetPortalsStore();
});

afterEach(() => {
  if (previous === undefined) delete process.env.PORTALS_STORE_PATH;
  else process.env.PORTALS_STORE_PATH = previous;
  rmSync(dir, { recursive: true, force: true });
});

describe("paid creation (balance ≥ price)", () => {
  it("charges 1,500 credits and writes the ledger row", () => {
    // Seed covers 1,500? No — seed is 1,240 (plan §2); top up first to test the paid path.
    mutatePortalsDb((db) => {
      db.creditBalance = 2000;
    });
    const result = createPortalStandalone(input());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.charged).toBe(1500);
    expect(result.billingState).toBe("paid");
    expect(result.portal.slug).toBe("anushree-s-fine-dine");
    expect(result.portal.codeDigits).toBe(6);

    const db = getPortalsDb();
    expect(db.creditBalance).toBe(500);
    const charge = db.creditLedger.find((e) => e.idempotencyKey === "create:create-1");
    expect(charge?.amount).toBe(-1500);
    expect(charge?.portalId).toBe(result.portal.id);

    const billing = findBilling(db, result.portal.id);
    expect(billing?.state).toBe("paid");
    expect(billing?.termEnd).toBeGreaterThan(NOW + 360 * DAY);
  });

  it("clones the snapshot incl. sample data and settings (CP-9)", () => {
    mutatePortalsDb((db) => {
      db.creditBalance = 2000;
    });
    const result = createPortalStandalone(input());
    if (!result.ok) throw new Error("create failed");
    const db = getPortalsDb();
    const products = db.products.filter((p) => p.portalId === result.portal.id);
    expect(products.length).toBeGreaterThan(3); // restaurant sample menu
    expect(products.map((p) => p.name)).toContain("Butter Chicken");
    expect(db.settings.some((s) => s.portalId === result.portal.id)).toBe(true);
    expect(db.apps.some((a) => a.portalId === result.portal.id)).toBe(true);
    expect(db.whatsappTemplates.some((t) => t.portalId === result.portal.id)).toBe(true);
    // Variables substituted in templates
    const tpl = db.whatsappTemplates.find((t) => t.portalId === result.portal.id);
    expect(tpl?.body).not.toContain("{{business_name}}");
  });

  it("skips sample data when the toggle is off", () => {
    mutatePortalsDb((db) => {
      db.creditBalance = 2000;
    });
    const result = createPortalStandalone(input({ includeSampleData: false }));
    if (!result.ok) throw new Error("create failed");
    expect(getPortalsDb().products.filter((p) => p.portalId === result.portal.id).length).toBe(0);
  });
});

describe("Due creation (balance < price, D1)", () => {
  it("creates the portal as Due with a 30-day grace and charges nothing", () => {
    const result = createPortalStandalone(input()); // seed balance is 1,240 < 1,500
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.charged).toBe(0);
    expect(result.billingState).toBe("due");
    expect(result.card.displayState).toBe(`due:30`);

    const db = getPortalsDb();
    expect(db.creditBalance).toBe(SEED_CREDIT_BALANCE); // untouched
    const billing = findBilling(db, result.portal.id);
    expect(billing?.graceEndsAt).toBe(NOW + 30 * DAY);
  });

  it("shows the Due banner data on the card (pay button amount + deadline)", () => {
    const result = createPortalStandalone(input());
    if (!result.ok) throw new Error("create failed");
    expect(result.card.billing.creditsAmount).toBe(1500);
    expect(result.card.billing.graceEndsAt).toBe(NOW + 30 * DAY);
    expect(result.card.billing.daysLeft).toBe(30);
  });
});

describe("idempotency (CP-1)", () => {
  it("replays the same key without creating a second portal or charging again", () => {
    mutatePortalsDb((db) => {
      db.creditBalance = 2000;
    });
    const first = createPortalStandalone(input({ idempotencyKey: "same-key" }));
    const second = createPortalStandalone(input({ idempotencyKey: "same-key" }));
    expect(first.ok && !first.replay).toBe(true);
    expect(second.ok && second.replay).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(second.portal.id).toBe(first.portal.id);
    expect(getPortalsDb().portals.length).toBe(1);
    expect(getPortalsDb().creditBalance).toBe(500); // charged exactly once
    expect(getPortalsDb().creditLedger.filter((e) => e.type === "charge").length).toBe(1);
  });
});

describe("validation & slugs", () => {
  it("rejects invalid input before anything is written", () => {
    const result = createPortalStandalone(input({ email: "not-an-email" }));
    expect(result.ok).toBe(false);
    expect(getPortalsDb().portals.length).toBe(0);
    expect(getPortalsDb().creditBalance).toBe(SEED_CREDIT_BALANCE);
  });

  it("applies numeric suffixes on slug collisions", () => {
    const first = createPortalStandalone(input({ includeSampleData: false }));
    const second = createPortalStandalone(input({ idempotencyKey: "create-2", includeSampleData: false }));
    if (!first.ok || !second.ok) throw new Error("create failed");
    expect(first.portal.slug).toBe("anushree-s-fine-dine");
    expect(second.portal.slug).toBe("anushree-s-fine-dine-2");
  });

  it("respects an explicit custom link name", () => {
    const result = createPortalStandalone(input({ slug: "fine-dine-bengaluru" }));
    if (!result.ok) throw new Error("create failed");
    expect(result.portal.slug).toBe("fine-dine-bengaluru");
  });

  it("honours the 4-digit code setting (D5)", () => {
    const result = createPortalStandalone(input({ codeDigits: 4 }));
    if (!result.ok) throw new Error("create failed");
    expect(result.portal.codeDigits).toBe(4);
    expect(result.card.codeDigits).toBe(4);
  });
});

describe("slug rename keeps a 90-day redirect (CP-2)", () => {
  it("records the old slug and reports slugChanged", () => {
    const created = createPortalStandalone(input({ includeSampleData: false }));
    if (!created.ok) throw new Error("create failed");
    const patched = mutatePortalsDb((db) =>
      patchPortal(db, created.portal.id, { slug: "new-name-here" }, NOW + DAY),
    );
    expect(patched.ok && patched.slugChanged).toBe(true);
    const db = getPortalsDb();
    const portal = db.portals[0];
    expect(portal.slug).toBe("new-name-here");
    expect(portal.previousSlugs).toEqual([{ slug: "anushree-s-fine-dine", until: NOW + DAY + 90 * DAY }]);
    expect(db.audit.some((a) => a.action === "portal.slug_changed")).toBe(true);
  });

  it("refuses a reserved or duplicate custom link name", () => {
    const first = createPortalStandalone(input({ slug: "taken-name", includeSampleData: false }));
    const second = createPortalStandalone(input({ idempotencyKey: "create-2", includeSampleData: false }));
    if (!first.ok || !second.ok) throw new Error("create failed");
    const reserved = mutatePortalsDb((db) => patchPortal(db, second.portal.id, { slug: "admin" }, NOW));
    expect(reserved.ok).toBe(false);
    const dup = mutatePortalsDb((db) => patchPortal(db, second.portal.id, { slug: "taken-name" }, NOW));
    expect(dup.ok).toBe(false);
    // A no-op rename to the current slug stays harmless.
    const noop = mutatePortalsDb((db) => patchPortal(db, second.portal.id, { slug: second.portal.slug }, NOW));
    expect(noop.ok).toBe(true);
  });
});

describe("notifications queued after commit (CP-10)", () => {
  it("queues link + separate code messages on email and WhatsApp", () => {
    const result = createPortalStandalone(input());
    if (!result.ok) throw new Error("create failed");
    const log = getPortalsDb().notifications.filter((n) => n.portalId === result.portal.id);
    const templates = log.map((n) => `${n.channel}:${n.template}`);
    expect(templates).toContain("email:portal_ready_links");
    expect(templates).toContain("email:portal_ready_code");
    expect(templates).toContain("whatsapp:portal_ready_links");
    expect(templates).toContain("whatsapp:portal_ready_code");
  });
});

describe("create in an open mutation", () => {
  it("works inside a caller-owned transaction", () => {
    let id = "";
    mutatePortalsDb((db) => {
      db.creditBalance = 2000;
      const result = createPortal(db, input());
      if (result.ok) id = result.portal.id;
    });
    expect(id).not.toBe("");
  });
});
