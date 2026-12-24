// Credits for coding runs: charged before the run, the unused part returned, nothing spent means nothing charged, and a
// reseller is never charged more than the hold. Uses a real credits store in a temporary folder.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const quota = vi.hoisted(() => ({ ok: true }));
vi.mock("@/lib/credits/meter", () => ({ startingCreditsOf: () => 100 }));
vi.mock("@/lib/workspace-quota", () => ({
  checkQuota: () => (quota.ok ? { ok: true } : { ok: false, rule: { tool: "ai-coding", limit: 3, period: "day" }, used: 3 }),
  takeQuota: () => true,
  quotaMessage: () => "Daily limit reached for the AI Coding Agent.",
}));

let usage: typeof import("../usage");
let credits: typeof import("@/lib/credits/store");
const saved = process.env.AI_CODING_CREDITS_PER_USD;

beforeEach(async () => {
  vi.resetModules();
  quota.ok = true;
  delete process.env.AI_CODING_CREDITS_PER_USD;
  process.env.CREDITS_STORE_PATH = path.join(mkdtempSync(path.join(tmpdir(), "ai-coding-credits-")), "credits.json");
  usage = await import("../usage");
  credits = await import("@/lib/credits/store");
});
afterEach(() => {
  if (saved === undefined) delete process.env.AI_CODING_CREDITS_PER_USD; else process.env.AI_CODING_CREDITS_PER_USD = saved;
});

const hold = (ws: string | null) => {
  const h = usage.holdForRun(ws);
  if (!h.ok) throw new Error(h.error);
  return h;
};

describe("hold", () => {
  it("charges the price up front and caps the run to a dollar budget the hold covers", () => {
    const h = hold("rs_u");
    expect(h).toMatchObject({ held: 40, budgetUsd: 0.67 });
    expect(credits.balanceOf("rs_u", 100)).toBe(60);
    expect(h.budgetUsd * usage.creditsPerUsd()).toBeLessThanOrEqual(h.held + 1); // never more than the hold, give or take rounding
  });

  it("does not meter the agency, but still caps its runs", () => {
    const h = hold(null);
    expect(h).toMatchObject({ key: null, held: 0, budgetUsd: 0.67 });
    expect(usage.settleRun(h, { ok: true, costUsd: 0.2 })).toBe(12);
  });

  it("follows the admin's price and the credits-per-dollar setting", () => {
    credits.setPrice("ai-coding", 100);
    process.env.AI_CODING_CREDITS_PER_USD = "100";
    expect(hold("rs_u")).toMatchObject({ held: 100, budgetUsd: 1 });
    expect(usage.budgetFor(40)).toBe(0.4);
  });

  it("refuses a workspace without enough credits, and charges nothing", () => {
    credits.adjust("rs_poor", -70, "test", "t", "adjustment", 100);
    const h = usage.holdForRun("rs_poor");
    expect(h).toMatchObject({ ok: false, status: 402, code: "credits" });
    expect(credits.balanceOf("rs_poor", 100)).toBe(30);
  });

  it("refuses a workspace that reached its quota, and charges nothing", () => {
    quota.ok = false;
    expect(usage.holdForRun("rs_u")).toMatchObject({ ok: false, status: 429, code: "quota", error: "Daily limit reached for the AI Coding Agent." });
    expect(credits.balanceOf("rs_u", 100)).toBe(100);
  });
});

describe("settle", () => {
  it("returns the part of the hold the run did not use", () => {
    const h = hold("rs_u");
    expect(usage.settleRun(h, { ok: true, costUsd: 0.2 })).toBe(12);
    expect(credits.balanceOf("rs_u", 100)).toBe(88);
  });

  it("is safe to run twice", () => {
    const h = hold("rs_u");
    usage.settleRun(h, { ok: true, costUsd: 0.2 });
    usage.settleRun(h, { ok: true, costUsd: 0.2 });
    expect(credits.balanceOf("rs_u", 100)).toBe(88);
    const empty = hold("rs_u");
    usage.settleRun(empty, { ok: false, costUsd: 0 });
    usage.settleRun(empty, { ok: false, costUsd: 0 });
    expect(credits.balanceOf("rs_u", 100)).toBe(88);
  });

  it("refunds everything when nothing was spent", () => {
    const h = hold("rs_u");
    expect(usage.settleRun(h, { ok: false, costUsd: 0 })).toBe(0);
    expect(credits.balanceOf("rs_u", 100)).toBe(100);
  });

  it("charges at least the minimum for a run that did something", () => {
    const h = hold("rs_u");
    expect(usage.settleRun(h, { ok: true, costUsd: 0.01 })).toBe(usage.MIN_RUN_CREDITS);
    expect(credits.balanceOf("rs_u", 100)).toBe(95);
  });

  it("never charges more than the hold, even if the run overshot its budget", () => {
    const h = hold("rs_u");
    expect(usage.settleRun(h, { ok: true, costUsd: 5 })).toBe(40);
    expect(credits.balanceOf("rs_u", 100)).toBe(60);
  });

  it("treats a bad cost as no cost", () => {
    for (const cost of [Number.NaN, -3, Number.POSITIVE_INFINITY * 0]) {
      const h = hold("rs_u");
      expect(usage.settleRun(h, { ok: false, costUsd: cost })).toBe(0);
    }
    expect(credits.balanceOf("rs_u", 100)).toBe(100);
  });
});
