// A portal blocks itself when its grace days or paid year run out unpaid, the moment the date passes; a platform admin unblocks it, gives it more
// days, blocks it, or marks it paid.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { adminPortalBilling, initBilling, liveBillingState, runBillingJobs } from "@/lib/client-portals/billing";
import { emptyPortalsDb, findBilling, getPortalsDb, mutatePortalsDb, resetPortalsStore } from "@/lib/client-portals/store";
import { displayStateOf } from "@/lib/client-portals/store";
import { shopAvailability } from "@/lib/client-portals/shop";
import type { ClientPortal } from "@/lib/client-portals/types";

const NOW = new Date(2026, 9, 29, 12, 0, 0).getTime();
const DAY = 86_400_000;
let dir: string;
let previous: string | undefined;

function seedPortal(db: ReturnType<typeof emptyPortalsDb>, id = "cp_test", now = NOW): ClientPortal {
  const portal: ClientPortal = {
    id,
    agencyId: "agency_demo",
    snapshotId: "snap_blank",
    snapshotVersion: 1,
    firstName: "Asha",
    lastName: "Rao",
    email: "asha@example.com",
    businessName: "Asha's Kitchen",
    niche: "Restaurant & Food",
    phone: "+91 98765 43210",
    website: "",
    timezone: "Asia/Kolkata",
    address: "12 MG Road",
    city: "Bengaluru",
    state: "Karnataka",
    country: "India",
    zip: "560001",
    lat: null,
    lng: null,
    googlePlaceId: null,
    includeSampleData: false,
    accountType: "business",
    slug: "ashas-kitchen",
    previousSlugs: [],
    status: "active",
    accessCodeHash: "salt$hash",
    accessCodeEnc: "iv:tag:ct",
    codeDigits: 6,
    codeChangedAt: null,
    codeFailedAttempts: 0,
    codeLockedUntil: null,
    ownerFirstLoginAt: null,
    agencyCanReveal: true,
    clientId: null,
    createdBy: "u_admin",
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  db.portals.push(portal);
  return portal;
}


beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "portals-admin-"));
  previous = process.env.PORTALS_STORE_PATH;
  process.env.PORTALS_STORE_PATH = path.join(dir, "store.json");
  resetPortalsStore();
});
afterEach(() => {
  if (previous === undefined) delete process.env.PORTALS_STORE_PATH; else process.env.PORTALS_STORE_PATH = previous;
  rmSync(dir, { recursive: true, force: true });
});

/** A portal that was created unpaid: Due, with 30 grace days. */
function dueDb() {
  const db = emptyPortalsDb();
  seedPortal(db);
  initBilling(db, "cp_test", 1500, NOW, false);
  return db;
}

describe("liveBillingState", () => {
  const b = (over: object) => ({ state: "due" as const, termEnd: NOW + DAY, graceEndsAt: NOW + DAY, autoRenew: false, ...over });
  it("is blocked the moment the grace days pass, before the billing job has marked it", () => {
    expect(liveBillingState(b({}), NOW)).toBe("due");
    expect(liveBillingState(b({ graceEndsAt: NOW - 1 }), NOW)).toBe("frozen");
  });
  it("is blocked when a paid term ended and it does not renew itself, but not when it does", () => {
    expect(liveBillingState(b({ state: "paid", termEnd: NOW - 1 }), NOW)).toBe("frozen");
    expect(liveBillingState(b({ state: "paid", termEnd: NOW - 1, autoRenew: true }), NOW)).toBe("paid");
    expect(liveBillingState(b({ state: "paid", termEnd: NOW + DAY }), NOW)).toBe("paid");
  });
  it("never blocks a portal with no billing record, and keeps frozen and cancelled as they are", () => {
    expect(liveBillingState(null, NOW)).toBe("paid");
    expect(liveBillingState(b({ state: "frozen" }), NOW)).toBe("frozen");
    expect(liveBillingState(b({ state: "cancelled" }), NOW)).toBe("cancelled");
  });
  it("closes the shop and shows the portal as frozen by itself", () => {
    const frozen = liveBillingState(b({ graceEndsAt: NOW - 1 }), NOW);
    expect(shopAvailability("active", frozen)).toMatchObject({ open: false });
    const db = dueDb();
    const billing = findBilling(db, "cp_test")!;
    billing.graceEndsAt = NOW - DAY;
    expect(displayStateOf(db.portals[0], billing, NOW)).toBe("frozen");
  });
});

describe("a platform admin and a blocked portal", () => {
  it("unblocks a frozen portal with more days, and it blocks itself again if still unpaid", () => {
    mutatePortalsDb((db) => { Object.assign(db, dueDb()); });
    mutatePortalsDb((db) => { findBilling(db, "cp_test")!.graceEndsAt = NOW - DAY; });
    expect(runBillingJobs(NOW).frozen).toBe(1);
    expect(findBilling(getPortalsDb(), "cp_test")!.state).toBe("frozen");
    const r = mutatePortalsDb((db) => adminPortalBilling(db, "cp_test", "unblock", 7, "u_admin", "paid by UPI", NOW));
    expect(r.ok).toBe(true);
    const b = findBilling(getPortalsDb(), "cp_test")!;
    expect(b.state).toBe("due");
    expect(b.graceEndsAt).toBe(NOW + 7 * DAY);
    expect(liveBillingState(b, NOW + 3 * DAY)).toBe("due");
    expect(liveBillingState(b, NOW + 8 * DAY)).toBe("frozen");
    expect(runBillingJobs(NOW + 8 * DAY).frozen).toBe(1);
  });

  it("gives a due portal more days from its current end, never fewer than from now", () => {
    mutatePortalsDb((db) => { Object.assign(db, dueDb()); });
    const before = findBilling(getPortalsDb(), "cp_test")!.graceEndsAt!;
    mutatePortalsDb((db) => adminPortalBilling(db, "cp_test", "extend", 10, "u_admin", "", NOW));
    expect(findBilling(getPortalsDb(), "cp_test")!.graceEndsAt).toBe(before + 10 * DAY);
  });

  it("blocks a portal on request, and marks a year paid without taking credits", () => {
    mutatePortalsDb((db) => { Object.assign(db, dueDb()); });
    mutatePortalsDb((db) => adminPortalBilling(db, "cp_test", "block", 0, "u_admin", "abuse", NOW));
    expect(liveBillingState(findBilling(getPortalsDb(), "cp_test")!, NOW)).toBe("frozen");
    const credits = getPortalsDb().creditLedger.length;
    mutatePortalsDb((db) => adminPortalBilling(db, "cp_test", "mark-paid", 0, "u_admin", "cheque", NOW));
    const b = findBilling(getPortalsDb(), "cp_test")!;
    expect(b).toMatchObject({ state: "paid", termEnd: NOW + 365 * DAY, graceEndsAt: null });
    expect(getPortalsDb().creditLedger.length).toBe(credits);
    expect(getPortalsDb().audit.some((a) => a.actorId === "admin:u_admin" && a.details && (a.details as { admin?: boolean }).admin)).toBe(true);
  });

  it("refuses to extend a paid portal, bad day counts and unknown portals", () => {
    mutatePortalsDb((db) => { Object.assign(db, dueDb()); });
    mutatePortalsDb((db) => adminPortalBilling(db, "cp_test", "mark-paid", 0, "u_admin", "", NOW));
    expect(mutatePortalsDb((db) => adminPortalBilling(db, "cp_test", "extend", 7, "u_admin", "", NOW))).toMatchObject({ ok: false });
    mutatePortalsDb((db) => adminPortalBilling(db, "cp_test", "block", 0, "u_admin", "", NOW));
    expect(mutatePortalsDb((db) => adminPortalBilling(db, "cp_test", "unblock", 0, "u_admin", "", NOW))).toMatchObject({ ok: false });
    expect(mutatePortalsDb((db) => adminPortalBilling(db, "cp_test", "unblock", 9999, "u_admin", "", NOW))).toMatchObject({ ok: false });
    expect(mutatePortalsDb((db) => adminPortalBilling(db, "missing", "extend", 7, "u_admin", "", NOW))).toMatchObject({ ok: false, error: "Portal not found." });
  });
});
