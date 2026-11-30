// Reselling store — the dashboard's figures must come from real records.
// The seed is deliberately empty: no sales, no free trials given.

import { beforeEach, describe, expect, it } from "vitest";
import {
  addClient,
  addCommissionPlan,
  activePlan,
  emptyResellingDb,
  getReselling,
  grantFreeTrial,
  recordSale,
  removeClient,
  resetResellingStore,
  resellingMetrics,
  settleEntry,
  signupLink,
  startOfMonth,
} from "../store";

// Fixed dates so month-scoped metrics (trials/sales "this month") are deterministic.
const MID_MARCH = new Date(2026, 2, 15).getTime();
const EARLY_APRIL = new Date(2026, 3, 2).getTime();

beforeEach(() => {
  resetResellingStore();
});

describe("reselling seed", () => {
  it("starts with no sales and no trials given", () => {
    const m = resellingMetrics(getReselling(), MID_MARCH);
    expect(m.totalEarned).toBe(0);
    expect(m.totalClients).toBe(0);
    expect(m.pendingDues).toBe(0);
    expect(m.paidCommission).toBe(0);
    expect(m.trialsUsed).toBe(0);
    expect(m.salesThisMonth).toBe(0);
    expect(m.salesRevenueThisMonth).toBe(0);
    // Quota + goal config is real, not display copy.
    expect(m.trialLimit).toBe(50);
    expect(m.salesGoal).toBe(4);
  });

  it("exposes the ₹50K plan economics as stored config", () => {
    const plan = activePlan(emptyResellingDb(), MID_MARCH);
    expect(plan.saleAmount).toBe(50_000);
    expect(plan.resellerKeep).toBe(30_000);
    expect(plan.adminShare).toBe(20_000);
  });
});

describe("clients", () => {
  it("counts added clients in Total Clients only", () => {
    addClient({ name: "Acme Dental", contact: "98765 43210" }, MID_MARCH);
    const m = resellingMetrics(getReselling(), MID_MARCH);
    expect(m.totalClients).toBe(1);
    expect(m.totalEarned).toBe(0);
    expect(m.trialsUsed).toBe(0);
  });

  it("ignores clients without a name", () => {
    expect(addClient({ name: "   " }, MID_MARCH)).toBeNull();
    expect(resellingMetrics(getReselling(), MID_MARCH).totalClients).toBe(0);
  });

  it("removes a client but keeps its ledger history", () => {
    const client = addClient({ name: "Acme" }, MID_MARCH)!;
    const entry = recordSale(client.id, MID_MARCH)!;
    removeClient(client.id);
    const db = getReselling();
    expect(db.clients).toHaveLength(0);
    expect(db.ledger).toHaveLength(1);
    expect(db.ledger[0].id).toBe(entry.id);
    expect(resellingMetrics(db, MID_MARCH).totalClients).toBe(0);
  });
});

describe("free trials", () => {
  it("grants a trial as a trial client and counts it against this month", () => {
    const res = grantFreeTrial({ name: "Beta Traders" }, MID_MARCH);
    expect(res.ok).toBe(true);
    const db = getReselling();
    expect(db.clients[0]).toMatchObject({ name: "Beta Traders", status: "trial", source: "free_trial" });
    const m = resellingMetrics(db, MID_MARCH);
    expect(m.trialsUsed).toBe(1);
    expect(m.totalClients).toBe(1);
  });

  it("enforces the monthly quota of 50 and rejects the 51st", () => {
    for (let i = 0; i < 50; i++) {
      expect(grantFreeTrial({ name: `Trial ${i}` }, MID_MARCH).ok).toBe(true);
    }
    expect(resellingMetrics(getReselling(), MID_MARCH).trialsUsed).toBe(50);
    const overflow = grantFreeTrial({ name: "One too many" }, MID_MARCH);
    expect(overflow).toEqual({ ok: false, reason: "quota" });
    expect(resellingMetrics(getReselling(), MID_MARCH).totalClients).toBe(50);
  });

  it("does not carry unused trials over to the next month", () => {
    grantFreeTrial({ name: "March trial" }, MID_MARCH);
    const m = resellingMetrics(getReselling(), EARLY_APRIL);
    expect(m.trialsUsed).toBe(0); // quota window reset…
    expect(m.totalClients).toBe(1); // …but the record itself is real
  });
});

describe("sales & commission ledger", () => {
  it("records a sale with the plan split frozen at sale time", () => {
    const client = addClient({ name: "Acme" }, MID_MARCH)!;
    const entry = recordSale(client.id, MID_MARCH)!;
    expect(entry).toMatchObject({
      clientId: client.id,
      clientName: "Acme",
      planKey: "plan-50k",
      saleAmount: 50_000,
      resellerKeep: 30_000,
      adminShare: 20_000,
      status: "pending",
      settledAt: null,
    });
    // The client transitions to active on sale (plan §5.5 lifecycle).
    expect(getReselling().clients[0].status).toBe("active");
  });

  it("moves the metrics: earned but not yet settled", () => {
    const client = addClient({ name: "Acme" }, MID_MARCH)!;
    recordSale(client.id, MID_MARCH);
    const m = resellingMetrics(getReselling(), MID_MARCH);
    expect(m.totalEarned).toBe(30_000);
    expect(m.pendingDues).toBe(20_000); // owed to admin
    expect(m.paidCommission).toBe(0);
    expect(m.salesThisMonth).toBe(1);
    expect(m.salesRevenueThisMonth).toBe(50_000);
  });

  it("settling a sale moves the keep into Paid Commission", () => {
    const client = addClient({ name: "Acme" }, MID_MARCH)!;
    const entry = recordSale(client.id, MID_MARCH)!;
    const settled = settleEntry(entry.id, MID_MARCH)!;
    expect(settled.status).toBe("paid");
    expect(settled.settledAt).toBe(MID_MARCH);
    const m = resellingMetrics(getReselling(), MID_MARCH);
    expect(m.totalEarned).toBe(30_000); // all-time stays
    expect(m.paidCommission).toBe(30_000);
    expect(m.pendingDues).toBe(0);
  });

  it("scopes the monthly sales goal to the current month", () => {
    const client = addClient({ name: "Acme" }, MID_MARCH)!;
    recordSale(client.id, MID_MARCH);
    const m = resellingMetrics(getReselling(), EARLY_APRIL);
    expect(m.salesThisMonth).toBe(0);
    expect(m.salesRevenueThisMonth).toBe(0);
    expect(m.totalEarned).toBe(30_000);
    expect(m.totalClients).toBe(1);
  });

  it("ignores unknown clients and double-settling", () => {
    expect(recordSale("nope", MID_MARCH)).toBeNull();
    const client = addClient({ name: "Acme" }, MID_MARCH)!;
    const entry = recordSale(client.id, MID_MARCH)!;
    expect(settleEntry(entry.id, MID_MARCH)?.status).toBe("paid");
    expect(settleEntry(entry.id, MID_MARCH)).toBeNull();
  });
});

describe("versionable commission plans", () => {
  it("applies new rates to future sales only", () => {
    addCommissionPlan({
      planKey: "plan-60k",
      label: "₹60K Plan",
      saleAmount: 60_000,
      resellerKeep: 36_000,
      adminShare: 24_000,
      effectiveFrom: EARLY_APRIL,
    });
    const db = getReselling();
    expect(activePlan(db, MID_MARCH).planKey).toBe("plan-50k");
    expect(activePlan(db, EARLY_APRIL).planKey).toBe("plan-60k");

    const client = addClient({ name: "Acme" }, MID_MARCH)!;
    const march = recordSale(client.id, MID_MARCH)!;
    const april = recordSale(client.id, EARLY_APRIL)!;
    expect(march).toMatchObject({ planKey: "plan-50k", resellerKeep: 30_000, adminShare: 20_000 });
    expect(april).toMatchObject({ planKey: "plan-60k", resellerKeep: 36_000, adminShare: 24_000 });
  });
});

describe("render-safe clock", () => {
  it("zeroes month windows without a clock but keeps real totals", () => {
    const client = addClient({ name: "Acme" }, MID_MARCH)!;
    grantFreeTrial({ name: "Beta" }, MID_MARCH);
    recordSale(client.id, MID_MARCH);
    // No `now` — what the prerender passes before useNow() fills in the clock.
    const m = resellingMetrics(getReselling());
    expect(m.trialsUsed).toBe(0);
    expect(m.salesThisMonth).toBe(0);
    expect(m.salesRevenueThisMonth).toBe(0);
    expect(m.plan.planKey).toBe("plan-50k"); // base plan
    // Clock-free totals are still real.
    expect(m.totalEarned).toBe(30_000);
    expect(m.totalClients).toBe(2);
    expect(m.pendingDues).toBe(20_000);
    expect(m.paidCommission).toBe(0);
  });
});

describe("helpers", () => {
  it("startOfMonth drops the time and day", () => {
    expect(startOfMonth(MID_MARCH)).toBe(new Date(2026, 2, 1).getTime());
  });

  it("signupLink carries the referral slug", () => {
    const db = getReselling();
    expect(signupLink(db)).toContain(`?ref=${db.signupSlug}`);
  });
});
