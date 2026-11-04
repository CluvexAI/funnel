// Client Portals — store persistence & presentation safety (no code leaks in cards).
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  activePricing,
  DEFAULT_PRICING,
  emptyPortalsDb,
  findPortalByPreviousSlug,
  findPortalBySlug,
  getPortalsDb,
  mutatePortalsDb,
  notificationSummary,
  originOf,
  portalLinks,
  resetPortalsStore,
  SEED_CREDIT_BALANCE,
  toPortalCard,
  toSnapshotPublic,
  uid,
} from "@/lib/client-portals/store";

const NOW = new Date(2026, 9, 29).getTime();

let dir: string;
let storeFile: string;
let previous: string | undefined;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "portals-store-"));
  storeFile = path.join(dir, "store.json");
  previous = process.env.PORTALS_STORE_PATH;
  process.env.PORTALS_STORE_PATH = storeFile;
  resetPortalsStore();
});

afterEach(() => {
  if (previous === undefined) delete process.env.PORTALS_STORE_PATH;
  else process.env.PORTALS_STORE_PATH = previous;
  rmSync(dir, { recursive: true, force: true });
});

describe("file persistence (env seam)", () => {
  it("round-trips through disk", () => {
    mutatePortalsDb((db) => {
      db.creditBalance = 4321;
    });
    expect(getPortalsDb().creditBalance).toBe(4321);
  });

  it("falls back to the empty seed when the file is corrupt", () => {
    writeFileSync(storeFile, "{ not json !!!", "utf8");
    const db = getPortalsDb();
    expect(db.creditBalance).toBe(SEED_CREDIT_BALANCE);
    expect(db.portals).toEqual([]);
    expect(db.pricing[0]).toEqual(DEFAULT_PRICING);
  });

  it("sanitizes missing collections to arrays", () => {
    writeFileSync(storeFile, JSON.stringify({ version: 1, creditBalance: 10 }), "utf8");
    const db = getPortalsDb();
    expect(db.creditBalance).toBe(10);
    expect(db.orders).toEqual([]);
    expect(db.notifications).toEqual([]);
    expect(db.pricing.length).toBeGreaterThan(0);
  });

  it("seeds the ledger with the starting balance (1,240 Build Credits)", () => {
    const db = emptyPortalsDb();
    expect(db.creditBalance).toBe(1240);
    expect(db.creditLedger.at(-1)?.balanceAfter).toBe(1240);
  });
});

describe("lookup helpers", () => {
  it("resolves live slugs and 90-day old slugs", () => {
    mutatePortalsDb((db) => {
      db.portals.push({
        id: "cp_1",
        agencyId: "agency_demo",
        snapshotId: "snap_blank",
        snapshotVersion: 1,
        firstName: "A",
        lastName: "",
        email: "a@b.co",
        businessName: "B",
        niche: "",
        phone: "",
        website: "",
        timezone: "",
        address: "",
        city: "",
        state: "",
        country: "",
        zip: "",
        lat: null,
        lng: null,
        googlePlaceId: null,
        includeSampleData: false,
        accountType: "business",
        slug: "new-slug",
        previousSlugs: [{ slug: "old-slug", until: NOW + 89 * 86_400_000 }],
        status: "active",
        accessCodeHash: "s$h",
        accessCodeEnc: "i:t:c",
        codeDigits: 6,
        codeChangedAt: null,
        codeFailedAttempts: 0,
        codeLockedUntil: null,
        ownerFirstLoginAt: null,
        agencyCanReveal: true,
        clientId: null,
        createdBy: "u_admin",
        createdAt: NOW,
        updatedAt: NOW,
        deletedAt: null,
      });
    });
    const db = getPortalsDb();
    expect(findPortalBySlug(db, "new-slug")?.id).toBe("cp_1");
    expect(findPortalByPreviousSlug(db, "old-slug", NOW)?.id).toBe("cp_1");
    expect(findPortalByPreviousSlug(db, "old-slug", NOW + 91 * 86_400_000)).toBeNull();
    expect(findPortalBySlug(db, "nope")).toBeNull();
  });

  it("keeps the pricing table configurable (D7)", () => {
    expect(activePricing(getPortalsDb(), NOW).credits).toBe(1500);
    mutatePortalsDb((db) => {
      db.pricing.push({ id: "promo", name: "Promo", credits: 999, termMonths: 12, effectiveFrom: NOW - 1000, effectiveTo: null });
    });
    expect(activePricing(getPortalsDb(), NOW).credits).toBe(999);
  });
});

describe("portal card never leaks secrets (CP-4)", () => {
  it("toPortalCard excludes the access code in any form", () => {
    mutatePortalsDb((db) => {
      db.portals.push({
        id: "cp_card",
        agencyId: "agency_demo",
        snapshotId: "snap_blank",
        snapshotVersion: 1,
        firstName: "Anushree",
        lastName: "Sharma",
        email: "anushree@example.com",
        businessName: "Anushree's Fine Dine",
        niche: "Restaurant & Food",
        phone: "+91 98765 43210",
        website: "",
        timezone: "Asia/Kolkata",
        address: "",
        city: "",
        state: "",
        country: "",
        zip: "",
        lat: null,
        lng: null,
        googlePlaceId: null,
        includeSampleData: false,
        accountType: "business",
        slug: "anushrees-fine-dine",
        previousSlugs: [],
        status: "active",
        accessCodeHash: "salthash$deadbeef",
        accessCodeEnc: "iv:tag:SECRET-CODE-1387",
        codeDigits: 4,
        codeChangedAt: null,
        codeFailedAttempts: 0,
        codeLockedUntil: null,
        ownerFirstLoginAt: null,
        agencyCanReveal: true,
        clientId: null,
        createdBy: "u_admin",
        createdAt: NOW,
        updatedAt: NOW,
        deletedAt: null,
      });
    });
    const db = getPortalsDb();
    const card = toPortalCard(db, db.portals[0], NOW);
    const serialized = JSON.stringify(card);
    expect(serialized).not.toContain("SECRET-CODE-1387");
    expect(serialized).not.toContain("accessCode");
    expect(card.links.shopUrl).toBe(`${originOf()}/shop/anushrees-fine-dine`);
    expect(card.links.ownerUrl).toBe(`${originOf()}/p/anushrees-fine-dine`);
  });

  it("shows the Due badge with a day count", () => {
    mutatePortalsDb((db) => {
      db.portals.push({
        id: "cp_due",
        agencyId: "agency_demo",
        snapshotId: "snap_blank",
        snapshotVersion: 1,
        firstName: "A",
        lastName: "",
        email: "a@b.co",
        businessName: "Due Cafe",
        niche: "",
        phone: "",
        website: "",
        timezone: "",
        address: "",
        city: "",
        state: "",
        country: "",
        zip: "",
        lat: null,
        lng: null,
        googlePlaceId: null,
        includeSampleData: false,
        accountType: "business",
        slug: "due-cafe",
        previousSlugs: [],
        status: "active",
        accessCodeHash: "s$h",
        accessCodeEnc: "i:t:c",
        codeDigits: 6,
        codeChangedAt: null,
        codeFailedAttempts: 0,
        codeLockedUntil: null,
        ownerFirstLoginAt: null,
        agencyCanReveal: true,
        clientId: null,
        createdBy: "u_admin",
        createdAt: NOW,
        updatedAt: NOW,
        deletedAt: null,
      });
      db.billing.push({
        portalId: "cp_due",
        creditsAmount: 1500,
        state: "due",
        termStart: NOW,
        termEnd: NOW,
        graceEndsAt: NOW + 25 * 86_400_000,
        autoRenew: false,
        lastLedgerId: null,
        lastReminderAt: null,
        remindersSent: [],
      });
    });
    const db = getPortalsDb();
    const card = toPortalCard(db, db.portals[0], NOW);
    expect(card.displayState).toBe("due:25");
  });
});

describe("notification summary", () => {
  it("reports the latest per-channel status", () => {
    mutatePortalsDb((db) => {
      db.notifications.push(
        { id: "n1", portalId: "cp_x", agencyId: "a", channel: "email", template: "t", recipient: "r", subject: "s", body: "b", status: "delivered", providerMessageId: "p", error: null, createdAt: 1, deliveredAt: 2 },
        { id: "n2", portalId: "cp_x", agencyId: "a", channel: "whatsapp", template: "t", recipient: "r", subject: "s", body: "b", status: "failed", providerMessageId: null, error: "x", createdAt: 3, deliveredAt: null },
      );
    });
    const summary = notificationSummary(getPortalsDb(), "cp_x");
    expect(summary.email).toBe("delivered");
    expect(summary.whatsapp).toBe("failed");
    expect(summary.failed).toBe(1);
  });
});

describe("small helpers", () => {
  it("uid is unique and prefixed", () => {
    expect(uid("x")).not.toBe(uid("x"));
    expect(uid("led").startsWith("led_")).toBe(true);
  });

  it("portalLinks builds both URLs", () => {
    expect(portalLinks("cafe", "https://cluvex.in")).toEqual({
      shopUrl: "https://cluvex.in/shop/cafe",
      ownerUrl: "https://cluvex.in/p/cafe",
    });
  });

  it("snapshot public shape hides the config blob", () => {
    const db = getPortalsDb();
    const publicShape = toSnapshotPublic({
      id: "s",
      name: "n",
      category: "c",
      thumbnailUrl: "",
      setupGuideUrl: "",
      type: "system",
      ownerId: null,
      schemaVersion: 1,
      configJson: { catalog: { categories: [] } } as never,
      isActive: true,
      createdAt: 0,
      updatedAt: 0,
    });
    expect("configJson" in publicShape).toBe(false);
    expect(publicShape.hasSampleData).toBe(true);
    void db;
  });
});
