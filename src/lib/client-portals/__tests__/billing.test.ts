// Client Portals — credits ledger & billing lifecycle (CP-8, §8).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  adjustCredits,
  chargeCredits,
  GRACE_DAYS,
  initBilling,
  payPortal,
  runBillingJobs,
} from "@/lib/client-portals/billing";
import {
  emptyPortalsDb,
  findBilling,
  getPortalsDb,
  mutatePortalsDb,
  resetPortalsStore,
  SEED_CREDIT_BALANCE,
} from "@/lib/client-portals/store";
import type { ClientPortal } from "@/lib/client-portals/types";

const NOW = new Date(2026, 9, 29, 12, 0, 0).getTime(); // Oct 29 2026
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
  dir = mkdtempSync(path.join(tmpdir(), "portals-billing-"));
  previous = process.env.PORTALS_STORE_PATH;
  process.env.PORTALS_STORE_PATH = path.join(dir, "store.json");
  resetPortalsStore();
});

afterEach(() => {
  if (previous === undefined) delete process.env.PORTALS_STORE_PATH;
  else process.env.PORTALS_STORE_PATH = previous;
  rmSync(dir, { recursive: true, force: true });
});

describe("chargeCredits", () => {
  it("deducts and records balance_after", () => {
    mutatePortalsDb((db) => {
      db.creditBalance = 2000;
      const result = chargeCredits(db, {
        agencyId: "agency_demo",
        portalId: null,
        amount: 1500,
        type: "charge",
        actorId: "u_admin",
        idempotencyKey: "k1",
        now: NOW,
      });
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.entry.balanceAfter).toBe(500);
    });
    expect(getPortalsDb().creditBalance).toBe(500);
    expect(getPortalsDb().creditLedger.at(-1)?.idempotencyKey).toBe("k1");
  });

  it("refuses to overdraw", () => {
    mutatePortalsDb((db) => {
      const result = chargeCredits(db, {
        agencyId: "agency_demo",
        portalId: null,
        amount: 999_999,
        type: "charge",
        actorId: "u_admin",
        idempotencyKey: "k2",
        now: NOW,
      });
      expect(result.ok).toBe(false);
    });
    expect(getPortalsDb().creditBalance).toBe(SEED_CREDIT_BALANCE); // nothing charged
  });

  it("replays idempotency keys without charging twice", () => {
    mutatePortalsDb((db) => {
      chargeCredits(db, { agencyId: "agency_demo", portalId: null, amount: 500, type: "charge", actorId: "u_admin", idempotencyKey: "same", now: NOW });
      const replay = chargeCredits(db, { agencyId: "agency_demo", portalId: null, amount: 500, type: "charge", actorId: "u_admin", idempotencyKey: "same", now: NOW + 1000 });
      expect(replay.ok && replay.existing).toBe(true);
    });
    expect(getPortalsDb().creditBalance).toBe(SEED_CREDIT_BALANCE - 500);
    expect(getPortalsDb().creditLedger.filter((e) => e.idempotencyKey === "same").length).toBe(1);
  });

  it("top-ups add credits (admin adjustment)", () => {
    mutatePortalsDb((db) => {
      adjustCredits(db, { agencyId: "agency_demo", amount: 2000, credit: true, actorId: "u_admin", reason: "test", now: NOW });
    });
    expect(getPortalsDb().creditBalance).toBe(SEED_CREDIT_BALANCE + 2000);
  });
});

describe("billing states", () => {
  it("paid creation runs a 1-year term; due creation has a 30-day grace", () => {
    mutatePortalsDb((db) => {
      seedPortal(db);
      const paid = initBilling(db, "cp_test", 1500, NOW, true);
      expect(paid.state).toBe("paid");
      expect(paid.termEnd).toBeGreaterThan(NOW + 360 * DAY);
    });

    mutatePortalsDb((db) => {
      db.portals = [];
      seedPortal(db, "cp_due");
      const due = initBilling(db, "cp_due", 1500, NOW, false);
      expect(due.state).toBe("due");
      expect(due.graceEndsAt).toBe(NOW + GRACE_DAYS * DAY);
      expect(due.termEnd).toBe(NOW);
    });
  });

  it("Pay moves Due → Paid and extends the term from now", () => {
    mutatePortalsDb((db) => {
      db.creditBalance = 2000;
      seedPortal(db);
      initBilling(db, "cp_test", 1500, NOW, false);
      const result = payPortal(db, "cp_test", "u_admin", NOW + 2 * DAY);
      expect(result.ok).toBe(true);
      const billing = findBilling(db, "cp_test");
      expect(billing?.state).toBe("paid");
      expect(billing?.graceEndsAt).toBeNull();
      expect(billing?.termEnd).toBeGreaterThan(NOW + 360 * DAY);
    });
    expect(getPortalsDb().creditBalance).toBe(500);
  });

  it("Pay with insufficient credits fails and charges nothing", () => {
    mutatePortalsDb((db) => {
      db.creditBalance = 100;
      seedPortal(db);
      initBilling(db, "cp_test", 1500, NOW, false);
    });
    mutatePortalsDb((db) => {
      const result = payPortal(db, "cp_test", "u_admin", NOW);
      expect(result.ok).toBe(false);
    });
    const db = getPortalsDb();
    expect(db.creditBalance).toBe(100); // nothing deducted
    expect(db.creditLedger.filter((e) => e.portalId === "cp_test").length).toBe(0);
    expect(findBilling(db, "cp_test")?.state).toBe("due");
  });
});

describe("billing jobs (§8)", () => {
  it("sends grace reminders at 30/7/1 days exactly once each", () => {
    mutatePortalsDb((db) => {
      seedPortal(db);
      initBilling(db, "cp_test", 1500, NOW, false);
    });
    // 29 days left → only the 30-day key fires.
    runBillingJobs(NOW + 1 * DAY);
    runBillingJobs(NOW + 1 * DAY); // idempotent replay
    expect(getPortalsDb().notifications.filter((n) => n.template === "billing_reminder").length).toBe(1);

    // 7 days left → the 7-day key fires.
    runBillingJobs(NOW + 23 * DAY);
    expect(getPortalsDb().notifications.filter((n) => n.template === "billing_reminder").length).toBe(2);

    // 1 day left → the final reminder.
    runBillingJobs(NOW + 29 * DAY);
    runBillingJobs(NOW + 29 * DAY);
    expect(getPortalsDb().notifications.filter((n) => n.template === "billing_reminder").length).toBe(3);
  });

  it("freezes the portal when the grace expires unpaid, with owner notice", () => {
    mutatePortalsDb((db) => {
      seedPortal(db);
      initBilling(db, "cp_test", 1500, NOW, false);
    });
    const summary = runBillingJobs(NOW + (GRACE_DAYS + 1) * DAY);
    expect(summary.frozen).toBe(1);
    const db = getPortalsDb();
    expect(findBilling(db, "cp_test")?.state).toBe("frozen");
    expect(db.notifications.some((n) => n.template === "billing_frozen_owner")).toBe(true);
    expect(db.audit.some((a) => a.action === "billing.frozen")).toBe(true);
  });

  it("auto-renews at term end when enabled and funded", () => {
    mutatePortalsDb((db) => {
      db.creditBalance = 2000;
      seedPortal(db);
      const billing = initBilling(db, "cp_test", 1500, NOW, true);
      billing.autoRenew = true;
      billing.termEnd = NOW + 5 * DAY;
    });
    const summary = runBillingJobs(NOW + 6 * DAY);
    expect(summary.renewed).toBe(1);
    const billing = findBilling(getPortalsDb(), "cp_test");
    expect(billing?.state).toBe("paid");
    expect(billing?.termEnd).toBeGreaterThan(NOW + 6 * DAY);
    expect(getPortalsDb().creditBalance).toBe(500);
  });

  it("freezes an expired term that was not renewed", () => {
    mutatePortalsDb((db) => {
      seedPortal(db);
      const billing = initBilling(db, "cp_test", 1500, NOW, true);
      billing.termEnd = NOW + 1 * DAY;
    });
    const summary = runBillingJobs(NOW + 2 * DAY);
    expect(summary.frozen).toBe(1);
    expect(findBilling(getPortalsDb(), "cp_test")?.state).toBe("frozen");
  });
});
