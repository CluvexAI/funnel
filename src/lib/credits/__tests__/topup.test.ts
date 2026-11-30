import { createHmac } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { amountMinorFor, platformRazorpay, rupeesPerCredit, validCredits } from "../topup";

describe("pricing rules", () => {
  // Platform keys also fall back to saved payment settings: use empty temporary stores, never this machine's .data files.
  const saved = { p: process.env.PAYMENTS_STORE_PATH, pp: process.env.PLATFORM_PAYMENTS_STORE_PATH };
  beforeEach(() => {
    const dir = mkdtempSync(join(tmpdir(), "topup-pay-"));
    process.env.PAYMENTS_STORE_PATH = join(dir, "payments.json");
    process.env.PLATFORM_PAYMENTS_STORE_PATH = join(dir, "platform-payments.json");
  });
  afterEach(() => {
    for (const [k, v] of [["PAYMENTS_STORE_PATH", saved.p], ["PLATFORM_PAYMENTS_STORE_PATH", saved.pp]] as const) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  });

  it("is off until both platform keys are set", () => {
    expect(platformRazorpay({} as NodeJS.ProcessEnv)).toBeNull();
    expect(platformRazorpay({ PLATFORM_RAZORPAY_KEY_ID: "rzp_test_x" } as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(platformRazorpay({ PLATFORM_RAZORPAY_KEY_ID: "k", PLATFORM_RAZORPAY_KEY_SECRET: "s" } as unknown as NodeJS.ProcessEnv)).toEqual({ keyId: "k", keySecret: "s", webhookSecret: "" });
  });
  it("accepts only whole credits within range, and prices them on the server", () => {
    expect(validCredits(500)).toBe(500);
    expect(validCredits("1000")).toBe(1000);
    for (const bad of [99, 100_001, 12.5, -5, "abc", null, NaN]) expect(validCredits(bad), String(bad)).toBeNull();
    expect(rupeesPerCredit({} as NodeJS.ProcessEnv)).toBe(1);
    expect(rupeesPerCredit({ CREDIT_PRICE_INR: "0.5" } as unknown as NodeJS.ProcessEnv)).toBe(0.5);
    expect(rupeesPerCredit({ CREDIT_PRICE_INR: "-3" } as unknown as NodeJS.ProcessEnv)).toBe(1);
    expect(amountMinorFor(500, { CREDIT_PRICE_INR: "1" } as unknown as NodeJS.ProcessEnv)).toBe(50_000);
  });
});

describe("completing a purchase", () => {
  let s: typeof import("../store");
  beforeEach(async () => {
    process.env.CREDITS_STORE_PATH = join(mkdtempSync(join(tmpdir(), "credits-")), "c.json");
    const { vi } = await import("vitest");
    vi.resetModules();
    s = await import("../store");
  });

  it("adds the credits once, however many times the browser and the webhook both report it", () => {
    s.recordTopupOrder({ orderId: "order_1", ws: "rs_1", credits: 500, amountMinor: 50_000, currency: "INR" });
    const before = s.balanceOf("rs_1", 100);
    const first = s.completeTopup("order_1", "pay_1", 100);
    expect(first).toMatchObject({ ok: true, credits: 500, balanceAfter: before + 500, already: false });
    expect(s.completeTopup("order_1", "pay_1", 100)).toMatchObject({ ok: true, already: true, balanceAfter: before + 500 });
    expect(s.balanceOf("rs_1", 100)).toBe(before + 500);
    const topups = s.ledgerOf("rs_1").filter((e) => e.type === "topup");
    expect(topups).toHaveLength(1);
    expect(topups[0].key).toBe("topup:order_1");
  });

  it("refuses an order that was never created here, and credits the account named on the order", () => {
    expect(s.completeTopup("order_x", "pay_1")).toMatchObject({ ok: false });
    s.recordTopupOrder({ orderId: "order_2", ws: "rs_2", credits: 100, amountMinor: 10_000, currency: "INR" });
    s.completeTopup("order_2", "pay_2", 0);
    expect(s.balanceOf("rs_2", 0)).toBe(100);
    expect(s.balanceOf("rs_1", 0)).toBe(0);
  });

  it("the Razorpay signature check rejects a forged payment", async () => {
    const { verifyRazorpaySignature } = await import("@/lib/payments/gateways");
    const good = createHmac("sha256", "secret").update("order_1|pay_1").digest("hex");
    expect(verifyRazorpaySignature("secret", "order_1", "pay_1", good)).toBe(true);
    expect(verifyRazorpaySignature("secret", "order_1", "pay_2", good)).toBe(false);
    expect(verifyRazorpaySignature("other", "order_1", "pay_1", good)).toBe(false);
  });
});

describe("paying by UPI / bank transfer", () => {
  let s: typeof import("../store");
  beforeEach(async () => {
    process.env.CREDITS_STORE_PATH = join(mkdtempSync(join(tmpdir(), "credits-")), "c.json");
    const { vi } = await import("vitest");
    vi.resetModules();
    s = await import("../store");
  });

  it("credits nothing until an admin approves, then exactly once", () => {
    const made = s.requestManualTopup("rs_1", 500, 50_000, "utr 412345678901".replace(" ", ""))!;
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    expect(s.balanceOf("rs_1", 0)).toBe(0);
    expect(s.listTopups({ ws: "rs_1", status: "pending_review" })).toHaveLength(1);
    expect(s.completeTopup(made.orderId, "manual:UTR412345678901", 0)).toMatchObject({ ok: true, already: false, balanceAfter: 500 });
    expect(s.completeTopup(made.orderId, "manual:UTR412345678901", 0)).toMatchObject({ already: true });
    expect(s.balanceOf("rs_1", 0)).toBe(500);
  });

  it("refuses a short reference, a reused reference, and more than 5 waiting payments", () => {
    expect(s.requestManualTopup("rs_1", 500, 50_000, "12")).toMatchObject({ ok: false });
    expect(s.requestManualTopup("rs_1", 500, 50_000, "ABC123456")).toMatchObject({ ok: true });
    expect(s.requestManualTopup("rs_2", 500, 50_000, "abc123456")).toMatchObject({ ok: false, error: expect.stringMatching(/already/) });
    for (let i = 0; i < 4; i++) expect(s.requestManualTopup("rs_1", 100, 10_000, `REF00000${i}`)).toMatchObject({ ok: true });
    expect(s.requestManualTopup("rs_1", 100, 10_000, "REF999999")).toMatchObject({ ok: false, error: expect.stringMatching(/5 payments/) });
  });

  it("a declined request can never be credited, and its reference can be used again", () => {
    const made = s.requestManualTopup("rs_1", 500, 50_000, "DECLINE001");
    if (!made.ok) throw new Error("setup");
    expect(s.rejectTopup(made.orderId, "Not received")?.status).toBe("rejected");
    expect(s.completeTopup(made.orderId, "x", 0)).toMatchObject({ ok: false });
    expect(s.balanceOf("rs_1", 0)).toBe(0);
    expect(s.requestManualTopup("rs_1", 500, 50_000, "DECLINE001")).toMatchObject({ ok: true });
  });

  it("keeps the payee details, trimmed and capped", () => {
    s.setPayee({ upiId: "  shop@upi ", name: "Cluvex" });
    expect(s.getPayee()).toEqual({ upiId: "shop@upi", name: "Cluvex", bank: "" });
    s.setPayee({ bank: "x".repeat(2000) });
    expect(s.getPayee().bank).toHaveLength(600);
  });
});
