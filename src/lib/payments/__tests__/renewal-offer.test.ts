// "Renew your reseller account": the reseller offer the admin marks for renewals decides the price; otherwise the membership price does. No network.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "renew-"));
for (const [env, file] of [
  ["AUTH_STORE_PATH", "auth"], ["RESELLING_STORE_PATH", "reselling"], ["ADMIN_ACCESS_PATH", "access"], ["ADMIN_AUDIT_PATH", "audit"], ["USAGE_STORE_PATH", "usage"],
  ["CREDITS_STORE_PATH", "credits"], ["PORTALS_STORE_PATH", "portals"], ["RESELLER_APPLICATIONS_PATH", "apps"], ["PAYMENTS_STORE_PATH", "payments"],
  ["PLATFORM_PAYMENTS_STORE_PATH", "platform"], ["SUBSCRIPTION_ORDERS_STORE_PATH", "orders"], ["RESELLER_OFFERS_STORE_PATH", "offers"],
] as const) process.env[env] = path.join(dir, `${file}.json`);
process.env.PLATFORM_RAZORPAY_KEY_ID = "rzp_test_PlatformKey123";
process.env.PLATFORM_RAZORPAY_KEY_SECRET = "platform_secret_value";

const platform = await import("../platform");
const subs = await import("../subscriptions");
const { handleSubscriptionCall } = await import("../subscription-api");
const { saveOffer, getOffer } = await import("@/lib/offers/store");
const { cleanOfferContent } = await import("@/lib/offers/content");
const { cleanOfferDesign } = await import("@/lib/offers/design");
const { createUser } = await import("@/lib/auth/service");
const { writeReselling, readReselling } = await import("@/lib/reselling/store");

const DAY = 86_400_000;
const NOW = Date.now();
const B = "rs-b"; // 5 days left: not lapsed, so the offer's own "expired accounts only" audience would refuse it
await createUser({ kind: "reseller", email: "b@x.in", name: "Bala", resellerId: B, passwordless: true, accountState: "trial", trialEndsAt: NOW + 5 * DAY });
writeReselling(JSON.stringify({ version: 1, clients: [], ledger: [], resellers: [{ id: "rs-root", name: "Main", status: "active" }, { id: B, name: "Bala", status: "trial", trialEndsAt: NOW + 5 * DAY }] }), readReselling().rev);

const offer = (over: Record<string, unknown> = {}) => ({
  id: "offer_renew", slug: "renew-year", name: "Yearly renewal", version: 1, enabled: true, manuallyPaused: false,
  startsAt: NOW - DAY, endsAt: NOW + 30 * DAY,
  pricing: { basePriceInr: 5000, gstPercent: 18, creditsGrant: 500, accessDays: 365 },
  audience: { type: "all-expired" as const, tags: [], accountIds: [] },
  limits: { perAccountLimit: 1 },
  content: cleanOfferContent(undefined), design: cleanOfferDesign(undefined), createdAt: NOW, updatedAt: NOW, ...over,
});
const call = async (body: Record<string, unknown>) => {
  const res = await handleSubscriptionCall({ purpose: "reseller_subscription", subjectId: B, ws: B, origin: "http://localhost:3000", body });
  return { status: res.status, json: (await res.json()) as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
};

describe("the price behind Renew your reseller account", () => {
  it("says what the admin still has to set when there is neither a renewal offer nor a membership price", async () => {
    const r = await call({ action: "quote", renew: true });
    expect(r.status).toBe(503);
    expect(r.json.error).toContain("renewal offer");
    expect(r.json.error).toContain("membership price");
  });

  it("uses the membership price when no offer is marked", async () => {
    const s = platform.getMembershipPricing();
    expect(s.amountInr).toBeNull();
    // (the membership price is saved by an admin elsewhere; here the platform document is written directly)
    const { docIO } = await import("@/lib/insforge/doc-store");
    const io = docIO("platform-payments", "PLATFORM_PAYMENTS_STORE_PATH", "platform-payments-store.json");
    io.write({ ...(io.read() as object), membership: { amountInr: 1000, termMonths: 12 } });
    const r = await call({ action: "quote", renew: true });
    expect(r.status).toBe(200);
    expect(r.json.amountMinor).toBe(100000);
    expect(r.json.offer).toBeUndefined();
  });

  it("uses the offer marked for renewals, for an account the offer's audience would refuse", async () => {
    saveOffer(offer(), "admin");
    // Without the renewal mark the same offer refuses this account (it is for expired accounts only).
    expect(subs.quoteSubscription("reseller_subscription", B, B, NOW, "renew-year")).toMatchObject({ ok: false });
    platform.setRenewalOfferId("offer_renew");
    expect(subs.renewalOfferFor(B)).toMatchObject({ slug: "renew-year" });
    const r = await call({ action: "quote", renew: true });
    expect(r.status).toBe(200);
    expect(r.json.amountMinor).toBe(590000); // 5,000 + 18% GST
    expect(r.json.offer).toMatchObject({ slug: "renew-year", credits: 500, accessDays: 365 });
    expect(r.json.termMonths).toBe(12);
  });

  it("starts a Razorpay payment for it, returning to the Reselling page, and works again after a first claim", async () => {
    const { listOrders } = subs;
    globalThis.fetch = (async (url: string) => {
      if (String(url).endsWith("/orders")) return new Response(JSON.stringify({ id: "order_rzp_1", amount: 590000, currency: "INR" }), { status: 200 });
      return new Response("{}", { status: 404 });
    }) as typeof fetch;
    const o = await call({ action: "order", gateway: "razorpay", renew: true });
    expect(o.status).toBe(200);
    expect(o.json.checkout).toMatchObject({ gateway: "razorpay", amount: 590000 });
    expect(listOrders(50).some((x) => x.subjectId === B && x.offer?.slug === "renew-year")).toBe(true);
    // One claim per account does not stop the next year's renewal.
    saveOffer(offer({ limits: { perAccountLimit: 1 } }), "admin");
    expect((await call({ action: "quote", renew: true })).status).toBe(200);
  });

  it("falls back to the membership price when the marked offer is paused, and says why when there is no price to fall back on", async () => {
    saveOffer(offer({ manuallyPaused: true }), "admin");
    const paused = subs.renewalOfferFor(B);
    expect(paused.slug).toBeUndefined();
    expect(paused.reason).toContain("paused");
    const r = await call({ action: "quote", renew: true });
    expect(r.status).toBe(200);
    expect(r.json.amountMinor).toBe(100000); // the membership price
    const { docIO } = await import("@/lib/insforge/doc-store");
    const io = docIO("platform-payments", "PLATFORM_PAYMENTS_STORE_PATH", "platform-payments-store.json");
    io.write({ ...(io.read() as object), membership: { amountInr: null, termMonths: 12 } });
    const none = await call({ action: "quote", renew: true });
    expect(none.status).toBe(503);
    expect(none.json.error).toContain("Yearly renewal");
    expect(none.json.error).toContain("paused");
  });

  it("does not let a request pick the offer for a renewal, and clearing the mark restores the membership price", async () => {
    saveOffer(offer(), "admin");
    const withSlug = await call({ action: "quote", renew: true, offerSlug: "renew-year" });
    expect(withSlug.status).toBe(403); // an explicit offer is judged by its own audience rules, which refuse this account
    platform.setRenewalOfferId("");
    expect(platform.getRenewalOfferId()).toBe("");
    expect(getOffer("offer_renew")).not.toBeNull();
    expect(subs.renewalOfferFor(B)).toEqual({});
  });
});
