import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "signups-test-"));
process.env.RESELLER_APPLICATIONS_PATH = path.join(dir, "apps.json");
process.env.RESELLING_STORE_PATH = path.join(dir, "reselling.json");
process.env.AUTH_STORE_PATH = path.join(dir, "auth.json");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const store = await import("../store");
const { findInviter } = await import("../inviter");
const { offerEndsAt, offerClosed } = await import("../offer");
const { PROGRAM, stackTotal } = await import("../program");

const good = { ref: "Rahul-S", commit: true, budget: true, name: "Asha Kumar", phone: "98765 43210", phone2: "+91-9876543210", email: "Asha@Example.com", whatsappConsent: true, consentText: "I confirm" };
const ctx = { ip: "1.2.3.4" };

beforeEach(() => writeFileSync(process.env.RESELLER_APPLICATIONS_PATH!, JSON.stringify({ version: 1, applications: [] })));

describe("phone numbers", () => {
  it("normalises Indian mobile formats", () => {
    for (const raw of ["9876543210", "98765 43210", "+91 98765-43210", "09876543210", "919876543210", "(98765) 43210"]) expect(store.normalizePhone(raw), raw).toBe("+919876543210");
  });
  it("rejects anything that is not a mobile number", () => {
    for (const bad of ["", "12345", "5876543210", "98765432", "98765432101", "abcdefghij", "+1 415 555 2671"]) expect(store.normalizePhone(bad), bad).toBeNull();
  });
});

describe("submitting an application", () => {
  it("stores a clean record and keeps no raw address", () => {
    expect(store.submitApplication(good, ctx, 1000)).toEqual({ ok: true, duplicate: false });
    const [a] = store.listApplications();
    expect(a).toMatchObject({ name: "Asha Kumar", phone: "+919876543210", email: "asha@example.com", refCode: "rahul-s", status: "new", resellerId: null, createdAt: 1000 });
    expect(a.consent).toMatchObject({ at: 1000, text: "I confirm" });
    expect(JSON.stringify(a)).not.toContain("1.2.3.4");
  });

  it("decides eligibility on the server, whatever the browser says", () => {
    expect(store.submitApplication({ ...good, commit: false }, ctx)).toMatchObject({ ok: false, code: "not_qualified" });
    expect(store.submitApplication({ ...good, budget: undefined }, ctx)).toMatchObject({ ok: false, code: "not_qualified" });
    expect(store.submitApplication({ ...good, commit: "yes" }, ctx)).toMatchObject({ ok: false, code: "not_qualified" });
    expect(store.listApplications()).toHaveLength(0);
  });

  it("validates every field", () => {
    expect(store.submitApplication({ ...good, name: " " }, ctx)).toMatchObject({ ok: false, code: "invalid" });
    expect(store.submitApplication({ ...good, name: "12345" }, ctx)).toMatchObject({ ok: false, code: "invalid" });
    expect(store.submitApplication({ ...good, phone: "12345" }, ctx)).toMatchObject({ ok: false, code: "invalid" });
    expect(store.submitApplication({ ...good, phone2: "9876543211" }, ctx)).toMatchObject({ ok: false, error: expect.stringContaining("match") });
    expect(store.submitApplication({ ...good, email: "not-an-email" }, ctx)).toMatchObject({ ok: false, code: "invalid" });
    expect(store.submitApplication({ ...good, whatsappConsent: false }, ctx)).toMatchObject({ ok: false, code: "invalid" });
    expect(store.submitApplication(null, ctx)).toMatchObject({ ok: false });
    expect(store.listApplications()).toHaveLength(0);
  });

  it("clamps long inputs", () => {
    store.submitApplication({ ...good, name: "A".repeat(500), consentText: "x".repeat(5000), ref: "r".repeat(500) }, ctx);
    const [a] = store.listApplications();
    expect(a.name.length).toBe(100);
    expect(a.consent.text.length).toBe(400);
    expect(a.refCode.length).toBe(60);
  });

  it("acknowledges a repeat within 30 days without a second record, then accepts it after", () => {
    const day = 86_400_000;
    store.submitApplication(good, ctx, 1000);
    expect(store.submitApplication({ ...good, name: "Someone Else", email: "other@example.com" }, ctx, 1000 + day)).toEqual({ ok: true, duplicate: true }); // same phone
    expect(store.submitApplication({ ...good, phone: "9123456789", phone2: "9123456789" }, ctx, 1000 + day)).toEqual({ ok: true, duplicate: true }); // same email
    expect(store.listApplications()).toHaveLength(1);
    expect(store.submitApplication(good, ctx, 1000 + 31 * day)).toEqual({ ok: true, duplicate: false });
    expect(store.listApplications()).toHaveLength(2);
  });
});

describe("admin handling", () => {
  it("updates status, links the reseller created, and deletes", () => {
    store.submitApplication(good, ctx);
    const [a] = store.listApplications();
    expect(store.setApplicationStatus(a.id, "contacted")?.status).toBe("contacted");
    expect(store.setApplicationStatus(a.id, "approved", "rs-9")).toMatchObject({ status: "approved", resellerId: "rs-9" });
    expect(store.listApplications("approved")).toHaveLength(1);
    expect(store.listApplications("new")).toHaveLength(0);
    expect(store.setApplicationStatus("nope", "approved")).toBeNull();
    expect(store.deleteApplication(a.id)).toBe(true);
    expect(store.deleteApplication(a.id)).toBe(false);
  });
});

describe("who invited", () => {
  const NOW = 1_800_000_000_000;
  const write = (resellers: object[]) => writeFileSync(process.env.RESELLING_STORE_PATH!, JSON.stringify({ version: 1, clients: [], ledger: [], resellers }));

  it("returns the full name of a reseller who can currently recruit", () => {
    write([
      { id: "rs-1", name: "Rahul Sharma", code: "rahul-s", status: "active", trialEndsAt: null, expiresAt: null },
      { id: "rs-2", name: "Trial Tina", code: "tina", status: "trial", trialEndsAt: NOW + 1000, expiresAt: null },
    ]);
    expect(findInviter("rahul-s", NOW)).toEqual({ id: "rs-1", name: "Rahul Sharma" });
    expect(findInviter("RAHUL-S", NOW)).toEqual({ id: "rs-1", name: "Rahul Sharma" });
    expect(findInviter("tina", NOW)).toEqual({ id: "rs-2", name: "Trial Tina" });
  });

  it("returns nothing for unknown, empty, suspended or lapsed resellers", () => {
    write([
      { id: "a", name: "Sus Pended", code: "sus", status: "suspended" },
      { id: "c", name: "Old Trial", code: "old", status: "trial", trialEndsAt: NOW - 1 },
      { id: "d", name: "Gone Active", code: "gone", status: "active", expiresAt: NOW - 1 },
    ]);
    for (const code of ["sus", "old", "gone", "nobody", "", "x".repeat(200)]) expect(findInviter(code, NOW), code).toBeNull();
  });
});

describe("pending resellers", () => {
  it("show their name on their own link while waiting for approval", () => {
    writeFileSync(process.env.RESELLING_STORE_PATH!, JSON.stringify({ version: 1, clients: [], ledger: [], resellers: [{ id: "p", name: "Tanu Mondal", code: "tanu", status: "pending" }] }));
    expect(findInviter("tanu")).toEqual({ id: "p", name: "Tanu Mondal" });
  });
});

describe("account holder's name", () => {
  it("is shown instead of the reseller record's name when someone signs in to that reseller", () => {
    writeFileSync(process.env.RESELLING_STORE_PATH!, JSON.stringify({ version: 1, clients: [], ledger: [], resellers: [{ id: "rs-root", name: "Tanmoy Mondal", code: "xx62ky2o", status: "active" }] }));
    writeFileSync(process.env.AUTH_STORE_PATH!, JSON.stringify({ version: 1, users: [{ id: "u1", kind: "reseller", name: "Tanu Mondal", resellerId: "rs-root", status: "active" }], sessions: [], resets: [], emailCodes: [] }));
    expect(findInviter("xx62ky2o")).toEqual({ id: "rs-root", name: "Tanu Mondal" });
    writeFileSync(process.env.AUTH_STORE_PATH!, JSON.stringify({ version: 1, users: [], sessions: [], resets: [], emailCodes: [] }));
    expect(findInviter("xx62ky2o")).toEqual({ id: "rs-root", name: "Tanmoy Mondal" });
  });
});

describe("program content", () => {
  it("matches the approved design: three stats, five stack items, three journey days, two testimonials", () => {
    expect(PROGRAM.stats.map((x) => x.value)).toEqual(["500+", "15 Days", "₹19K"]);
    expect(PROGRAM.stack).toHaveLength(5);
    expect(PROGRAM.journey.map((j) => j.day)).toEqual(["Day 1", "Day 6", "Day 11"]);
    expect(PROGRAM.testimonials).toHaveLength(2);
  });
  it("has two eligibility questions and a value stack that adds up", () => {
    expect(PROGRAM.questions.map((q) => q.key)).toEqual(["commit", "budget"]);
    expect(stackTotal()).toBe(19000);
  });

});

describe("the placeholder top-level account", () => {
  it("is not shown as a person who invited you", () => {
    writeFileSync(process.env.RESELLING_STORE_PATH!, JSON.stringify({ version: 1, clients: [], ledger: [], resellers: [{ id: "rs-root", name: "Main reseller", code: "4tj286c1", status: "active" }] }));
    expect(findInviter("4tj286c1")).toBeNull();
    writeFileSync(process.env.RESELLING_STORE_PATH!, JSON.stringify({ version: 1, clients: [], ledger: [], resellers: [{ id: "rs-root", name: "Tanmoy Mondal", code: "4tj286c1", status: "active" }] }));
    expect(findInviter("4tj286c1")).toEqual({ id: "rs-root", name: "Tanmoy Mondal" });
  });
});

describe("host reseller name on the signup page", () => {
  const write = (resellers: object[]) => writeFileSync(process.env.RESELLING_STORE_PATH!, JSON.stringify({ version: 1, clients: [], ledger: [], resellers }));

  it("is always the reseller's own full name; a stored invite name is ignored", () => {
    write([
      { id: "a", name: "Rahul Sharma", inviteName: "Coach Rahul", code: "rahul", status: "active" },
      { id: "b", name: "  Meera   Rao ", code: "meera", status: "active" },
      { id: "c", name: "L".repeat(200), code: "long", status: "active" },
    ]);
    expect(findInviter("rahul")?.name).toBe("Rahul Sharma");
    expect(findInviter("meera")?.name).toBe("Meera Rao");
    expect(findInviter("long")?.name.length).toBe(40);
  });

  it("still returns nothing for a reseller who cannot currently recruit", () => {
    write([{ id: "a", name: "Sus Pended", code: "sus", status: "suspended" }]);
    expect(findInviter("sus")).toBeNull();
  });
});

describe("offer deadline", () => {
  const write = (extra: object) => writeFileSync(process.env.RESELLING_STORE_PATH!, JSON.stringify({ version: 1, clients: [], ledger: [], resellers: [], ...extra }));
  const NOW = 1_800_000_000_000;

  it("has no deadline by default, so no countdown and no closing", () => {
    write({});
    expect(offerEndsAt()).toBeNull();
    expect(offerClosed(NOW)).toBe(false);
  });

  it("reads the admin's deadline and closes exactly when it passes", () => {
    write({ signupOfferEndsAt: NOW + 60_000 });
    expect(offerEndsAt()).toBe(NOW + 60_000);
    expect(offerClosed(NOW)).toBe(false);
    expect(offerClosed(NOW + 59_999)).toBe(false);
    expect(offerClosed(NOW + 60_000)).toBe(true);
    expect(offerClosed(NOW + 9e9)).toBe(true);
  });

  it("ignores junk values", () => {
    for (const bad of ["soon", -5, 0, null, NaN, {}, []]) {
      write({ signupOfferEndsAt: bad });
      expect(offerEndsAt(), String(bad)).toBeNull();
    }
  });
});
