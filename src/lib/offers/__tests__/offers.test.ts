// Reseller offers: creating and listing, the status from the dates and seats, seats and claims counted from the orders, who may claim, and an
// offer saved by the earlier draft of the feature. No network.
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "offers-"));
const f = (n: string) => path.join(dir, n);
process.env.RESELLER_OFFERS_STORE_PATH = f("offers.json");
process.env.SUBSCRIPTION_ORDERS_STORE_PATH = f("orders.json");
process.env.AUTH_STORE_PATH = f("auth.json");
process.env.ADMIN_ACCESS_PATH = f("access.json");
process.env.CREDITS_STORE_PATH = f("credits.json");
process.env.ADMIN_AUDIT_PATH = f("audit.json");

const NOW = Date.UTC(2026, 10, 20, 12, 0);
const H = 3_600_000;
const O = await import("../store");
const S = await import("../status");
const E = await import("../eligibility");
const { defaultDesign } = await import("../design");
const { mutateAuthDb: mutateAuth } = await import("@/lib/auth/store");

const offer = (over: Record<string, unknown> = {}) => ({
  id: "offer_1", slug: "16-oct-batch", name: "16 Oct batch", version: 1, enabled: true, manuallyPaused: false, startsAt: NOW - H, endsAt: NOW + 48 * H,
  pricing: { basePriceInr: 75000, gstPercent: 18, creditsGrant: 75000, accessDays: 365 }, audience: { type: "ids", tags: [], accountIds: ["rs_a"] },
  limits: { totalSeats: 2, perAccountLimit: 1 }, content: O.defaultContent(), design: defaultDesign(), createdAt: NOW, updatedAt: NOW, ...over,
}) as import("../types").ResellerOffer;

const order = (id: string, status: string, ws: string, createdAt = NOW - H) => ({ id, status, workspace: ws, subjectId: ws, createdAt, offer: { offerId: "offer_1", slug: "16-oct-batch", version: 1, baseMinor: 1, gstMinor: 0, credits: 1, accessDays: 1 } });
const putOrders = (list: ReturnType<typeof order>[]) => writeFileSync(f("orders.json"), JSON.stringify({ version: 1, orders: Object.fromEntries(list.map((o) => [o.id, o])) }));

describe("creating offers", () => {
  it("saves an offer, finds it by id and by slug (any case), lists the newest first, bumps the version on an edit, and deletes", () => {
    const a = O.saveOffer(offer(), { id: "admin1" });
    expect(a).toMatchObject({ id: "offer_1", version: 1, updatedBy: "admin1" });
    O.saveOffer(offer({ id: "offer_2", slug: "second", name: "Second", createdAt: NOW + 1 }), "x");
    expect(O.listOffers().map((o) => o.id)).toEqual(["offer_2", "offer_1"]);
    expect(O.getOfferBySlug(" 16-OCT-Batch ")?.id).toBe("offer_1");
    expect(O.saveOffer(offer({ name: "Renamed" }), "admin1")).toMatchObject({ version: 2, name: "Renamed", createdAt: NOW });
    expect(O.getOffer("offer_1")?.name).toBe("Renamed");
    expect(O.deleteOffer("offer_2")).toBe(true);
    expect(O.deleteOffer("offer_2")).toBe(false);
    expect(O.listOffers()).toHaveLength(1);
  });

  it("reads an offer saved by the earlier draft (price / grant) in the shape used now, and drops the sample it created by itself", () => {
    writeFileSync(f("offers.json"), JSON.stringify({ version: 1, offers: {
      off_seed_16oct: { id: "off_seed_16oct", slug: "16-oct-batch", price: { baseInr: 1 } },
      off_old: { id: "off_old", slug: "old", name: "Old", price: { baseInr: 5000, gstPercent: 18 }, grant: { credits: 5000, accessDays: 90 }, audience: { mode: "ids", resellerIds: ["rs_z"] }, limits: { perReseller: 2, totalSeats: 10 }, startsAt: NOW, endsAt: NOW + H, createdAt: 5, updatedAt: 6 },
      junk: { nothing: true },
    } }));
    expect(O.listOffers().map((o) => o.id)).toEqual(["off_old"]);
    expect(O.getOffer("off_old")).toMatchObject({ pricing: { basePriceInr: 5000, creditsGrant: 5000, accessDays: 90 }, audience: { type: "ids", accountIds: ["rs_z"] }, limits: { totalSeats: 10, perAccountLimit: 2 } });
  });
});

describe("the status", () => {
  it("is paused, scheduled, live or ended from the switch, the pause, the dates and the seats", () => {
    expect(S.computeOfferStatus(offer(), NOW, 0)).toBe("live");
    expect(S.computeOfferStatus(offer({ enabled: false }), NOW, 0)).toBe("paused");
    expect(S.computeOfferStatus(offer({ manuallyPaused: true }), NOW, 0)).toBe("paused");
    expect(S.computeOfferStatus(offer({ startsAt: NOW + H }), NOW, 0)).toBe("scheduled");
    expect(S.computeOfferStatus(offer({ endsAt: NOW }), NOW, 0)).toBe("ended");
    expect(S.computeOfferStatus(offer(), NOW, 2)).toBe("ended"); // both seats taken
    expect(S.computeOfferStatus(offer({ limits: { perAccountLimit: 1 } }), NOW, 999)).toBe("live"); // no seat limit
  });
});

describe("seats and claims", () => {
  it("count paid orders and recent unpaid ones, not old unpaid or cancelled ones, and claims are paid only", () => {
    putOrders([order("o1", "paid", "rs_a"), order("o2", "created", "rs_b", NOW - 10 * 60_000), order("o3", "created", "rs_c", NOW - 3 * H), order("o4", "cancelled", "rs_d")]);
    expect(E.countSeatsTaken("offer_1", NOW)).toBe(2);
    expect(E.countSeatsTaken("other", NOW)).toBe(0);
    expect(E.countResellerClaims("offer_1")).toBe(1);
    expect(E.countResellerClaims("offer_1", "rs_a")).toBe(1);
    expect(E.countResellerClaims("offer_1", "rs_b")).toBe(0);
  });
});

describe("who may claim", () => {
  it("says why not: paused, not started, ended, seats gone, already claimed, not in the audience", () => {
    putOrders([]);
    expect(E.checkOfferEligibility(offer({ manuallyPaused: true }), "rs_a", NOW)).toMatchObject({ eligible: false, reason: expect.stringMatching(/paused/) });
    expect(E.checkOfferEligibility(offer({ startsAt: NOW + H }), "rs_a", NOW)).toMatchObject({ eligible: false, reason: expect.stringMatching(/not started/) });
    expect(E.checkOfferEligibility(offer({ endsAt: NOW - 1 }), "rs_a", NOW)).toMatchObject({ eligible: false, reason: expect.stringMatching(/ended/) });
    expect(E.checkOfferEligibility(offer(), "rs_zzz", NOW)).toMatchObject({ eligible: false, reason: expect.stringMatching(/not available/) });
    expect(E.checkOfferEligibility(offer(), "rs_a", NOW)).toEqual({ eligible: true });
    putOrders([order("o1", "paid", "rs_a")]);
    expect(E.checkOfferEligibility(offer({ limits: { totalSeats: 5, perAccountLimit: 1 } }), "rs_a", NOW)).toMatchObject({ eligible: false, reason: expect.stringMatching(/already claimed/) });
    putOrders([order("o1", "paid", "rs_x"), order("o2", "paid", "rs_y")]);
    expect(E.checkOfferEligibility(offer(), "rs_a", NOW)).toMatchObject({ eligible: false, reason: expect.stringMatching(/seats/) });
  });
  it("an offer for all resellers can be taken by any reseller account (active ones too), and by nobody who is not one", () => {
    putOrders([]);
    const all = offer({ audience: { type: "all", tags: [], accountIds: [] } });
    expect(E.checkOfferEligibility(all, "rs_nobody", NOW)).toMatchObject({ eligible: false, reason: expect.stringMatching(/reseller accounts/) });
    // an active (paid) reseller: refused by an all-expired offer, allowed by an offer for all resellers
    mutateAuth((db) => { db.users.push({ id: "u_act", kind: "reseller", email: "act@x.in", name: "Act", resellerId: "rs_active", accountState: "paid", paidUntil: NOW + 30 * 86_400_000, status: "active" } as never); });
    expect(E.checkOfferEligibility(offer({ audience: { type: "all-expired", tags: [], accountIds: [] } }), "rs_active", NOW)).toMatchObject({ eligible: false, reason: expect.stringMatching(/access has ended/) });
    expect(E.checkOfferEligibility(all, "rs_active", NOW)).toEqual({ eligible: true });
  });
  it("an all-expired offer is not for an account that is not a reseller account", () => {
    putOrders([]);
    expect(E.checkOfferEligibility(offer({ audience: { type: "all-expired", tags: [], accountIds: [] } }), "rs_nobody", NOW)).toMatchObject({ eligible: false });
  });
});

describe("draft and publish", () => {
  const edited = (headline: string) => { const c = O.defaultContent(); c.hero.headline = [headline, c.hero.headline[1]]; return c; };

  it("keeps edits as a draft without changing what is live, then Update live copies them over, raises the version and clears the draft", () => {
    O.saveOffer(offer({ id: "offer_d", slug: "draft-offer", name: "Draft offer" }), "admin1");
    const live = O.getOffer("offer_d")!;
    const withDraft = O.saveDraft("offer_d", { content: edited("DRAFT LINE"), design: { ...defaultDesign(), accentColor: "#FF0000" } }, NOW);
    expect(withDraft?.draft?.content.hero.headline[0]).toBe("DRAFT LINE");
    const after = O.getOffer("offer_d")!;
    expect(after.content.hero.headline[0]).toBe(live.content.hero.headline[0]); // live unchanged
    expect(after.design.accentColor).toBe(live.design.accentColor);
    expect(after.version).toBe(live.version); // a draft does not raise the version
    const out = O.publishDraft("offer_d", { id: "admin2" }, NOW + 1)!;
    expect(out.before.content.hero.headline[0]).not.toBe("DRAFT LINE");
    expect(out.after).toMatchObject({ version: live.version + 1, updatedBy: "admin2", draft: undefined });
    expect(O.getOffer("offer_d")?.content.hero.headline[0]).toBe("DRAFT LINE");
    expect(O.getOffer("offer_d")?.design.accentColor).toBe("#FF0000");
    expect(O.publishDraft("offer_d")).toBeNull(); // nothing left to publish
    expect(O.saveDraft("nope", { content: {}, design: {} })).toBeNull();
  });

  it("cleans a draft like any saved copy, and discarding goes back to what is live", () => {
    O.saveDraft("offer_d", { content: { hero: { headline: ["X".repeat(90), "ok"] } }, design: { accentColor: "not a colour", templateKey: "gone" } });
    const d = O.getOffer("offer_d")!.draft!;
    expect(d.content.hero.headline[0]).toHaveLength(40);
    expect(d.design.accentColor).toBe(defaultDesign().accentColor);
    expect(d.design.templateKey).toBe(defaultDesign().templateKey);
    expect(O.discardDraft("offer_d")?.draft).toBeUndefined();
    expect(O.getOffer("offer_d")?.draft).toBeUndefined();
  });

  it("a draft never reaches the public page's data: the public API serves the published copy with the placeholders filled", async () => {
    O.saveOffer(offer({ id: "offer_p", slug: "public-offer", name: "Public" }), "a");
    O.saveDraft("offer_p", { content: edited("SECRET DRAFT"), design: defaultDesign() });
    const { publicOfferPayload } = await import("../public");
    const body = { ok: true, offer: publicOfferPayload(O.getOfferBySlug("public-offer")!, { now: NOW, buyerName: "Asha" }) };
    expect(body.ok).toBe(true);
    const text = JSON.stringify(body);
    expect(text).not.toContain("SECRET DRAFT");
    expect(text).not.toContain('"draft"');
    expect(body.offer.content.hero.headline[0]).toBe("PAY ₹75,000.");
    expect(body.offer.design.templateKey).toBe("offer-midnight");
    expect(text).not.toMatch(/\{(price|total|days|dateRange|endsShort|credits)\}/);
  });
});
