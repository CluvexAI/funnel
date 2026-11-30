// The Parity Contract (Kaltivater Groups as the reference): every portal created
// from any category must come out with all 26 modules; provisioners only fill
// what is missing; failures leave nothing behind and send nothing.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CATEGORIES, categoryById, classifyCategory, snapshotIdForCategory, type CategoryId } from "../categories";
import { createPortal, createPortalStandalone, repairPortal, type CreatePortalInput } from "../creation";
import { analyzePrompt, portalEntitlement, runMagicCreate } from "../magic";
import {
  PARITY_MANIFEST,
  backfillParity,
  checkParity,
  diffAgainstReference,
  missingSettingsKeys,
  provisionAll,
} from "../parity";
import { getPortalsDb, mutatePortalsDb, resetPortalsStore, SEED_CREDIT_BALANCE } from "../store";

const NOW = new Date(2026, 10, 4, 12, 0, 0).getTime();

let dir: string;
const saved: Record<string, string | undefined> = {};

function input(category: CategoryId, over: Partial<CreatePortalInput> = {}): CreatePortalInput {
  return {
    snapshotId: snapshotIdForCategory(category),
    category,
    firstName: "Asha",
    lastName: "Rao",
    email: "asha@example.com",
    businessName: `Test ${category} Co`,
    niche: categoryById(category)!.label,
    phone: "+91 98765 43210",
    website: "",
    timezone: "Asia/Kolkata",
    address: "12 MG Road",
    city: "Pune",
    state: "MH",
    country: "India",
    zip: "411001",
    includeSampleData: true,
    accountType: "business",
    idempotencyKey: `key-${category}`,
    agencyId: "agency_demo",
    actorId: "u_admin",
    now: NOW,
    ...over,
  };
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "parity-"));
  for (const k of ["PORTALS_STORE_PATH", "CONTENT_STUDIO_STORE_PATH", "CLIENT_PORTALS_PLAN_LIMIT"]) saved[k] = process.env[k];
  process.env.PORTALS_STORE_PATH = path.join(dir, "portals.json");
  process.env.CONTENT_STUDIO_STORE_PATH = path.join(dir, "cs.json");
  delete process.env.CLIENT_PORTALS_PLAN_LIMIT;
  resetPortalsStore();
});

afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe("the manifest", () => {
  it("lists F-01 … F-26 once each", () => {
    expect(PARITY_MANIFEST.map((f) => f.id)).toEqual(Array.from({ length: 26 }, (_, i) => `F-${String(i + 1).padStart(2, "0")}`));
  });
});

describe("every category reaches 26/26", () => {
  for (const cat of CATEGORIES) {
    it(`${cat.label}`, () => {
      const r = createPortalStandalone(input(cat.id));
      if (!r.ok) throw new Error(r.errors.join(" "));
      expect(r.parity.failures).toEqual([]);
      expect(r.parity.passed).toBe(26);
      expect(r.portal.status).toBe("active");
      expect(r.portal.category).toBe(cat.id);
      const db = getPortalsDb();
      expect(missingSettingsKeys(db.settings.find((s) => s.portalId === r.portal.id))).toEqual([]);
      expect(db.mobileApps.some((m) => m.portalId === r.portal.id)).toBe(true);
      expect(db.invoiceSettings.some((m) => m.portalId === r.portal.id)).toBe(true);
      expect(db.offers.some((m) => m.portalId === r.portal.id)).toBe(true);
    });
  }
});

describe("settings defaults", () => {
  it("never inherits a payment gateway and follows the category", () => {
    const r = createPortalStandalone(input("agency"));
    if (!r.ok) throw new Error("create failed");
    const s = getPortalsDb().settings.find((x) => x.portalId === r.portal.id)!;
    expect(s.payments.gateway).toBe("none");
    expect(s.payments.stripeSecretKey).toBe("");
    expect(s.ordering?.mode).toBe("inquiry");
    expect(s.delivery.enabled).toBe(false);
    expect(s.hours.sun.closed).toBe(true);
    const f = createPortalStandalone(input("restaurant"));
    if (!f.ok) throw new Error("create failed");
    const fs = getPortalsDb().settings.find((x) => x.portalId === f.portal.id)!;
    expect(fs.ordering?.mode).toBe("instant");
    expect(fs.delivery.enabled).toBe(true);
    expect(fs.delivery.minOrder).toBe(199);
  });
});

describe("category consistency (P-12)", () => {
  it("an agency portal sells services, not menu dishes, and has agency WhatsApp templates", () => {
    const r = createPortalStandalone(input("agency"));
    if (!r.ok) throw new Error("create failed");
    const db = getPortalsDb();
    expect(db.products.filter((p) => p.portalId === r.portal.id).some((p) => p.type === "menu_item")).toBe(false);
    const bodies = db.whatsappTemplates.filter((t) => t.portalId === r.portal.id).map((t) => t.body.toLowerCase()).join(" ");
    expect(bodies).not.toContain("order #");
  });
  it("a restaurant portal has no 'strategy call' template", () => {
    const r = createPortalStandalone(input("restaurant"));
    if (!r.ok) throw new Error("create failed");
    const bodies = getPortalsDb().whatsappTemplates.filter((t) => t.portalId === r.portal.id).map((t) => t.body.toLowerCase()).join(" ");
    expect(bodies).not.toContain("strategy call");
  });
});

describe("classifier", () => {
  it("covers the modal's example chips and the new categories", () => {
    expect(classifyCategory("Iconic restaurant in Mumbai, north indian & chinese")).toBe("restaurant");
    expect(classifyCategory("Bloom boutique in Jaipur selling sarees & kurtas")).toBe("retail");
    expect(classifyCategory("Rahul Dental Clinic in Pune, phone 98765 43210")).toBe("clinic");
    expect(classifyCategory("FitZone gym in Bangalore, owned by Aman")).toBe("fitness");
    expect(classifyCategory("Salon in Mumbai called Iconic")).toBe("salon");
    expect(classifyCategory("Digital marketing agency in Kolkata")).toBe("agency");
    expect(classifyCategory("Termite and pest control in Delhi")).toBe("pest");
    expect(classifyCategory("Plumber and electrician services")).toBe("home");
    expect(classifyCategory("Sharma Realty property broker")).toBe("property");
    expect(classifyCategory("Zzz Qqq")).toBeNull();
  });
});

describe("idempotency", () => {
  it("the same key twice → one portal, one charge", () => {
    const a = createPortalStandalone(input("salon"));
    const b = createPortalStandalone(input("salon"));
    if (!a.ok || !b.ok) throw new Error("create failed");
    expect(b.replay).toBe(true);
    expect(getPortalsDb().portals).toHaveLength(1);
    expect(b.charged).toBe(0);
  });
});

describe("failure injection", () => {
  it("a provisioner that throws rolls everything back — nothing charged, created or queued", () => {
    const f = PARITY_MANIFEST.find((x) => x.id === "F-19")!;
    const original = f.provisioner;
    f.provisioner = () => {
      throw new Error("boom");
    };
    try {
      expect(() => createPortalStandalone(input("retail"))).toThrow("boom");
    } finally {
      f.provisioner = original;
    }
    const db = getPortalsDb();
    expect(db.portals).toHaveLength(0);
    expect(db.notifications).toHaveLength(0);
    expect(db.creditBalance).toBe(SEED_CREDIT_BALANCE);
    expect(db.creditLedger).toHaveLength(1); // only the seed top-up
  });

  it("a failing check leaves the portal setup_incomplete with NO links sent, and repair finishes it", () => {
    const f = PARITY_MANIFEST.find((x) => x.id === "F-17")!;
    const original = f.check;
    f.check = () => ({ ok: false, reason: "reviews unavailable" });
    let id = "";
    try {
      const r = createPortalStandalone(input("fitness"));
      if (!r.ok) throw new Error("create failed");
      id = r.portal.id;
      expect(r.portal.status).toBe("setup_incomplete");
      expect(r.parity.failures).toEqual([{ id: "F-17", reason: "reviews unavailable" }]);
      expect(getPortalsDb().notifications.filter((n) => n.portalId === id)).toHaveLength(0);
    } finally {
      f.check = original;
    }
    const fixed = mutatePortalsDb((db) => repairPortal(db, id, NOW + 1000));
    if (!fixed.ok) throw new Error("repair failed");
    expect(fixed.activated).toBe(true);
    const db = getPortalsDb();
    expect(db.portals[0].status).toBe("active");
    const links = db.notifications.filter((n) => n.portalId === id && n.template === "portal_ready_links");
    expect(links.length).toBeGreaterThan(0);
    // a second repair is a no-op: no duplicate notifications
    mutatePortalsDb((d) => repairPortal(d, id, NOW + 2000));
    expect(getPortalsDb().notifications.filter((n) => n.portalId === id && n.template === "portal_ready_links")).toHaveLength(links.length);
  });
});

describe("provisioners fill only what is missing", () => {
  it("never overwrite an owner's edits, but restore removed modules", () => {
    const r = createPortalStandalone(input("restaurant"));
    if (!r.ok) throw new Error("create failed");
    mutatePortalsDb((db) => {
      const s = db.settings.find((x) => x.portalId === r.portal.id)!;
      s.storefront!.heroHeading = "My Custom Heading";
      s.payments.gateway = "stripe";
      s.branding.primary = "#123456";
      delete (s as { checkout?: unknown }).checkout;
      db.mobileApps = db.mobileApps.filter((m) => m.portalId !== r.portal.id);
      db.invoiceSettings = db.invoiceSettings.filter((m) => m.portalId !== r.portal.id);
      provisionAll(db, db.portals[0], NOW);
    });
    const db = getPortalsDb();
    const s = db.settings.find((x) => x.portalId === r.portal.id)!;
    expect(s.storefront!.heroHeading).toBe("My Custom Heading");
    expect(s.payments.gateway).toBe("stripe");
    expect(s.branding.primary).toBe("#123456");
    expect(s.checkout).toBeDefined();
    expect(db.mobileApps.some((m) => m.portalId === r.portal.id)).toBe(true);
    expect(db.invoiceSettings.some((m) => m.portalId === r.portal.id)).toBe(true);
  });

  it("a complete portal is a zero-write backfill, and the reference diff is empty", () => {
    const ref = createPortalStandalone(input("restaurant", { slug: "kaltivater-groups", idempotencyKey: "ref" }));
    const other = createPortalStandalone(input("salon", { idempotencyKey: "other" }));
    if (!ref.ok || !other.ok) throw new Error("create failed");
    const before = JSON.stringify(getPortalsDb());
    const out = mutatePortalsDb((db) => backfillParity(db, NOW));
    expect(out.every((o) => !o.changed)).toBe(true);
    expect(out.every((o) => o.report.ready)).toBe(true);
    expect(JSON.stringify(getPortalsDb())).toBe(before);
    expect(diffAgainstReference(getPortalsDb(), other.portal.id)).toEqual({ missingSettingsKeys: [], missingRecords: [] });
  });

  it("backfills a legacy portal that only has a partial settings record", () => {
    const r = createPortalStandalone(input("agency"));
    if (!r.ok) throw new Error("create failed");
    mutatePortalsDb((db) => {
      db.settings = db.settings.map((s) => ({ portalId: s.portalId, hours: s.hours, delivery: { enabled: true, fee: 40, radiusKm: 8, freeAbove: null }, payments: { cod: true, upi: true, upiId: "", links: true }, notifications: s.notifications, branding: { primary: "#111111", logoUrl: null, tagline: "t" }, exclusiveOwnerControl: false }));
      db.apps = [];
      db.mobileApps = [];
    });
    expect(checkParity(getPortalsDb(), getPortalsDb().portals[0]).ready).toBe(false);
    mutatePortalsDb((db) => backfillParity(db, NOW));
    const after = getPortalsDb();
    expect(checkParity(after, after.portals[0]).ready).toBe(true);
    expect(after.settings[0].branding.primary).toBe("#111111"); // untouched
  });
});

describe("magic create pipeline", () => {
  const base = { agencyId: "agency_demo", actorId: "u_admin", email: "client@example.com", now: NOW };

  it("parses the prompt", async () => {
    expect(analyzePrompt("Iconic restaurant in Mumbai, north indian & chinese")).toMatchObject({ businessName: "Iconic", city: "Mumbai" });
    expect(analyzePrompt("Rahul Dental Clinic in Pune, phone 98765 43210")).toMatchObject({ businessName: "Rahul Dental Clinic", city: "Pune", phone: "98765 43210" });
    expect(analyzePrompt("Salon in Mumbai called Iconic").businessName).toBe("Iconic");
    expect(analyzePrompt("FitZone gym in Bangalore, owned by Aman")).toMatchObject({ businessName: "FitZone", ownerName: "Aman" });
  });

  it("builds a complete portal with real stage results and a fixed due amount", async () => {
    const r = await runMagicCreate({ ...base, prompt: "Rahul Dental Clinic in Pune, phone 98765 43210", idempotencyKey: "m1" });
    if (!r.ok) throw new Error(r.error);
    expect(r.job.status).toBe("done");
    expect(r.job.parity?.passed).toBe(26);
    expect(r.job.stages.every((s) => s.status === "done")).toBe(true);
    expect(r.job.stages.find((s) => s.id === "storefront")?.label).toBe("Building your appointment page");
    expect(r.job.dueCredits).toBe(1500);
    const db = getPortalsDb();
    expect(db.portals[0]).toMatchObject({ category: "clinic", status: "active", businessName: "Rahul Dental Clinic" });
    expect(db.createJobs).toHaveLength(1);
  });

  it("asks for a category BEFORE building or charging anything", async () => {
    const r = await runMagicCreate({ ...base, prompt: "Zzz Qqq Holdings", idempotencyKey: "m2" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("needs_category");
    const db = getPortalsDb();
    expect(db.portals).toHaveLength(0);
    expect(db.creditBalance).toBe(SEED_CREDIT_BALANCE);
    // the agency picks one → it proceeds
    const picked = await runMagicCreate({ ...base, prompt: "Zzz Qqq Holdings", category: "agency", idempotencyKey: "m2b" });
    expect(picked.ok).toBe(true);
  });

  it("enforces the plan limit before any work, and setup_incomplete portals don't count", async () => {
    process.env.CLIENT_PORTALS_PLAN_LIMIT = "1";
    expect((await runMagicCreate({ ...base, prompt: "Bloom boutique in Jaipur", idempotencyKey: "m3" })).ok).toBe(true);
    const second = await runMagicCreate({ ...base, prompt: "Iconic restaurant in Mumbai", idempotencyKey: "m4" });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.code).toBe("plan_limit");
    expect(getPortalsDb().portals).toHaveLength(1);
    expect(portalEntitlement(getPortalsDb(), "agency_demo")).toMatchObject({ limit: 1, used: 1, allowed: false });
  });

  it("is idempotent on the key", async () => {
    const a = await runMagicCreate({ ...base, prompt: "Iconic restaurant in Mumbai", idempotencyKey: "m5" });
    const b = await runMagicCreate({ ...base, prompt: "Iconic restaurant in Mumbai", idempotencyKey: "m5" });
    if (!a.ok || !b.ok) throw new Error("create failed");
    expect(b.job.id).toBe(a.job.id);
    expect(getPortalsDb().portals).toHaveLength(1);
  });

  it("asks for the client's email instead of inventing one", async () => {
    const r = await runMagicCreate({ ...base, email: undefined, prompt: "Iconic restaurant in Mumbai", idempotencyKey: "m6" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.missing).toEqual(["email"]);
    expect(getPortalsDb().portals).toHaveLength(0);
  });
});

describe("createPortal inside an open mutation still gates on parity", () => {
  it("reports the parity result", () => {
    const result = mutatePortalsDb((db) => createPortal(db, input("education")));
    if (!result.ok) throw new Error("create failed");
    expect(result.parity.ready).toBe(true);
  });
});
