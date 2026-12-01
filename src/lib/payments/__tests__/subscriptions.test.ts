// Reseller payments: a reseller's own gateway takes landing-page payments only; the membership and client-portal subscriptions are
// paid to the platform account, priced by the server, activated once and only on a verified payment. The gateway is a stub: no network.

import { createHmac } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "subs-"));
const f = (n: string) => path.join(dir, n);
for (const [env, file] of [
  ["AUTH_STORE_PATH", "auth"], ["RESELLING_STORE_PATH", "reselling"], ["ADMIN_ACCESS_PATH", "access"], ["ADMIN_AUDIT_PATH", "audit"], ["USAGE_STORE_PATH", "usage"],
  ["CREDITS_STORE_PATH", "credits"], ["PORTALS_STORE_PATH", "portals"], ["RESELLER_APPLICATIONS_PATH", "apps"], ["PAYMENTS_STORE_PATH", "payments"],
  ["PLATFORM_PAYMENTS_STORE_PATH", "platform"], ["SUBSCRIPTION_ORDERS_STORE_PATH", "orders"], ["RESELLER_OFFERS_STORE_PATH", "offers"],
] as const) process.env[env] = f(`${file}.json`);
process.env.PLATFORM_RAZORPAY_KEY_ID = "rzp_test_PlatformKey123";
process.env.PLATFORM_RAZORPAY_KEY_SECRET = "platform_secret_value";
process.env.PLATFORM_RAZORPAY_WEBHOOK_SECRET = "whsec_platform";
process.env.CREDIT_PRICE_INR = "10";

const shared = await import("../shared");
const store = await import("../store");
const platform = await import("../platform");
const subs = await import("../subscriptions");
const gateways = await import("../gateways");
const { createUser } = await import("@/lib/auth/service");
const { getAccount } = await import("@/lib/admin/workspaces");
const { writeReselling, readReselling } = await import("@/lib/reselling/store");
const { runInWorkspace } = await import("@/lib/workspace-context");
const { emptyPortalsDb, getPortalsDb, mutatePortalsDb, resetPortalsStore } = await import("@/lib/client-portals/store");
const { initBilling } = await import("@/lib/client-portals/billing");

const DAY = 86_400_000;
const NOW = Date.now();
const A = "rs-a", B = "rs-b";
const admin = { id: "u_admin", email: "admin@x.in" };

await createUser({ kind: "reseller", email: "a@x.in", name: "Asha", resellerId: A, passwordless: true, accountState: "trial", trialEndsAt: NOW - DAY });
await createUser({ kind: "reseller", email: "b@x.in", name: "Bala", resellerId: B, passwordless: true, accountState: "trial", trialEndsAt: NOW + 5 * DAY });
writeReselling(JSON.stringify({
  version: 1, clients: [], ledger: [],
  resellers: [{ id: "rs-root", name: "Main", status: "active" }, { id: A, name: "Asha", status: "trial_expired", trialEndsAt: NOW - DAY }, { id: B, name: "Bala", status: "trial", trialEndsAt: NOW + 5 * DAY }],
}), readReselling().rev);

// A stand-in for Razorpay: creates orders and reports what was paid on them.
const rzp = { orders: new Map<string, { amount: number; receipt: string; paid: number }>(), n: 0 };
globalThis.fetch = (async (url: string, init?: { method?: string; body?: string }) => {
  const u = String(url);
  if (u.endsWith("/orders") && init?.method === "POST") {
    const b = JSON.parse(init.body!);
    const id = `order_${++rzp.n}`;
    rzp.orders.set(id, { amount: b.amount, receipt: b.receipt, paid: 0 });
    return new Response(JSON.stringify({ id }), { status: 200 });
  }
  const m = /\/orders\/(order_\d+)$/.exec(u);
  if (m && rzp.orders.has(m[1])) { const o = rzp.orders.get(m[1])!; return new Response(JSON.stringify({ amount: o.amount, amount_paid: o.paid, receipt: o.receipt, currency: "INR" }), { status: 200 }); }
  return new Response("{}", { status: 404 });
}) as typeof fetch;
const sign = (orderId: string, paymentId: string) => createHmac("sha256", "platform_secret_value").update(`${orderId}|${paymentId}`).digest("hex");
const pay = (orderId: string, rupees: number) => { rzp.orders.get(orderId)!.paid = Math.round(rupees * 100); };

describe("a reseller's gateway collects landing-page payments only", () => {
  it("refuses any other kind in a reseller workspace, and defaults to landing", () => {
    expect(shared.sanitizeLinkPatch({ title: "Course", amount: 100, kind: "course" }, { landingOnly: true }).error).toMatch(/landing pages only/i);
    expect(shared.sanitizeLinkPatch({ title: "Service", amount: 100, kind: "service" }, { landingOnly: true }).error).toBeTruthy();
    expect(shared.sanitizeLinkPatch({ title: "Page", amount: 100, kind: "landing" }, { landingOnly: true }).patch.kind).toBe("landing");
    expect(shared.sanitizeLinkPatch({ title: "Page", amount: 100 }, { landingOnly: true }).patch.kind).toBe("landing");
    // The platform's own workspace is not restricted.
    expect(shared.sanitizeLinkPatch({ title: "Course", amount: 100, kind: "course" }).patch.kind).toBe("course");
  });

  it("the two scopes: landing is the reseller's, everything owed to the platform is the platform's", () => {
    expect(shared.scopeOf("landing")).toBe("reseller");
    for (const p of shared.PLATFORM_PURPOSES) expect(shared.scopeOf(p)).toBe("platform");
  });

  it("a non-landing link in a reseller workspace is unavailable and never reaches a gateway; the platform's own workspace is unrestricted", () => {
    const service = runInWorkspace(A, () => store.createLink({ ...shared.blankLink(), title: "Old service", amount: 500, kind: "service" }));
    const landing = runInWorkspace(A, () => store.createLink({ ...shared.blankLink(), title: "Landing offer", amount: 500, kind: "landing" }));
    expect(shared.payLinkUnavailable(service, A)).toBe(true);
    expect(shared.payLinkUnavailable(landing, A)).toBe(false);
    expect(shared.payLinkUnavailable({ ...landing, active: false }, A)).toBe(true);
    expect(shared.payLinkUnavailable(null, A)).toBe(true);
    expect(shared.payLinkUnavailable(service, null)).toBe(false);
  });
});

describe("platform gateways", () => {
  it("are read from the environment, and a reseller's own keys never appear in them", () => {
    runInWorkspace(A, () => store.saveGatewaySettings({ razorpay: { keyId: "rzp_live_ResellerKey999", keySecret: "reseller_secret", enabled: true } }));
    const g = platform.getPlatformGateways();
    expect(g.razorpay.keyId).toBe("rzp_test_PlatformKey123");
    expect(JSON.stringify(g)).not.toContain("ResellerKey999");
    expect(JSON.stringify(g)).not.toContain("reseller_secret");
    expect(JSON.stringify(platform.platformView())).not.toContain("platform_secret_value");
  });

  it("saved keys are encrypted at rest and masked in the view", async () => {
    platform.savePlatformGateways({ stripe: { secretKey: "sk_test_abcdefghij1234567", publishableKey: "pk_test_abcdefghij1234567" } });
    const raw = JSON.stringify(JSON.parse((await import("node:fs")).readFileSync(f("platform.json"), "utf8")));
    expect(raw).not.toContain("sk_test_abcdefghij1234567");
    const v = platform.platformView();
    expect(v.gateways.stripe.hasSecret).toBe(true);
    expect(v.gateways.stripe.secretHint).toBe("••••4567");
    expect(v.source.stripe).toBe("saved");
    expect(v.source.razorpay).toBe("env");
    expect(platform.getPlatformGateways().stripe.secretKey).toBe("sk_test_abcdefghij1234567");
  });

  it("the credits top-up uses the same platform account", async () => {
    const { platformRazorpay } = await import("@/lib/credits/topup");
    expect(platformRazorpay()?.keyId).toBe("rzp_test_PlatformKey123");
    expect(platformRazorpay()?.webhookSecret).toBe("whsec_platform");
  });
});

describe("the price comes from the server", () => {
  it("membership checkout stays closed until the admin sets a price", () => {
    const q = subs.quoteSubscription("reseller_subscription", A, A);
    expect(q.ok).toBe(false);
    expect(!q.ok && q.status).toBe(503);
  });

  it("quotes the saved price and only for the caller's own account", () => {
    expect(platform.saveMembershipPricing({ amountInr: 50000, termMonths: 12 }).ok).toBe(true);
    const q = subs.quoteSubscription("reseller_subscription", A, A);
    expect(q.ok && q.amountMinor).toBe(5_000_000);
    const other = subs.quoteSubscription("reseller_subscription", B, A); // asking to pay for someone else's membership
    expect(!other.ok && other.status).toBe(403);
    expect(platform.saveMembershipPricing({ amountInr: -5 }).ok).toBe(false);
    expect(platform.saveMembershipPricing({ termMonths: 0 }).ok).toBe(false);
  });

  it("a portal is quoted from its pricing, and another workspace's portal is not found", () => {
    resetPortalsStore();
    mutatePortalsDb((db) => {
      const base = emptyPortalsDb();
      db.pricing = base.pricing;
      db.portals.push({ id: "cp_1", agencyId: A, businessName: "Asha Cafe", status: "active", slug: "asha-cafe" } as never);
      initBilling(db, "cp_1", 50, NOW, false);
    });
    const q = subs.quoteSubscription("portal_subscription", "cp_1", A, NOW);
    expect(q.ok).toBe(true);
    const credits = getPortalsDb().pricing[0].credits;
    expect(q.ok && q.amountMinor).toBe(credits * 10 * 100); // credits x CREDIT_PRICE_INR rupees
    const other = subs.quoteSubscription("portal_subscription", "cp_1", B, NOW);
    expect(!other.ok && other.status).toBe(404);
  });
});

describe("membership: verified once, activated once", () => {
  it("an expired reseller can pay; a wrong signature, wrong workspace and wrong amount do nothing", async () => {
    expect(getAccount(A)!.trialEndsAt!).toBeLessThan(NOW); // the trial has ended: the account is expired
    const o = await subs.createSubscriptionOrder({ purpose: "reseller_subscription", subjectId: A, ws: A, origin: "http://localhost", returnPath: "/trial-ended", now: NOW });
    expect(o.ok).toBe(true);
    if (!o.ok || o.checkout.gateway !== "razorpay") throw new Error("expected a Razorpay order");
    const rid = o.checkout.orderId;
    expect(o.checkout.amount).toBe(5_000_000);
    expect(rzp.orders.get(rid)!.amount).toBe(5_000_000); // the gateway order carries the server's amount

    // Not paid yet at the gateway.
    const unpaid = await subs.verifyRazorpaySubscription(A, { orderId: rid, paymentId: "pay_1", signature: sign(rid, "pay_1") }, NOW);
    expect(unpaid.ok).toBe(false);
    // A forged signature.
    expect((await subs.verifyRazorpaySubscription(A, { orderId: rid, paymentId: "pay_1", signature: "00" }, NOW)).ok).toBe(false);
    // Another reseller cannot complete this order.
    const wrongWs = await subs.verifyRazorpaySubscription(B, { orderId: rid, paymentId: "pay_1", signature: sign(rid, "pay_1") }, NOW);
    expect(!wrongWs.ok && wrongWs.status).toBe(404);
    // Underpaid at the gateway.
    pay(rid, 100);
    expect((await subs.verifyRazorpaySubscription(A, { orderId: rid, paymentId: "pay_1", signature: sign(rid, "pay_1") }, NOW)).ok).toBe(false);
    expect(getAccount(A)!.accountState).toBe("expired"); // still not activated (its trial ended a day ago, so the account shows as blocked)

    // The real payment.
    pay(rid, 50000);
    const ok = await subs.verifyRazorpaySubscription(A, { orderId: rid, paymentId: "pay_1", signature: sign(rid, "pay_1") }, NOW);
    expect(ok.ok && ok.already).toBe(false);
    const acc = getAccount(A)!;
    expect(acc.accountState).toBe("paid");
    expect(acc.paidUntil).toBe(NOW + 365 * DAY);
    expect(subs.getOrder(o.order.id)!.appliedAt).toBeTruthy();
  });

  it("a repeated verify, and the webhook at the same time, do not extend the term twice", async () => {
    const before = getAccount(A)!.paidUntil;
    const order = subs.listOrders().find((x) => x.status === "paid" && x.subjectId === A)!;
    const again = await subs.verifyRazorpaySubscription(A, { orderId: order.providerOrderId, paymentId: "pay_1", signature: sign(order.providerOrderId, "pay_1") }, NOW + 1000);
    expect(again.ok && again.already).toBe(true);
    const hook = subs.completeFromRazorpayWebhook({ orderId: order.providerOrderId, paymentId: "pay_1", amountPaid: 5_000_000 }, NOW + 2000);
    expect("ok" in hook && hook.ok && hook.already).toBe(true);
    expect(getAccount(A)!.paidUntil).toBe(before);
  });

  it("a webhook with a smaller amount than the order is ignored", async () => {
    const o = await subs.createSubscriptionOrder({ purpose: "reseller_subscription", subjectId: B, ws: B, origin: "http://localhost", returnPath: "/reselling", now: NOW });
    if (!o.ok || o.checkout.gateway !== "razorpay") throw new Error("expected a Razorpay order");
    const r = subs.completeFromRazorpayWebhook({ orderId: o.checkout.orderId, paymentId: "pay_x", amountPaid: 100 }, NOW);
    expect("ignored" in r).toBe(true);
    expect(subs.getOrder(o.order.id)!.status).toBe("created");
    expect("ignored" in subs.completeFromRazorpayWebhook({ orderId: "order_unknown", paymentId: "p", amountPaid: 5_000_000 })).toBe(true);
  });

  it("renewing early extends from the current end, not from today", async () => {
    const endBefore = getAccount(A)!.paidUntil!;
    const o = await subs.createSubscriptionOrder({ purpose: "reseller_subscription", subjectId: A, ws: A, origin: "http://localhost", returnPath: "/reselling", now: NOW + 10 * DAY });
    if (!o.ok || o.checkout.gateway !== "razorpay") throw new Error("expected a Razorpay order");
    pay(o.checkout.orderId, 50000);
    const done = await subs.verifyRazorpaySubscription(A, { orderId: o.checkout.orderId, paymentId: "pay_2", signature: sign(o.checkout.orderId, "pay_2") }, NOW + 10 * DAY);
    expect(done.ok).toBe(true);
    expect(getAccount(A)!.paidUntil).toBe(NOW + 10 * DAY + Math.ceil((endBefore - (NOW + 10 * DAY)) / DAY) * DAY + 365 * DAY);
  });

  it("one payment id can pay only one order", async () => {
    const o = await subs.createSubscriptionOrder({ purpose: "reseller_subscription", subjectId: B, ws: B, origin: "http://localhost", returnPath: "/reselling", now: NOW });
    if (!o.ok) throw new Error("expected an order");
    const r = subs.completeSubscriptionOrder(o.order.id, { gateway: "razorpay", paymentId: "pay_1" }, NOW);
    expect(!r.ok && r.status).toBe(409);
  });

  it("a suspended account's payment is kept and flagged for an admin to apply, not lost", async () => {
    const o = await subs.createSubscriptionOrder({ purpose: "reseller_subscription", subjectId: B, ws: B, origin: "http://localhost", returnPath: "/reselling", now: NOW });
    if (!o.ok) throw new Error("expected an order");
    const { mutateAuthDb } = await import("@/lib/auth/store");
    mutateAuthDb((db) => { db.users.find((u) => u.resellerId === B)!.accountState = "suspended"; });
    const r = subs.completeSubscriptionOrder(o.order.id, { gateway: "razorpay", paymentId: "pay_susp" }, NOW);
    expect(r.ok && r.order.status).toBe("paid");
    expect(r.ok && r.order.appliedAt).toBeUndefined();
    expect(r.ok && r.order.applyError).toMatch(/suspended/i);
    mutateAuthDb((db) => { db.users.find((u) => u.resellerId === B)!.accountState = "trial"; });
    const again = subs.reapplyOrder(o.order.id, admin, NOW);
    expect(again.ok && again.order.appliedAt).toBeTruthy();
    expect(getAccount(B)!.accountState).toBe("paid");
  });
});

describe("manual (UPI / bank) payments", () => {
  it("need payee details, a reference, and an admin to mark them paid", async () => {
    const { getPayee } = await import("@/lib/credits/store");
    expect(getPayee().upiId).toBe("");
    const none = subs.requestManualSubscription({ purpose: "reseller_subscription", subjectId: A, ws: A, reference: "UTR1234567" });
    expect(!none.ok && none.status).toBe(503);
  });
});

describe("a UPI payment for an offer, with a screenshot", () => {
  it("keeps the proof on the order for the admin, only if it is an https address or one of our own upload paths", async () => {
    const C = "rs-c"; // an account whose trial has ended (the others in this file were activated by earlier tests)
    await createUser({ kind: "reseller", email: "c@x.in", name: "Chitra", resellerId: C, passwordless: true, accountState: "trial", trialEndsAt: NOW - DAY });
    const { setPayee } = await import("@/lib/credits/store");
    setPayee({ upiId: "shop@upi", name: "Cluvex", bank: "" });
    const O = await import("@/lib/offers/store");
    const { defaultDesign } = await import("@/lib/offers/design");
    O.saveOffer({ id: "offer_x", slug: "proof-offer", name: "Proof", version: 1, enabled: true, manuallyPaused: false, startsAt: NOW - DAY, endsAt: NOW + DAY, pricing: { basePriceInr: 1000, gstPercent: 18, creditsGrant: 500, accessDays: 30 }, audience: { type: "all-expired", tags: [], accountIds: [] }, limits: { perAccountLimit: 3 }, content: O.defaultContent(), design: defaultDesign(), createdAt: NOW, updatedAt: NOW }, "t");
    const ok = subs.requestManualSubscription({ purpose: "reseller_subscription", subjectId: C, ws: C, reference: "UTRPROOF01", proofUrl: "https://cdn.example.com/p.png", offerSlug: "proof-offer", now: NOW });
    if (!ok.ok) throw new Error(ok.error);
    expect(ok).toMatchObject({ ok: true, order: { proofUrl: "https://cdn.example.com/p.png", status: "pending_review", offer: { slug: "proof-offer" }, amountMinor: 118000 } });
    const own = subs.requestManualSubscription({ purpose: "reseller_subscription", subjectId: C, ws: C, reference: "UTRPROOF02", proofUrl: "/api/uploads/abc/p.png", offerSlug: "proof-offer", now: NOW });
    expect(own.ok && own.order.proofUrl).toBe("/api/uploads/abc/p.png");
    const bad = subs.requestManualSubscription({ purpose: "reseller_subscription", subjectId: C, ws: C, reference: "UTRPROOF03", proofUrl: "javascript:alert(1)", offerSlug: "proof-offer", now: NOW });
    expect(bad.ok && bad.order.proofUrl).toBeUndefined();
    expect(subs.cleanProofUrl("http://insecure.example.com/x.png")).toBe("");
    expect(subs.cleanProofUrl("//evil.example.com/x.png")).toBe("");
    expect(subs.cleanProofUrl("https://a.example.com/x y.png")).toBe("");
    expect(subs.cleanProofUrl(5)).toBe("");
    expect(subs.cleanProofUrl("")).toBe("");
  });

  it("lets the buyer add a screenshot to their own paid order afterwards, and finds their orders for the offer; nobody else's", async () => {
    const C = "rs-c";
    const mine = subs.ownOfferOrders(C, "proof-offer");
    expect(mine.length).toBeGreaterThan(0);
    expect(subs.ownOfferOrders(A, "proof-offer")).toEqual([]); // another workspace sees none of them
    const id = mine[0].id;
    const r = subs.attachProof(C, id, "https://cdn.example.com/after.png");
    expect(r.ok && r.order.proofUrl).toBe("https://cdn.example.com/after.png");
    expect(subs.attachProof(A, id, "https://cdn.example.com/x.png")).toMatchObject({ ok: false, status: 404 }); // not theirs
    expect(subs.attachProof(C, "sub_nope", "https://cdn.example.com/x.png")).toMatchObject({ ok: false, status: 404 });
    expect(subs.attachProof(C, id, "javascript:alert(1)")).toMatchObject({ ok: false, status: 400 });
    expect(subs.getOrder(id)?.proofUrl).toBe("https://cdn.example.com/after.png"); // the bad one did not replace it
  });
});

describe("the platform falls back to the Company's own Razorpay", () => {
  const none = {} as NodeJS.ProcessEnv; // no PLATFORM_* keys in the environment

  it("takes the Razorpay connected in the Company's own Settings when Control > Payments and the environment have none, and says so", async () => {
    const { runInWorkspace } = await import("@/lib/workspace-context");
    expect(platform.getPlatformGateways(none).razorpay.enabled).toBe(false);
    expect(platform.companyFallbacks(none)).toEqual([]);
    runInWorkspace(null, () => store.saveGatewaySettings({ razorpay: { keyId: "rzp_test_CompanyKey1", keySecret: "company_secret_value", enabled: true } }));
    const g = platform.getPlatformGateways(none);
    expect(g.razorpay).toMatchObject({ keyId: "rzp_test_CompanyKey1", keySecret: "company_secret_value", enabled: true });
    expect(platform.companyFallbacks(none)).toEqual(["razorpay"]);
    expect(platform.platformView(none).source.razorpay).toBe("company");
  });

  it("never reads a reseller's gateway: only the Company's", async () => {
    const { runInWorkspace } = await import("@/lib/workspace-context");
    process.env.PAYMENTS_STORE_PATH_RS_1 = f("payments-rs1.json"); // a reseller workspace has its own file
    runInWorkspace("rs_1", () => store.saveGatewaySettings({ stripe: { publishableKey: "pk_test_ResellerB", secretKey: "sk_test_resellerb_secret", enabled: true } }));
    expect(platform.companyFallbacks(none)).not.toContain("stripe"); // the reseller's Stripe is not picked up
    expect(platform.platformView(none).source.stripe).not.toBe("company");
  });

  it("the platform's own keys win when there are some (environment first)", () => {
    const own = { PLATFORM_RAZORPAY_KEY_ID: "rzp_test_PlatformOwn", PLATFORM_RAZORPAY_KEY_SECRET: "platform_own_secret" } as unknown as NodeJS.ProcessEnv;
    expect(platform.getPlatformGateways(own).razorpay).toMatchObject({ keyId: "rzp_test_PlatformOwn", keySecret: "platform_own_secret" });
    expect(platform.companyFallbacks(own)).not.toContain("razorpay");
    expect(platform.platformView(own).source.razorpay).toBe("env");
  });

  it("a gateway the Company has switched off, or left without a secret, is not used", async () => {
    const { runInWorkspace } = await import("@/lib/workspace-context");
    runInWorkspace(null, () => store.saveGatewaySettings({ razorpay: { enabled: false } }));
    expect(platform.getPlatformGateways(none).razorpay.enabled).toBe(false);
    runInWorkspace(null, () => store.saveGatewaySettings({ razorpay: { enabled: true } })); // restore for the tests after this one
  });
});

describe("portal subscription", () => {
  it("Due becomes paid with a single ledger entry, however many times it is confirmed", async () => {
    resetPortalsStore();
    mutatePortalsDb((db) => {
      db.portals.push({ id: "cp_9", agencyId: A, businessName: "Asha Cafe", status: "active", slug: "asha-cafe" } as never);
      initBilling(db, "cp_9", 50, NOW, false);
    });
    const o = await subs.createSubscriptionOrder({ purpose: "portal_subscription", subjectId: "cp_9", ws: A, origin: "http://localhost", returnPath: "/client-portals", now: NOW });
    if (!o.ok || o.checkout.gateway !== "razorpay") throw new Error("expected a Razorpay order");
    pay(o.checkout.orderId, o.checkout.amount / 100);
    const first = await subs.verifyRazorpaySubscription(A, { orderId: o.checkout.orderId, paymentId: "pay_p1", signature: sign(o.checkout.orderId, "pay_p1") }, NOW);
    expect(first.ok && first.order.appliedAt).toBeTruthy();
    const db = getPortalsDb();
    const billing = db.billing.find((b) => b.portalId === "cp_9")!;
    expect(billing.state).toBe("paid");
    expect(billing.graceEndsAt).toBeNull();
    const termEnd = billing.termEnd;
    await subs.verifyRazorpaySubscription(A, { orderId: o.checkout.orderId, paymentId: "pay_p1", signature: sign(o.checkout.orderId, "pay_p1") }, NOW + 5000);
    subs.completeFromRazorpayWebhook({ orderId: o.checkout.orderId, paymentId: "pay_p1", amountPaid: o.checkout.amount }, NOW + 6000);
    const after = getPortalsDb();
    expect(after.billing.find((b) => b.portalId === "cp_9")!.termEnd).toBe(termEnd);
    expect(after.creditLedger.filter((e) => e.idempotencyKey === `sub:${o.order.id}`)).toHaveLength(1);
    expect(after.creditBalance).toBe(db.creditBalance); // no credits were touched
  });

  it("another workspace cannot pay for it", async () => {
    const o = await subs.createSubscriptionOrder({ purpose: "portal_subscription", subjectId: "cp_9", ws: B, origin: "http://localhost", returnPath: "/client-portals", now: NOW });
    expect(!o.ok && o.status).toBe(404);
  });
});

describe("webhook signatures", () => {
  it("a Stripe signature must match and be recent", () => {
    const raw = JSON.stringify({ type: "checkout.session.completed" });
    const t = Math.floor(NOW / 1000);
    const v1 = createHmac("sha256", "whsec_x").update(`${t}.${raw}`).digest("hex");
    expect(gateways.verifyStripeWebhook(raw, `t=${t},v1=${v1}`, "whsec_x", NOW)).toBe(true);
    expect(gateways.verifyStripeWebhook(raw + " ", `t=${t},v1=${v1}`, "whsec_x", NOW)).toBe(false);
    expect(gateways.verifyStripeWebhook(raw, `t=${t},v1=${v1}`, "other", NOW)).toBe(false);
    expect(gateways.verifyStripeWebhook(raw, `t=${t},v1=${v1}`, "whsec_x", NOW + 3_600_000)).toBe(false);
    expect(gateways.verifyStripeWebhook(raw, "", "whsec_x", NOW)).toBe(false);
  });
});
