import { createHmac } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { paypalMatches, stripeForm, verifyRazorpaySignature } from "../gateways";
import {
  availableGateways, availableMethods, defaultGatewaySettings, formatMoney, keyMode, pickGateway, sanitizeGatewayPatch, sanitizeLinkPatch, toMinor, toPublicLink, viewOf,
} from "../shared";
import { cancelPendingTransaction, createLink, disconnectGateway, findPendingManual, getGatewaySettings, getLinkBySlug, listTransactions, markTransactionPaid, paymentTotals, recordTransaction, saveGatewaySettings, updateLink } from "../store";

describe("gateway settings validation", () => {
  it("accepts real-looking keys and rejects the wrong kind", () => {
    expect(sanitizeGatewayPatch({ razorpay: { keyId: "rzp_test_AbCdEf123456", keySecret: "s3cret" } }).error).toBeUndefined();
    expect(sanitizeGatewayPatch({ razorpay: { keyId: "sk_live_123456789012" } }).error).toMatch(/Razorpay Key ID/);
    expect(sanitizeGatewayPatch({ stripe: { secretKey: "rzp_test_abcdef123456" } }).error).toMatch(/Stripe secret key/);
    expect(sanitizeGatewayPatch({ stripe: { secretKey: "sk_test_abcdefghij12", publishableKey: "pk_test_abcdefghij12" } }).error).toBeUndefined();
    expect(sanitizeGatewayPatch({ stripe: { publishableKey: "sk_test_abcdefghij12" } }).error).toMatch(/publishable/);
  });
  it("blank secrets mean 'keep', disconnect and default are recognised", () => {
    expect(sanitizeGatewayPatch({ razorpay: { keySecret: "  " } }).patch.razorpay).toEqual({});
    expect(sanitizeGatewayPatch({ disconnect: "stripe" }).disconnect).toBe("stripe");
    expect(sanitizeGatewayPatch({ defaultGateway: "stripe" }).patch.defaultGateway).toBe("stripe");
  });
  it("never exposes secrets in the browser view", () => {
    const s = defaultGatewaySettings();
    s.razorpay = { keyId: "rzp_live_abcdef123456", keySecret: "SUPERSECRETVALUE", enabled: true };
    s.stripe = { publishableKey: "", secretKey: "sk_test_abcdefghij1234", enabled: true };
    const json = JSON.stringify(viewOf(s));
    expect(json).not.toContain("SUPERSECRETVALUE");
    expect(json).not.toContain("sk_test_abcdefghij1234");
    expect(viewOf(s).razorpay).toMatchObject({ hasSecret: true, secretHint: "••••ALUE", mode: "live", connected: true });
    expect(viewOf(s).stripe.mode).toBe("test");
  });
  it("picks a gateway: preferred, then default, then whatever is available", () => {
    const s = defaultGatewaySettings();
    expect(pickGateway(s)).toBeNull();
    s.stripe = { publishableKey: "", secretKey: "sk_test_abcdefghij1234", enabled: true };
    expect(pickGateway(s)).toBe("stripe"); // the default (razorpay) isn't available
    s.razorpay = { keyId: "rzp_test_abcdef123456", keySecret: "x", enabled: true };
    expect(pickGateway(s)).toBe("razorpay");
    expect(pickGateway(s, "stripe")).toBe("stripe");
    s.razorpay.enabled = false;
    expect(availableGateways(s)).toEqual(["stripe"]);
    expect(keyMode("nope")).toBe("");
  });
});

describe("pay links", () => {
  it("validates amount, currency and redirect", () => {
    expect(sanitizeLinkPatch({ title: "Call", amount: "499.999", currency: "USD" }).patch).toMatchObject({ title: "Call", amount: 500, currency: "USD" });
    expect(sanitizeLinkPatch({ amount: 0 }).error).toBeTruthy();
    expect(sanitizeLinkPatch({ amount: "abc" }).error).toBeTruthy();
    expect(sanitizeLinkPatch({ title: "  " }).error).toBeTruthy();
    expect(sanitizeLinkPatch({ currency: "XXX" }).patch.currency).toBeUndefined();
    expect(sanitizeLinkPatch({ redirectUrl: "javascript:alert(1)" }).patch.redirectUrl).toBe("");
    expect(sanitizeLinkPatch({ redirectUrl: "https://ok.com/thanks" }).patch.redirectUrl).toBe("https://ok.com/thanks");
  });
  it("money helpers", () => {
    expect(toMinor(499)).toBe(49900);
    expect(toMinor(19.99)).toBe(1999);
    expect(formatMoney(1499, "INR")).toBe("₹1,499");
    expect(formatMoney(19.5, "USD")).toBe("$19.50");
  });
});

describe("gateway helpers", () => {
  it("verifies the Razorpay checkout signature", () => {
    const sig = createHmac("sha256", "secret").update("order_1|pay_1").digest("hex");
    expect(verifyRazorpaySignature("secret", "order_1", "pay_1", sig)).toBe(true);
    expect(verifyRazorpaySignature("secret", "order_1", "pay_2", sig)).toBe(false);
    expect(verifyRazorpaySignature("other", "order_1", "pay_1", sig)).toBe(false);
    expect(verifyRazorpaySignature("secret", "order_1", "pay_1", "short")).toBe(false);
    expect(verifyRazorpaySignature("", "order_1", "pay_1", sig)).toBe(false);
  });
  it("encodes Stripe form fields and skips empties", () => {
    const f = stripeForm({ mode: "payment", "metadata[linkId]": "pay_1", customer_email: "", "line_items[0][quantity]": 1 });
    expect(f.get("mode")).toBe("payment");
    expect(f.get("metadata[linkId]")).toBe("pay_1");
    expect(f.get("line_items[0][quantity]")).toBe("1");
    expect(f.has("customer_email")).toBe(false);
  });
});

describe("payments store", () => {
  let prev: string | undefined;
  let file: string;
  beforeEach(() => {
    prev = process.env.PAYMENTS_STORE_PATH;
    file = path.join(mkdtempSync(path.join(tmpdir(), "payments-")), "p.json");
    process.env.PAYMENTS_STORE_PATH = file;
  });
  afterEach(() => { if (prev === undefined) delete process.env.PAYMENTS_STORE_PATH; else process.env.PAYMENTS_STORE_PATH = prev; });

  const base = { title: "Strategy call", description: "", amount: 999, currency: "INR" as const, kind: "service" as const, gateway: "auto" as const, active: true, successMessage: "ok", redirectUrl: "" };

  it("saving keys switches the gateway on; disconnect wipes it", () => {
    saveGatewaySettings({ stripe: { secretKey: "sk_test_abcdefghij1234" } });
    expect(getGatewaySettings().stripe.enabled).toBe(true);
    saveGatewaySettings({ stripe: { enabled: false } });
    saveGatewaySettings({ stripe: { publishableKey: "pk_test_abcdefghij1234" } }); // a later edit doesn't re-enable
    expect(getGatewaySettings().stripe.enabled).toBe(false);
    expect(getGatewaySettings().stripe.secretKey).toBe("sk_test_abcdefghij1234"); // kept
    disconnectGateway("stripe");
    expect(getGatewaySettings().stripe.secretKey).toBe("");
  });
  it("creates links with unique slugs and exposes only public fields", () => {
    const a = createLink(base), b = createLink(base);
    expect(a.slug).toBe("strategy-call");
    expect(b.slug).toBe("strategy-call-2");
    expect(getLinkBySlug("strategy-call")?.id).toBe(a.id);
    expect(Object.keys(toPublicLink(a)).sort()).toEqual(["amount", "currency", "description", "kind", "redirectUrl", "slug", "successMessage", "title"]);
    expect(updateLink(a.id, { active: false })?.active).toBe(false);
  });
  it("records a payment once (refresh-safe) and totals per currency", () => {
    const t = { refId: "pay_1", kind: "service" as const, title: "Call", gateway: "stripe" as const, amount: 10.5, currency: "USD", customerName: "A", customerEmail: "a@x.com", providerPaymentId: "pi_1" };
    recordTransaction(t); recordTransaction(t);
    recordTransaction({ ...t, providerPaymentId: "pi_2", amount: 4.5 });
    expect(listTransactions()).toHaveLength(2);
    expect(paymentTotals()).toEqual({ count: 2, byCurrency: { USD: 15 } });
  });
  it("stores secrets on disk but the view never contains them", () => {
    saveGatewaySettings({ razorpay: { keyId: "rzp_test_abcdef123456", keySecret: "TOPSECRET" } });
    expect(readFileSync(file, "utf8")).toContain("TOPSECRET");
    expect(JSON.stringify(viewOf(getGatewaySettings()))).not.toContain("TOPSECRET");
  });
});

describe("PayPal + manual (COD) methods", () => {
  const id = "AbCdEf1234567890AbCdEf1234567890";
  it("validates PayPal credentials and COD fields", () => {
    expect(sanitizeGatewayPatch({ paypal: { clientId: "short" } }).error).toMatch(/PayPal Client ID/);
    const ok = sanitizeGatewayPatch({ paypal: { clientId: id, clientSecret: id + "x", mode: "live" }, cod: { enabled: true, label: "  ", instructions: " Pay by UPI " }, defaultGateway: "paypal" });
    expect(ok.error).toBeUndefined();
    expect(ok.patch.paypal).toMatchObject({ clientId: id, mode: "live" });
    expect(ok.patch.cod).toEqual({ enabled: true, label: "Cash on Delivery", instructions: "Pay by UPI" });
    expect(ok.patch.defaultGateway).toBe("paypal");
    expect(sanitizeGatewayPatch({ disconnect: "paypal" }).disconnect).toBe("paypal");
  });
  it("lists COD as a method only when enabled, and never leaks the PayPal secret", () => {
    const s = defaultGatewaySettings();
    expect(availableMethods(s)).toEqual([]);
    s.cod.enabled = true; s.paypal = { clientId: id, clientSecret: "PPSECRETVALUE0000000000", mode: "sandbox", enabled: true };
    expect(availableMethods(s)).toEqual(["paypal", "cod"]);
    expect(JSON.stringify(viewOf(s))).not.toContain("PPSECRETVALUE");
  });
  it("only accepts a PayPal capture that matches reference, amount and currency", () => {
    const r = { status: "COMPLETED", captureStatus: "COMPLETED", referenceId: "crs_1", captureId: "c1", amount: 49, currency: "USD", payerEmail: "", payerName: "" };
    expect(paypalMatches(r, { referenceId: "crs_1", amount: 49, currency: "usd" })).toBe(true);
    expect(paypalMatches(r, { referenceId: "crs_2", amount: 49, currency: "USD" })).toBe(false);
    expect(paypalMatches(r, { referenceId: "crs_1", amount: 5, currency: "USD" })).toBe(false);
    expect(paypalMatches({ ...r, captureStatus: "PENDING" }, { referenceId: "crs_1", amount: 49, currency: "USD" })).toBe(false);
  });
  describe("pending orders", () => {
    let prev: string | undefined;
    beforeEach(() => { prev = process.env.PAYMENTS_STORE_PATH; process.env.PAYMENTS_STORE_PATH = path.join(mkdtempSync(path.join(tmpdir(), "payments-")), "p.json"); });
    afterEach(() => { if (prev === undefined) delete process.env.PAYMENTS_STORE_PATH; else process.env.PAYMENTS_STORE_PATH = prev; });
    const order = { refId: "crs_1", kind: "course" as const, title: "C", gateway: "cod" as const, status: "pending" as const, claimToken: "tok", amount: 100, currency: "INR", customerName: "A", customerEmail: "A@x.com", providerPaymentId: "" };
    it("stays out of totals until marked paid; cancel only removes pending", () => {
      const t = recordTransaction(order);
      expect(findPendingManual("crs_1", "a@x.com")?.id).toBe(t.id);
      expect(paymentTotals()).toEqual({ count: 0, byCurrency: {} });
      expect(markTransactionPaid(t.id)?.status).toBe("paid");
      expect(markTransactionPaid(t.id)).toBeNull();
      expect(paymentTotals()).toEqual({ count: 1, byCurrency: { INR: 100 } });
      expect(cancelPendingTransaction(t.id)).toBeNull();
      const u = recordTransaction(order);
      expect(cancelPendingTransaction(u.id)?.id).toBe(u.id);
    });
  });
});
