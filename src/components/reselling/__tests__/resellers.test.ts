// Multi-reseller model: sponsor tree, admin-defined per-reseller terms, upline overrides.

import { beforeEach, describe, expect, it } from "vitest";
import {
  addClient,
  addReseller,
  downlineOf,
  getReselling,
  recordSale,
  removeReseller,
  resetResellingStore,
  resellingMetrics,
  resellerTree,
  ROOT_RESELLER_ID,
  setSponsor,
  settleEntry,
  signupLink,
  updateReseller,
  uplineOf,
} from "../store";

const NOW = new Date(2026, 2, 15).getTime();

function make(name: string, sponsorId: string | null, terms = {}) {
  const r = addReseller({ name, sponsorId, terms }, NOW);
  if (!r.ok) throw new Error(`addReseller ${name}: ${r.reason}`);
  return r.reseller;
}

beforeEach(() => resetResellingStore());

describe("sponsor tree", () => {
  it("starts with one root reseller and builds a tree with unlimited depth", () => {
    expect(getReselling().resellers.map((r) => r.id)).toEqual([ROOT_RESELLER_ID]);
    const a = make("A", ROOT_RESELLER_ID);
    const b = make("B", a.id);
    const c = make("C", b.id);
    const d = make("D", c.id);
    const db = getReselling();
    expect(resellerTree(db).map((r) => [r.reseller.name, r.depth])).toEqual([
      ["Main reseller", 0], ["A", 1], ["B", 2], ["C", 3], ["D", 4],
    ]);
    // Partner view under A: A does NOT see itself, only resellers appointed under A (with B at depth 0)
    expect(resellerTree(db, a.id).map((r) => [r.reseller.name, r.depth])).toEqual([
      ["B", 0], ["C", 1], ["D", 2],
    ]);
    expect(resellerTree(db, d.id)).toEqual([]);
    expect(downlineOf(db, a.id).map((r) => r.id)).toEqual([b.id, c.id, d.id]);
    // payouts reach only payoutLevels (2) sponsors up
    expect(uplineOf(db, d.id).map((r) => r.id)).toEqual([c.id, b.id]);
  });

  it("rejects cycles and unknown sponsors, and generates unique codes", () => {
    const a = make("Same Name", ROOT_RESELLER_ID);
    const b = make("Same Name", a.id);
    expect(a.code).not.toBe(b.code);
    expect(setSponsor(a.id, b.id)).toEqual({ ok: false, reason: "cycle" });
    expect(setSponsor(a.id, a.id)).toEqual({ ok: false, reason: "cycle" });
    expect(addReseller({ name: "X", sponsorId: "nope" }).ok).toBe(false);
    expect(setSponsor(b.id, null)).toEqual({ ok: true });
  });

  it("each reseller has its own signup link", () => {
    const a = make("Alpha", null);
    expect(signupLink(getReselling(), a.id)).toContain(`?ref=${a.code}`);
    expect(signupLink(getReselling(), a.id)).not.toBe(signupLink(getReselling(), ROOT_RESELLER_ID));
  });
});

describe("per-reseller terms and upline overrides", () => {
  it("splits a sale into seller keep, L1/L2 overrides and the admin remainder", () => {
    const l2 = make("Grand", null);
    const l1 = make("Parent", l2.id);
    const seller = make("Seller", l1.id, { resellerKeep: 25_000, sponsorOverrides: [3_000, 1_000] });
    const client = addClient({ name: "Acme", resellerId: seller.id }, NOW)!;
    const sale = recordSale(client.id, NOW)!;
    expect(sale).toMatchObject({ resellerId: seller.id, saleAmount: 50_000, resellerKeep: 25_000, adminShare: 21_000 });
    expect(sale.overrides).toEqual([
      { resellerId: l1.id, level: 1, amount: 3_000 },
      { resellerId: l2.id, level: 2, amount: 1_000 },
    ]);
    const db = getReselling();
    expect(resellingMetrics(db, NOW, seller.id).totalEarned).toBe(25_000);
    expect(resellingMetrics(db, NOW, l1.id).totalEarned).toBe(3_000);
    expect(resellingMetrics(db, NOW, l2.id).totalEarned).toBe(1_000);
    expect(resellingMetrics(db, NOW, l1.id).totalClients).toBe(0);
    // program-wide: keep + overrides
    expect(resellingMetrics(db, NOW).totalEarned).toBe(29_000);
    settleEntry(sale.id, NOW);
    expect(resellingMetrics(getReselling(), NOW, l1.id).paidCommission).toBe(3_000);
  });

  it("freezes terms at sale time and skips a missing upline level", () => {
    const top = make("Top", null, { sponsorOverrides: [0, 0] });
    const s = make("S", top.id, { sponsorOverrides: [2_000, 5_000] }); // no L2 sponsor exists
    const c = addClient({ name: "C", resellerId: s.id }, NOW)!;
    const first = recordSale(c.id, NOW)!;
    expect(first.overrides).toEqual([{ resellerId: top.id, level: 1, amount: 2_000 }]);
    updateReseller(s.id, { terms: { resellerKeep: 10_000 } }, NOW);
    expect(getReselling().ledger.find((e) => e.id === first.id)!.resellerKeep).toBe(30_000); // unchanged
    expect(recordSale(c.id, NOW)!.resellerKeep).toBe(10_000);
  });

  it("refuses terms that exceed the sale amount", () => {
    expect(addReseller({ name: "Greedy", terms: { resellerKeep: 49_000, sponsorOverrides: [2_000, 0] } }, NOW)).toEqual({ ok: false, reason: "terms" });
    const r = make("Ok", null);
    expect(updateReseller(r.id, { terms: { sponsorOverrides: [30_000, 30_000] } }, NOW)).toEqual({ ok: false, reason: "terms" });
  });

  it("suspended resellers cannot record sales; used resellers cannot be deleted", () => {
    const r = make("R", null);
    const c = addClient({ name: "C", resellerId: r.id }, NOW)!;
    updateReseller(r.id, { status: "suspended" }, NOW);
    expect(recordSale(c.id, NOW)).toBeNull();
    expect(removeReseller(r.id)).toEqual({ ok: false, reason: "in_use" });
    expect(removeReseller(ROOT_RESELLER_ID)).toEqual({ ok: false, reason: "root" });
    const empty = make("Empty", null);
    expect(removeReseller(empty.id)).toEqual({ ok: true });
  });
});

describe("invite name", () => {
  it("is empty by default, set by admin, tidied and capped, and falls back to the first name", async () => {
    const { inviteDisplayName, INVITE_NAME_MAX, ROOT_RESELLER_ID: ROOT } = await import("../store");
    const r = addReseller({ name: "Asha Kumar" }, NOW);
    if (!r.ok) throw new Error("add");
    expect(r.reseller.inviteName).toBe("");
    expect(inviteDisplayName(r.reseller)).toBe("Asha");
    expect(updateReseller(r.reseller.id, { inviteName: "   Coach   Asha  " }, NOW)).toEqual({ ok: true });
    const saved = getReselling().resellers.find((x) => x.id === r.reseller.id)!;
    expect(saved.inviteName).toBe("Coach Asha");
    expect(inviteDisplayName(saved)).toBe("Coach Asha");
    updateReseller(r.reseller.id, { inviteName: "x".repeat(200) }, NOW);
    expect(getReselling().resellers.find((x) => x.id === r.reseller.id)!.inviteName.length).toBe(INVITE_NAME_MAX);
    updateReseller(r.reseller.id, { inviteName: "" }, NOW);
    expect(inviteDisplayName(getReselling().resellers.find((x) => x.id === r.reseller.id)!)).toBe("Asha");
    // the built-in main reseller can be given one too
    expect(updateReseller(ROOT, { inviteName: "Tanmoy" }, NOW)).toEqual({ ok: true });
    expect(getReselling().resellers.find((x) => x.id === ROOT)!.inviteName).toBe("Tanmoy");
  });

  it("can be set when adding a reseller", () => {
    const r = addReseller({ name: "Rahul Sharma", inviteName: " Rahul  Sir " }, NOW);
    expect(r.ok && r.reseller.inviteName).toBe("Rahul Sir");
  });
});

describe("signup offer deadline", () => {
  it("is off by default, can be set to a future time, and can be removed", async () => {
    const { setSignupOfferEndsAt } = await import("../store");
    expect(getReselling().signupOfferEndsAt).toBeNull();
    expect(setSignupOfferEndsAt(NOW + 3_600_000, NOW)).toEqual({ ok: true });
    expect(getReselling().signupOfferEndsAt).toBe(NOW + 3_600_000);
    expect(setSignupOfferEndsAt(null, NOW)).toEqual({ ok: true });
    expect(getReselling().signupOfferEndsAt).toBeNull();
  });

  it("refuses a deadline that is not in the future, and leaves the old one alone", async () => {
    const { setSignupOfferEndsAt } = await import("../store");
    setSignupOfferEndsAt(NOW + 1000, NOW);
    expect(setSignupOfferEndsAt(NOW, NOW)).toEqual({ ok: false, reason: "past" });
    expect(setSignupOfferEndsAt(NOW - 5000, NOW)).toEqual({ ok: false, reason: "past" });
    expect(setSignupOfferEndsAt(Number.NaN, NOW)).toEqual({ ok: false, reason: "invalid" });
    expect(getReselling().signupOfferEndsAt).toBe(NOW + 1000);
  });
});
