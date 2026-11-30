import { describe, expect, it } from "vitest";
import {
  defaultGiveaway,
  defaultVip,
  emptyOffers,
  entryPoints,
  leadflowStats,
  makeCode,
  pickWinner,
  referrerBalances,
  sanitizeGiveaway,
  sanitizeVip,
} from "../offers";
import type { GiveawayEntry, LeadflowOffer } from "../types";

const entry = (id: string, points: number, createdAt: number): GiveawayEntry => ({ id, name: id, phone: "9999999999", answers: {}, done: [], points, createdAt });

describe("giveaway", () => {
  it("highest points wins; ties go to the earliest entry", () => {
    const w = pickWinner([entry("a", 10, 3), entry("b", 25, 5), entry("c", 25, 4)]);
    expect(w?.id).toBe("c");
    expect(pickWinner([])).toBeNull();
  });
  it("scores only the actions actually completed", () => {
    const g = defaultGiveaway();
    expect(entryPoints(g.actions, ["a_ig", "a_buy", "nope"])).toBe(25);
  });
  it("requires a prize and at least one earn action", () => {
    const g = defaultGiveaway();
    expect(sanitizeGiveaway({ prize: "", actions: g.actions }, g).ok).toBe(false);
    expect(sanitizeGiveaway({ prize: "Cake", actions: [] }, g).ok).toBe(false);
  });
  it("clamps points, normalises the code and keeps entries intact", () => {
    const g = { ...defaultGiveaway(), entries: [entry("a", 5, 1)] };
    const r = sanitizeGiveaway(
      { prize: "Cake", actions: [{ id: "x", kind: "bogus", label: "Do it", points: 99999 }], consolation: { mode: "code", code: "save 100!", label: "₹100 OFF" }, cadence: "yearly" },
      g,
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.actions[0]).toMatchObject({ kind: "visit", points: 1000 });
      expect(r.value.consolation.code).toBe("SAVE100");
      expect(r.value.cadence).toBe("daily");
      expect(r.value.entries).toHaveLength(1);
    }
  });
});

describe("vip", () => {
  it("clamps discount to 0–100 and drops blank perks", () => {
    const v = sanitizeVip({ price: -5, discountPct: 250, perks: ["A", " ", "B"], rewards: [] }, defaultVip());
    expect(v.price).toBe(0);
    expect(v.discountPct).toBe(100);
    expect(v.perks).toEqual(["A", "B"]);
  });
  it("makes unique, unambiguous unlock codes", () => {
    const taken = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const c = makeCode("VIP", taken);
      expect(c).toMatch(/^VIP-[A-HJ-NP-Z2-9]{5}$/);
      expect(taken.has(c)).toBe(false);
      taken.add(c);
    }
  });
});

describe("leadflow", () => {
  const lf: LeadflowOffer = {
    campaigns: [{ id: "c1", name: "Diwali", leadPrice: 100, fields: ["Name"], active: true, createdAt: 1 }],
    referrers: [
      { id: "r1", name: "Asha", phone: "", code: "R-1", createdAt: 1 },
      { id: "r2", name: "Ravi", phone: "", code: "R-2", createdAt: 1 },
    ],
    leads: [
      { id: "l1", campaignId: "c1", referrerId: "r1", name: "A", phone: "", email: "", city: "", message: "", status: "qualified", createdAt: 1 },
      { id: "l2", campaignId: "c1", referrerId: "r1", name: "B", phone: "", email: "", city: "", message: "", status: "converted", createdAt: 1 },
      { id: "l3", campaignId: "c1", referrerId: "r1", name: "C", phone: "", email: "", city: "", message: "", status: "rejected", createdAt: 1 },
      { id: "l4", campaignId: "c1", referrerId: "r2", name: "D", phone: "", email: "", city: "", message: "", status: "new", createdAt: 1 },
    ],
    payouts: [{ id: "p1", referrerId: "r1", amount: 50, note: "", paidAt: 1 }],
  };
  it("pays only for qualified/converted leads and subtracts what was paid", () => {
    const b = referrerBalances(lf);
    expect(b[0]).toMatchObject({ leads: 3, qualified: 2, earned: 200, paid: 50, balance: 150 });
    expect(b[1]).toMatchObject({ earned: 0, balance: 0 });
  });
  it("computes overview stats", () => {
    expect(leadflowStats(lf)).toEqual({ total: 4, qualified: 2, conversionRate: 25, paidOut: 50 });
    expect(leadflowStats(emptyOffers("p").leadflow).conversionRate).toBe(0);
  });
});
