import { describe, expect, it } from "vitest";
import { buildDashboard, istMonthRange } from "../dashboard";

const NOW = Date.UTC(2026, 10, 11, 8, 0, 0); // 11 Nov 2026
const day = 86_400_000;
const db = {
  resellers: [
    { id: "root", name: "The Digital Empire", contact: "9911959429", sponsorId: null, code: "root", status: "active" },
    { id: "me", name: "Tanmoy Mondal", contact: "9830115813", sponsorId: "root", code: "tan", status: "trial", trialEndsAt: NOW + 6 * day },
    { id: "a", name: "Madan", contact: "", sponsorId: "root", code: "a", status: "active" },
    { id: "b", name: "Sampat", contact: "", sponsorId: "root", code: "b", status: "active" },
  ],
  clients: [
    ...Array.from({ length: 3 }, () => ({ resellerId: "a", createdAt: NOW - day })),
    { resellerId: "b", createdAt: NOW - 2 * day },
    { resellerId: "a", createdAt: NOW - 40 * day }, // last month: not counted
    { resellerId: "me", createdAt: NOW - day },
  ],
  ledger: [
    { resellerId: "me", resellerKeep: 30000, overrides: [] },
    { resellerId: "a", resellerKeep: 30000, overrides: [{ resellerId: "me", amount: 2000 }] },
  ],
};

describe("buildDashboard", () => {
  it("returns null for an unknown reseller", () => expect(buildDashboard(db, "nope", NOW)).toBeNull());

  it("shows the sponsor and 15-day trial progress", () => {
    const d = buildDashboard(db, "me", NOW)!;
    expect(d.sponsor).toEqual({ name: "The Digital Empire", contact: "9911959429" });
    expect(d.trial).toMatchObject({ active: true, totalDays: 15, daysLeft: 6, elapsedPct: 60 });
  });

  it("sums own keep plus sponsor overrides into Reselling income; agency is 0", () => {
    expect(buildDashboard(db, "me", NOW)!.income).toEqual({ reselling: 32000, digitalAgency: 0, total: 32000 });
    expect(buildDashboard(db, "b", NOW)!.income.total).toBe(0);
  });

  it("ranks this IST month's new accounts and flags the signed-in reseller", () => {
    const lb = buildDashboard(db, "me", NOW)!.leaderboard;
    expect(lb.monthLabel).toBe("NOVEMBER 2026");
    expect(lb.rows.map((r) => [r.name, r.accounts])).toEqual([["Madan", 3], ["Sampat", 1], ["Tanmoy Mondal", 1]]);
    expect(lb.top?.name).toBe("Madan");
    expect(lb.rows[1].behindLeader).toBe(2);
    expect(lb.rows.find((r) => r.isMe)?.name).toBe("Tanmoy Mondal");
  });

  it("uses India time for the month boundary", () => {
    // 31 Oct 2026 19:00 UTC is already 1 Nov 00:30 in IST
    expect(istMonthRange(Date.UTC(2026, 9, 31, 19, 0)).label).toBe("NOVEMBER 2026");
  });
});
