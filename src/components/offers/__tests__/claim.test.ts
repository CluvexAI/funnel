// "Claim This Offer": it opens Razorpay and never sends the buyer to the payment page by itself.
import { describe, expect, it } from "vitest";
import { afterPaymentUrl, claimOffer, payPageUrl, type ClaimEnv } from "./../claim";
import type { CheckoutHooks } from "@/components/billing/offer-checkout";

function run(user: ClaimEnv["user"], script?: (h: CheckoutHooks) => void) {
  const out = { navigated: [] as string[], errors: [] as { m: string; link?: { href: string; label: string } }[], cleared: 0, busy: [] as boolean[], started: [] as string[] };
  claimOffer({
    slug: "batch-nov-20", user,
    navigate: (u) => out.navigated.push(u), showError: (m, link) => out.errors.push({ m, link }), clearError: () => { out.cleared++; }, setBusy: (b) => out.busy.push(b),
    start: (async (slug: string, h: CheckoutHooks) => { out.started.push(slug); script?.(h); }) as never,
  });
  return out;
}

describe("Claim this offer", () => {
  it("a reseller: starts the Razorpay payment for this offer, and goes nowhere by itself", () => {
    const o = run({ kind: "reseller" });
    expect(o.started).toEqual(["batch-nov-20"]);
    expect(o.navigated).toEqual([]);
    expect(o.cleared).toBe(1); // an old message is cleared first
  });

  it("after the payment is verified it goes to the screenshot page with the order", () => {
    const o = run({ kind: "reseller" }, (h) => h.onPaid("sub_123"));
    expect(o.navigated).toEqual(["/offer/batch-nov-20/pay?paid=sub_123"]);
  });

  it("without an online gateway it SAYS so (and offers UPI as a link) instead of redirecting", () => {
    const o = run({ kind: "reseller" }, (h) => h.onUpi());
    expect(o.navigated).toEqual([]);
    expect(o.errors).toHaveLength(1);
    expect(o.errors[0].m).toMatch(/Razorpay.*not set up/);
    expect(o.errors[0].link).toEqual({ href: "/offer/batch-nov-20/pay", label: "Pay by UPI instead" });
  });

  it("shows the server's reason when it refuses (not eligible, closed), with no link and no redirect", () => {
    const o = run({ kind: "reseller" }, (h) => h.onError("This offer is for accounts whose access has ended."));
    expect(o.navigated).toEqual([]);
    expect(o.errors).toEqual([{ m: "This offer is for accounts whose access has ended.", link: undefined }]);
  });

  it("an admin cannot pay: it says so and offers a preview link, and does not start a payment or redirect", () => {
    const o = run({ kind: "admin" });
    expect(o.started).toEqual([]);
    expect(o.navigated).toEqual([]);
    expect(o.errors[0].m).toMatch(/admin account cannot pay/);
    expect(o.errors[0].link?.label).toBe("Preview the payment page");
  });

  it("a visitor who is not signed in goes to sign-in and comes back to the offer", () => {
    const o = run(null);
    expect(o.navigated).toEqual(["/reseller/login?next=%2Foffer%2Fbatch-nov-20"]);
    expect(o.started).toEqual([]);
  });

  it("the page addresses", () => {
    expect(payPageUrl("a b")).toBe("/offer/a%20b/pay");
    expect(afterPaymentUrl("x", "sub_1")).toBe("/offer/x/pay?paid=sub_1");
    expect(afterPaymentUrl("x")).toBe("/offer/x/pay?paid=1");
  });
});

describe("the funnel pages", () => {
  it("are the landing page, the screenshot page and the thank-you page, in that order", async () => {
    const { funnelPages, thanksUrl } = await import("./../claim");
    expect(funnelPages("batch-nov-20")).toEqual([
      { key: "landing", label: "Landing page", url: "/offer/batch-nov-20" },
      { key: "upload", label: "Screenshot page", url: "/offer/batch-nov-20/pay" },
      { key: "thanks", label: "Thank-you page", url: "/offer/batch-nov-20/thank-you" },
    ]);
    expect(thanksUrl("a b")).toBe("/offer/a%20b/thank-you");
  });
});
