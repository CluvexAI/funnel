// Online Store: only the shop (and its WhatsApp ordering) of a Client Portal. Made by createOnlineStore, not the portal launch pipeline.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createOnlineStore, validateOnlineStoreInput, type CreateOnlineStoreInput } from "@/lib/client-portals/online-store";
import { findBilling, findSettings, getPortalsDb, mutatePortalsDb, resetPortalsStore, toPortalCard } from "@/lib/client-portals/store";
import { shopInstallInfo } from "@/lib/client-portals/mobile-app";
import { runLifecycleAction } from "@/lib/client-portals/lifecycle";
import { allSnapshots } from "@/lib/client-portals/snapshots";

const NOW = new Date(2026, 10, 15, 12, 0, 0).getTime();

let dir: string;
let previous: string | undefined;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "online-store-"));
  previous = process.env.PORTALS_STORE_PATH;
  process.env.PORTALS_STORE_PATH = path.join(dir, "portals.json");
  resetPortalsStore();
});
afterEach(() => {
  if (previous === undefined) delete process.env.PORTALS_STORE_PATH; else process.env.PORTALS_STORE_PATH = previous;
  rmSync(dir, { recursive: true, force: true });
});

const input = (over: Partial<CreateOnlineStoreInput> = {}): CreateOnlineStoreInput => ({
  snapshotId: "snap_blank", storeName: "Sharma Sweets", sells: "Sweets", city: "Pune", whatsapp: "+919876543210",
  ownerName: "Asha Sharma", email: "asha@example.com", idempotencyKey: "k1", agencyId: "rs_1", actorId: "u_1", now: NOW, ...over,
});
const create = (over: Partial<CreateOnlineStoreInput> = {}) => mutatePortalsDb((db) => createOnlineStore(db, input(over)));

describe("creating an Online Store", () => {
  it("makes a store-only portal whose orders go to the WhatsApp number, with an empty shop", () => {
    const r = create();
    if (!r.ok) throw new Error(r.errors.join(" "));
    expect(r.portal).toMatchObject({ storeOnly: true, businessName: "Sharma Sweets", slug: "sharma-sweets", phone: "+919876543210", status: "active", includeSampleData: false });
    const db = getPortalsDb();
    expect(db.products.filter((p) => p.portalId === r.portal.id)).toHaveLength(0); // nothing is seeded: products are added in Store Studio
    const settings = findSettings(db, r.portal.id)!;
    expect(settings.ordering).toMatchObject({ whatsappOneTap: false }); // customers use the shop's forms; one-tap is the owner's choice
    expect(settings.ordering?.mode).toBeDefined(); // the template keeps its own cart / "Inquire" style
    expect(settings.storefront?.whatsapp).toBe("+919876543210");
    expect(r.card).toMatchObject({ storeOnly: true, contact: { phone: "+919876543210" } });
  });

  it("starts with the template's sample categories and products when asked, and empty otherwise", () => {
    const tpl = allSnapshots(getPortalsDb()).find((x) => x.type === "system" && x.id !== "snap_blank" && (x.configJson.catalog?.categories.length ?? 0) > 0);
    expect(tpl, "a system template with a sample catalogue").toBeDefined();
    const empty = create({ snapshotId: tpl!.id, idempotencyKey: "e1", includeSampleData: false });
    const seeded = create({ snapshotId: tpl!.id, idempotencyKey: "s1", storeName: "Sample Shop", includeSampleData: true });
    const blank = create({ snapshotId: "snap_blank", idempotencyKey: "b1", storeName: "Blank Shop", includeSampleData: true });
    if (!empty.ok || !seeded.ok || !blank.ok) throw new Error("create failed");
    const db = getPortalsDb();
    const count = (id: string) => db.products.filter((p) => p.portalId === id).length;
    expect(count(empty.portal.id)).toBe(0);
    expect(count(seeded.portal.id)).toBeGreaterThan(0);
    expect(db.categories.filter((c) => c.portalId === seeded.portal.id).length).toBeGreaterThan(0);
    expect(count(blank.portal.id)).toBe(0); // a blank template has nothing to seed
  });

  it("does none of the Client Portal work: no billing or credits, no owner emails or notifications, no create job", () => {
    const before = getPortalsDb();
    const credits = before.creditBalance;
    const ledger = before.creditLedger.length;
    const r = create();
    if (!r.ok) throw new Error(r.errors.join(" "));
    const db = getPortalsDb();
    expect(findBilling(db, r.portal.id)).toBeNull();
    expect(db.creditBalance).toBe(credits);
    expect(db.creditLedger).toHaveLength(ledger);
    expect(db.notifications.filter((n) => n.portalId === r.portal.id)).toHaveLength(0);
    expect(db.createJobs).toHaveLength(0);
    expect(toPortalCard(db, r.portal, NOW).displayState).toBe("active"); // and a missing billing record never freezes it
  });

  it("refuses a missing name, a bad WhatsApp number, a bad email, a missing owner name", () => {
    expect(validateOnlineStoreInput(input({ storeName: " " }))).toContain("Give the store a name.");
    expect(validateOnlineStoreInput(input({ whatsapp: "98765" })).join(" ")).toMatch(/WhatsApp number/);
    expect(validateOnlineStoreInput(input({ whatsapp: "9876543210" })).join(" ")).toMatch(/WhatsApp number/); // no country code
    expect(validateOnlineStoreInput(input({ email: "nope" })).join(" ")).toMatch(/email/);
    expect(validateOnlineStoreInput(input({ ownerName: "" })).join(" ")).toMatch(/name/);
    expect(create({ whatsapp: "123" }).ok).toBe(false);
    expect(getPortalsDb().portals).toHaveLength(0); // nothing half-created
  });

  it("gives every store its own link name", () => {
    const a = create({ idempotencyKey: "a" });
    const b = create({ idempotencyKey: "b" });
    if (!a.ok || !b.ok) throw new Error("create failed");
    expect(a.portal.slug).toBe("sharma-sweets");
    expect(b.portal.slug).toBe("sharma-sweets-2");
  });

  it("is idempotent: the same key returns the first store", () => {
    const a = create();
    const b = create();
    if (!a.ok || !b.ok) throw new Error("create failed");
    expect(b.replay).toBe(true);
    expect(b.portal.id).toBe(a.portal.id);
    expect(getPortalsDb().portals).toHaveLength(1);
  });

  it("refuses a template that is not available", () => {
    const r = create({ snapshotId: "snap_nope" });
    expect(r.ok).toBe(false);
  });

  it("offers Install App on a store's shop: it installs from the browser, with no Android build needed", () => {
    const r = create();
    if (!r.ok) throw new Error("create failed");
    const info = shopInstallInfo(getPortalsDb(), r.portal);
    expect(info.showButton).toBe(true);
    expect(info.installPageUrl).toBe(`/app/${r.portal.slug}`);
    expect(info.hasApk).toBe(false); // no Android file, so the button opens the browser's install prompt or the Add to Home Screen guide
  });

  it("can be deleted for good, taking its settings with it", () => {
    const r = create();
    if (!r.ok) throw new Error("create failed");
    // "Delete forever" works only on a portal in the Bin: the store route moves it there and then purges it.
    expect(runLifecycleAction("purge", r.portal.id, "u_1", NOW).ok).toBe(false);
    expect(runLifecycleAction("delete", r.portal.id, "u_1", NOW).ok).toBe(true);
    expect(runLifecycleAction("purge", r.portal.id, "u_1", NOW).ok).toBe(true);
    const db = getPortalsDb();
    expect(db.portals.find((p) => p.id === r.portal.id)).toBeUndefined();
    expect(findSettings(db, r.portal.id)).toBeNull();
  });
});
