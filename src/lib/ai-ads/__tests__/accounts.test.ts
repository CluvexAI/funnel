import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

async function fresh() {
  vi.resetModules();
  process.env.AI_ADS_ACCOUNTS_STORE_PATH = join(mkdtempSync(join(tmpdir(), "adsacc-")), "accounts.json");
  return import("../accounts");
}

const body = (over: Record<string, unknown> = {}) => ({
  firstName: "Asha", lastName: "K", email: "Asha@Example.com", phone: "98765 43210", country: "in", password: "correct-horse-1",
  business: { name: "Asha Dental", niche: "Dental Clinics", location: "in", street: "12 Park Street", suite: "", city: "Kolkata", zip: "700016", state: "West Bengal", phoneCountry: "in", phone: "9876543210" },
  ...over,
});

describe("Ad Portal accounts", () => {
  let m: Awaited<ReturnType<typeof fresh>>;
  beforeEach(async () => { m = await fresh(); });

  it("stores the sign-up profile (person, business, niche), normalises it and never exposes the password hash", async () => {
    const r = await m.signUp(body(), "u1");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.account.email).toBe("asha@example.com");
    expect(r.account.phone).toBe("9876543210");
    expect(r.account.business.niche).toBe("Dental Clinics");
    expect(r.account.passwordHash).toMatch(/^scrypt\$/);
    expect(JSON.stringify(m.publicAccount(r.account))).not.toContain("scrypt");
    expect((await m.accountOf("u1"))?.id).toBe(r.account.id);
  });

  it("refuses an incomplete profile, a short password and a second sign-up with the same email", async () => {
    expect(await m.signUp(body({ business: { name: "X" } }), "u1")).toMatchObject({ ok: false, code: "invalid" });
    expect(await m.signUp(body({ phone: "123" }), "u1")).toMatchObject({ ok: false, code: "invalid" });
    expect(await m.signUp(body({ password: "short" }), "u1")).toMatchObject({ ok: false, code: "invalid" });
    expect((await m.signUp(body(), "u1")).ok).toBe(true);
    expect(await m.signUp(body(), "u2")).toMatchObject({ ok: false, code: "exists" });
  });

  it("signs in only with the right email + password and counts sign-ins", async () => {
    await m.signUp(body(), "u1");
    expect(await m.signIn("asha@example.com", "wrong-password", 1)).toMatchObject({ ok: false, code: "mismatch" });
    expect(await m.signIn("nobody@example.com", "correct-horse-1", 1)).toMatchObject({ ok: false, code: "mismatch" });
    const ok = await m.signIn(" ASHA@example.com ", "correct-horse-1", 2);
    expect(ok.ok && ok.account.signInCount).toBe(2);
  });

  it("forgot password sets a new temporary password: the old one stops working, the new one works", async () => {
    await m.signUp(body(), "u1");
    expect(await m.resetPassword("nobody@example.com")).toBeNull();
    const reset = await m.resetPassword("ASHA@example.com");
    expect(reset?.temporary).toHaveLength(12);
    expect(await m.signIn("asha@example.com", "correct-horse-1")).toMatchObject({ ok: false, code: "mismatch" });
    expect((await m.signIn("asha@example.com", reset!.temporary)).ok).toBe(true);
  });

  it("saves everything from sign-up under Inserts, and lets the owner edit them", async () => {
    const r = await m.signUp(body(), "u1");
    if (!r.ok) throw new Error("setup");
    const ins = m.publicAccount(r.account).inserts;
    expect(ins).toMatchObject({ businessName: "Asha Dental", ownerName: "Asha K", phone: "9876543210", targetArea: "Kolkata, West Bengal" });
    expect(ins.address).toBe("12 Park Street, Kolkata, West Bengal, 700016");

    expect(await m.saveInserts("u1", { ...ins, businessName: "" })).toMatchObject({ ok: false, code: "invalid" });
    expect(await m.saveInserts("u1", { ...ins, website: "javascript:alert(1)" })).toMatchObject({ ok: false, code: "invalid" });
    expect(await m.saveInserts("nobody", ins)).toMatchObject({ ok: false, code: "not_found" });
    const ok = await m.saveInserts("u1", { ...ins, website: "ashadental.in", testimonialLinks: ["https://g.page/r/asha-dental/review", "youtube.com/watch?v=abc"] });
    expect(ok.ok && m.publicAccount(ok.account).inserts).toMatchObject({ website: "https://ashadental.in/", testimonialLinks: ["https://g.page/r/asha-dental/review", "https://youtube.com/watch?v=abc"] });
    expect(m.publicAccount((await m.accountOf("u1"))!).inserts.testimonialLinks).toHaveLength(2);
    // Plain text is not a link: testimonials accept links only
    expect(await m.saveInserts("u1", { ...ins, testimonialLinks: ["Great clinic, loved it"] })).toMatchObject({ ok: false, code: "invalid" });
    expect(await m.saveInserts("u1", { ...ins, testimonialLinks: ["javascript:alert(1)"] })).toMatchObject({ ok: false, code: "invalid" });
  });

  it("adopts a profile that only existed in the browser, then Inserts can be saved and edited", async () => {
    const profile = { firstName: "Tanmoy", lastName: "M", email: "TM9831@gmail.com", phone: "9830115813", country: "in", business: { name: "Tanmoy's Business", niche: "SaaS Agency", location: "in", street: "16, Vivekananda Road", city: "Kolkata", zip: "700006", state: "West Bengal", phoneCountry: "in", phone: "9830115813" } };
    expect(await m.accountOf("u9")).toBeNull();
    const r = await m.adoptProfile("u9", profile);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.account.email).toBe("tm9831@gmail.com");
    expect(r.account.passwordHash).toBeUndefined(); // has to use Forgot password to set one
    expect(m.publicAccount(r.account).inserts).toMatchObject({ businessName: "Tanmoy's Business", ownerName: "Tanmoy M", address: "16, Vivekananda Road, Kolkata, West Bengal, 700006" });
    expect((await m.adoptProfile("u9", profile)).ok).toBe(true); // second call returns the same row
    expect(await m.adoptProfile("other", profile)).toMatchObject({ ok: false, code: "exists" }); // can't take someone else's email
    const saved = await m.saveInserts("u9", { ...m.publicAccount(r.account).inserts, testimonialLinks: "https://example.com/best" });
    expect(saved.ok && saved.account.inserts?.testimonialLinks).toEqual(["https://example.com/best"]);
  });

  it("an adopted account can set a password while signed in, then change it only with the current one", async () => {
    const r = await m.adoptProfile("u7", { firstName: "T", email: "t@example.com", phone: "9830115813", country: "in" });
    expect(r.ok).toBe(true);
    expect(await m.signIn("t@example.com", "anything-1234")).toMatchObject({ ok: false, code: "no_password" });
    expect(await m.changePassword("u7", "", "short")).toMatchObject({ ok: false, code: "invalid" });
    expect(await m.changePassword("u7", "", "first-password-1")).toEqual({ ok: true }); // none yet: no current password needed
    expect((await m.signIn("t@example.com", "first-password-1")).ok).toBe(true);
    expect(await m.changePassword("u7", "wrong", "second-password-2")).toMatchObject({ ok: false, code: "mismatch" });
    expect(await m.changePassword("u7", "first-password-1", "second-password-2")).toEqual({ ok: true });
    expect((await m.signIn("t@example.com", "second-password-2")).ok).toBe(true);
    expect(await m.changePassword("nobody", "", "whatever-123")).toMatchObject({ ok: false, code: "not_found" });
  });
});
