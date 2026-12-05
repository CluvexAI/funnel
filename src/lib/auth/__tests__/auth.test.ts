// Identity layer: password hashing, TOTP (RFC 6238 vectors), sign-in with lockout and second factor,
// recovery codes, session revocation and account management.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { checkPassword, hashPassword, needsRehash, verifyPassword } from "../password";
import { base32Decode, base32Encode, hotp, matchRecoveryCode, hashRecoveryCode, generateRecoveryCodes, verifyTotp, totpAt, generateTotpSecret } from "../totp";

const dir = mkdtempSync(path.join(tmpdir(), "auth-test-"));
process.env.AUTH_STORE_PATH = path.join(dir, "auth.json");
// The password + authenticator path. The emailed admin code (on by default) has its own tests in admin-otp.test.ts.
process.env.ADMIN_EMAIL_OTP = "off";
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("passwords", () => {
  it("hashes with a random salt and verifies", async () => {
    const a = await hashPassword("correct horse battery");
    const b = await hashPassword("correct horse battery");
    expect(a).not.toBe(b);
    expect(a).toMatch(/^scrypt\$32768\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    expect(await verifyPassword("correct horse battery", a)).toBe(true);
    expect(await verifyPassword("correct horse batterY", a)).toBe(false);
    expect(needsRehash(a)).toBe(false);
  });

  it("rejects malformed or tampered hashes instead of matching them", async () => {
    expect(await verifyPassword("x", "")).toBe(false);
    expect(await verifyPassword("x", "scrypt$1$1$1$00$00")).toBe(false);
    const good = await hashPassword("some long password");
    expect(await verifyPassword("some long password", good.replace("$32768$", "$4294967296$"))).toBe(false);
  });

  it("enforces the policy", () => {
    expect(checkPassword("short")).not.toBe("");
    expect(checkPassword("aaaaaaaaaaaa")).not.toBe("");
    expect(checkPassword("password")).not.toBe("");
    expect(checkPassword("tanmoy-secret-1", ["tanmoy"])).not.toBe("");
    expect(checkPassword("a fine long passphrase")).toBe("");
  });
});

describe("totp", () => {
  const secret = base32Encode(Buffer.from("12345678901234567890"));

  it("matches the RFC 6238 SHA-1 vectors", () => {
    // 8-digit values from the RFC; our codes are the 6-digit truncation of the same HOTP.
    const vectors: [number, string][] = [[59, "94287082"], [1111111109, "07081804"], [1111111111, "14050471"], [1234567890, "89005924"], [2000000000, "69279037"]];
    for (const [t, eight] of vectors) {
      expect(hotp(secret, Math.floor(t / 30), 8)).toBe(eight);
      expect(totpAt(secret, t * 1000)).toBe(eight.slice(2));
    }
  });

  it("round-trips base32", () => {
    const raw = Buffer.from([1, 2, 3, 250, 251, 252, 0, 9]);
    expect(base32Decode(base32Encode(raw))).toEqual(raw);
    expect(generateTotpSecret()).toMatch(/^[A-Z2-7]{32}$/);
  });

  it("accepts +/-1 step, refuses further drift and replays", () => {
    const now = 1_700_000_000_000;
    const step = Math.floor(now / 30000);
    expect(verifyTotp(secret, totpAt(secret, now), now)).toBe(step);
    expect(verifyTotp(secret, totpAt(secret, now - 30_000), now)).toBe(step - 1);
    expect(verifyTotp(secret, totpAt(secret, now + 30_000), now)).toBe(step + 1);
    expect(verifyTotp(secret, totpAt(secret, now - 90_000), now)).toBeNull();
    expect(verifyTotp(secret, totpAt(secret, now), now, step)).toBeNull(); // same step used before
    expect(verifyTotp(secret, "12345", now)).toBeNull();
    expect(verifyTotp(secret, "abcdef", now)).toBeNull();
  });

  it("recovery codes match case-insensitively and are looked up by hash", () => {
    const codes = generateRecoveryCodes(3);
    const hashes = codes.map(hashRecoveryCode);
    expect(matchRecoveryCode(hashes, codes[1].toUpperCase())).toBe(1);
    expect(matchRecoveryCode(hashes, "nope-nope1")).toBe(-1);
  });
});

const svc = await import("../service");
const store = await import("../store");
const session = await import("../session");

describe("accounts and sign-in", () => {
  const ctx = (now: number, ip = "1.1.1.1") => ({ ip, userAgent: "vitest", now });
  const NOW = 1_700_000_000_000;
  const PW = "a fine long passphrase";

  beforeEach(() => {
    store.mutateAuthDb((db) => { db.users = []; db.sessions = []; });
  });

  async function admin() {
    const r = await svc.bootstrapAdmin({ email: "Boss@Example.com", name: "Boss", password: PW });
    if (!r.ok) throw new Error(r.error);
    return r.user;
  }

  it("bootstraps exactly one first admin, and the console only locks once it exists", async () => {
    expect(store.authActive()).toBe(false);
    await admin();
    expect(store.authActive()).toBe(true);
    expect(await svc.bootstrapAdmin({ email: "x@example.com", name: "X", password: PW })).toMatchObject({ ok: false, code: "exists" });
  });

  it("signs in with a password, rejects wrong ones identically for unknown users", async () => {
    await admin();
    const ok = await svc.loginWithPassword({ email: "boss@example.com", password: PW }, ctx(NOW));
    expect(ok).toMatchObject({ ok: true, step: "done" });
    const wrong = await svc.loginWithPassword({ email: "boss@example.com", password: "nope nope nope" }, ctx(NOW, "2.2.2.2"));
    const ghost = await svc.loginWithPassword({ email: "ghost@example.com", password: "nope nope nope" }, ctx(NOW, "3.3.3.3"));
    expect(wrong).toMatchObject({ ok: false, code: "bad_credentials", error: (ghost as { error: string }).error });
  });

  it("locks the account for 15 minutes after 5 wrong passwords, then recovers", async () => {
    await admin();
    let last;
    for (let i = 0; i < 5; i++) last = await svc.loginWithPassword({ email: "boss@example.com", password: "wrong wrong wrong" }, ctx(NOW + i, `9.9.9.${i}`));
    expect(last).toMatchObject({ ok: false, code: "locked" });
    // right password is refused while locked
    expect(await svc.loginWithPassword({ email: "boss@example.com", password: PW }, ctx(NOW + 60_000, "8.8.8.8"))).toMatchObject({ code: "locked" });
    expect(await svc.loginWithPassword({ email: "boss@example.com", password: PW }, ctx(NOW + 16 * 60_000, "8.8.8.9"))).toMatchObject({ ok: true, step: "done" });
  });

  it("requires the second factor when TOTP is on, once per code", async () => {
    const u = await admin();
    const begun = svc.beginTotp(u.id);
    if (!begun.ok) throw new Error("begin");
    expect(begun.uri).toContain(`secret=${begun.secret}`);
    // stored encrypted, never in clear
    expect(JSON.stringify(store.getAuthDb())).not.toContain(begun.secret);
    const confirmed = svc.confirmTotp(u.id, totpAt(begun.secret, NOW), NOW);
    if (!confirmed.ok) throw new Error("confirm");
    expect(confirmed.recoveryCodes).toHaveLength(8);

    const step1 = await svc.loginWithPassword({ email: "boss@example.com", password: PW }, ctx(NOW + 31_000, "4.4.4.4"));
    if (!step1.ok || step1.step !== "mfa") throw new Error("expected mfa step");
    expect(JSON.stringify(step1)).not.toContain("sid");
    // a wrong code fails; the right one (next time step) completes
    expect(svc.loginWithMfa({ mfaToken: step1.mfaToken, code: "000000" }, ctx(NOW + 31_000, "4.4.4.4"))).toMatchObject({ ok: false, code: "bad_code" });
    const good = totpAt(begun.secret, NOW + 31_000);
    expect(svc.loginWithMfa({ mfaToken: step1.mfaToken, code: good }, ctx(NOW + 31_000, "4.4.4.4"))).toMatchObject({ ok: true, step: "done" });
    // same code again (replay) is refused
    expect(svc.loginWithMfa({ mfaToken: step1.mfaToken, code: good }, ctx(NOW + 32_000, "4.4.4.4"))).toMatchObject({ ok: false, code: "bad_code" });
    // forged / expired mfa token
    expect(svc.loginWithMfa({ mfaToken: "x.y", code: good }, ctx(NOW, "4.4.4.4"))).toMatchObject({ code: "mfa_expired" });
    expect(svc.loginWithMfa({ mfaToken: step1.mfaToken, code: good }, ctx(NOW + 10 * 60_000, "4.4.4.4"))).toMatchObject({ code: "mfa_expired" });

    // recovery code works exactly once
    const rec = confirmed.recoveryCodes[0];
    const s2 = await svc.loginWithPassword({ email: "boss@example.com", password: PW }, ctx(NOW + 100_000, "5.5.5.5"));
    if (!s2.ok || s2.step !== "mfa") throw new Error("expected mfa step");
    expect(svc.loginWithMfa({ mfaToken: s2.mfaToken, code: rec }, ctx(NOW + 100_000, "5.5.5.5"))).toMatchObject({ ok: true, step: "done" });
    const s3 = await svc.loginWithPassword({ email: "boss@example.com", password: PW }, ctx(NOW + 101_000, "5.5.5.6"));
    if (!s3.ok || s3.step !== "mfa") throw new Error("expected mfa step");
    expect(svc.loginWithMfa({ mfaToken: s3.mfaToken, code: rec }, ctx(NOW + 101_000, "5.5.5.6"))).toMatchObject({ ok: false, code: "bad_code" });
  });

  it("session cookies are signed, revocable and die when the user is disabled", async () => {
    const boss = await admin();
    const made = await svc.createUser({ kind: "reseller", email: "r@example.com", name: "Rita", resellerId: "rs-1" });
    if (!made.ok) throw new Error(made.error);
    const login = await svc.loginWithPassword({ email: "r@example.com", password: made.temporaryPassword }, ctx(Date.now(), "6.6.6.6"));
    if (!login.ok || login.step !== "done") throw new Error("login");
    expect(login.user.mustChangePassword).toBe(true);
    const token = session.serializeToken({ p: "session", uid: login.session.userId, sid: login.session.id, exp: login.session.expiresAt });
    expect(session.resolveSession(token)?.user.email).toBe("r@example.com");
    expect(session.resolveSession(token.slice(0, -2) + "xx")).toBeNull(); // tampered
    expect(session.parseToken(token, "mfa")).toBeNull(); // wrong purpose can't be replayed as a login
    svc.logout(login.session.id);
    expect(session.resolveSession(token)).toBeNull();

    const again = await svc.loginWithPassword({ email: "r@example.com", password: made.temporaryPassword }, ctx(Date.now(), "6.6.6.7"));
    if (!again.ok || again.step !== "done") throw new Error("login2");
    const t2 = session.serializeToken({ p: "session", uid: again.session.userId, sid: again.session.id, exp: again.session.expiresAt });
    expect(svc.setUserStatus(login.user.id, "disabled", boss.id)).toEqual({ ok: true });
    expect(session.resolveSession(t2)).toBeNull();
  });

  it("password change revokes other sessions; forced change clears the flag", async () => {
    await admin();
    const made = await svc.createUser({ kind: "client", email: "c@example.com", name: "Cy", portalId: "p1" });
    if (!made.ok) throw new Error(made.error);
    const a = await svc.loginWithPassword({ email: "c@example.com", password: made.temporaryPassword }, ctx(Date.now(), "7.7.7.1"));
    const b = await svc.loginWithPassword({ email: "c@example.com", password: made.temporaryPassword }, ctx(Date.now(), "7.7.7.2"));
    if (!a.ok || a.step !== "done" || !b.ok || b.step !== "done") throw new Error("login");
    expect(await svc.changePassword(a.user.id, { current: made.temporaryPassword, next: "short" }, a.session.id)).toMatchObject({ code: "weak_password" });
    expect(await svc.changePassword(a.user.id, { current: "wrong", next: "another long passphrase" }, a.session.id)).toMatchObject({ code: "bad_credentials" });
    expect(await svc.changePassword(a.user.id, { current: made.temporaryPassword, next: "another long passphrase" }, a.session.id)).toEqual({ ok: true });
    const db = store.getAuthDb();
    expect(db.sessions.find((s) => s.id === a.session.id)?.revokedAt).toBeNull();
    expect(db.sessions.find((s) => s.id === b.session.id)?.revokedAt).not.toBeNull();
    expect(db.users.find((u) => u.id === a.user.id)?.mustChangePassword).toBe(false);
  });

  it("never disables the last admin or yourself; validates account links", async () => {
    const boss = await admin();
    expect(svc.setUserStatus(boss.id, "disabled", boss.id)).toMatchObject({ ok: false, code: "self" });
    const second = await svc.createUser({ kind: "admin", email: "two@example.com", name: "Two" });
    if (!second.ok) throw new Error(second.error);
    expect(svc.setUserStatus(boss.id, "disabled", second.user.id)).toEqual({ ok: true }); // two admins: fine
    expect(svc.setUserStatus(second.user.id, "disabled", boss.id)).toMatchObject({ ok: false, code: "last_admin" });
    expect(await svc.createUser({ kind: "reseller", email: "x@example.com", name: "X" })).toMatchObject({ ok: false, code: "reseller" });
    expect(await svc.createUser({ kind: "client", email: "y@example.com", name: "Y" })).toMatchObject({ ok: false, code: "portal" });
    expect(await svc.createUser({ kind: "client", email: "two@example.com", name: "Y", portalId: "p" })).toMatchObject({ ok: false, code: "exists" });
  });
});

const recovery = await import("../recovery");
const policy = await import("../policy");

describe("admin two-step requirement", () => {
  const ADMIN = { kind: "admin" as const, totp: null };
  it("requires admins without an authenticator to enrol, and no one else", () => {
    delete process.env.AUTH_REQUIRE_ADMIN_2FA;
    expect(policy.needsTwoStepSetup(ADMIN)).toBe(true);
    expect(policy.needsTwoStepSetup({ kind: "admin", totp: { secretEnc: "x", enabled: true, lastStep: 0 } })).toBe(false);
    expect(policy.needsTwoStepSetup({ kind: "reseller", totp: null })).toBe(false);
    expect(policy.needsTwoStepSetup({ kind: "client", totp: null })).toBe(false);
  });
  it("can be switched off with AUTH_REQUIRE_ADMIN_2FA=false", () => {
    process.env.AUTH_REQUIRE_ADMIN_2FA = "false";
    expect(policy.needsTwoStepSetup(ADMIN)).toBe(false);
    delete process.env.AUTH_REQUIRE_ADMIN_2FA;
  });
});

describe("forgot password", () => {
  // The store prunes old reset links against the real clock, so the tests run on today's time.
  const NOW = Date.now();
  const PW = "a fine long passphrase";
  const NEW = "a brand new passphrase";

  beforeEach(() => {
    store.mutateAuthDb((db) => { db.users = []; db.sessions = []; db.resets = []; });
    recovery.resetRecoveryThrottles();
  });

  async function user() {
    const r = await svc.bootstrapAdmin({ email: "boss@example.com", name: "Boss", password: PW });
    if (!r.ok) throw new Error(r.error);
    return r.user;
  }
  /** The stored record holds only a hash, so tests mint a link by writing a known token's hash. */
  async function plantLink(userId: string, token: string, now = NOW, ttlMin = 30) {
    const { createHash } = await import("node:crypto");
    store.mutateAuthDb((db) => { db.resets.push({ id: `rst_${token.slice(0, 4)}`, userId, tokenHash: createHash("sha256").update(token).digest("hex"), createdAt: now, expiresAt: now + ttlMin * 60_000, usedAt: null }); });
  }
  const TOKEN = "t".repeat(43);

  it("answers the same for unknown and known addresses, and stores no plain token", async () => {
    const u = await user();
    const known = await recovery.requestPasswordReset("Boss@Example.com", { ip: "1.1.1.1", now: NOW });
    const ghost = await recovery.requestPasswordReset("ghost@example.com", { ip: "1.1.1.2", now: NOW });
    expect(known.ok && ghost.ok).toBe(true);
    const rows = store.getAuthDb().resets;
    expect(rows).toHaveLength(1);
    expect(rows[0].userId).toBe(u.id);
    expect(rows[0].tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("throttles repeat requests per address and per IP", async () => {
    await user();
    for (let i = 0; i < 5; i++) await recovery.requestPasswordReset("boss@example.com", { ip: `5.5.5.${i}`, now: NOW + i });
    expect(store.getAuthDb().resets.filter((r) => r.usedAt == null)).toHaveLength(1); // newer link cancels older; email capped at 3
    let last;
    for (let i = 0; i < 10; i++) last = await recovery.requestPasswordReset("x@example.com", { ip: "7.7.7.7", now: NOW + i });
    expect(last).toMatchObject({ ok: false, code: "throttled" });
  });

  it("resets the password once, ends sessions, clears lockout, keeps two-step", async () => {
    const u = await user();
    const signed = await svc.loginWithPassword({ email: "boss@example.com", password: PW }, { ip: "1.1.1.1", userAgent: "t", now: NOW });
    if (!signed.ok || signed.step !== "done") throw new Error("login");
    store.mutateAuthDb((db) => {
      const row = db.users.find((x) => x.id === u.id)!;
      row.totp = { secretEnc: "x", enabled: true, lastStep: 0 };
      row.codeFailedAttempts = 5; row.codeLockedUntil = NOW + 999_999;
    });
    await plantLink(u.id, TOKEN);
    expect(await recovery.redeemPasswordReset(TOKEN, "short", NOW + 1000)).toMatchObject({ ok: false, code: "weak_password" });
    expect(await recovery.redeemPasswordReset(TOKEN, NEW, NOW + 1000)).toEqual({ ok: true });
    const db = store.getAuthDb();
    const row = db.users.find((x) => x.id === u.id)!;
    expect(await verifyPassword(NEW, row.passwordHash)).toBe(true);
    expect(row.codeLockedUntil).toBeNull();
    expect(row.totp?.enabled).toBe(true);
    expect(db.sessions.every((s) => s.revokedAt != null)).toBe(true);
    // single use
    expect(await recovery.redeemPasswordReset(TOKEN, "yet another passphrase", NOW + 2000)).toMatchObject({ ok: false, code: "bad_link" });
  });

  it("refuses expired, unknown and disabled-account links", async () => {
    const u = await user();
    await plantLink(u.id, TOKEN, NOW, 30);
    expect(await recovery.redeemPasswordReset(TOKEN, NEW, NOW + 31 * 60_000)).toMatchObject({ code: "bad_link" });
    expect(await recovery.redeemPasswordReset("z".repeat(43), NEW, NOW)).toMatchObject({ code: "bad_link" });
    store.mutateAuthDb((db) => { db.users[0].status = "disabled"; });
    expect(await recovery.redeemPasswordReset(TOKEN, NEW, NOW + 1000)).toMatchObject({ code: "bad_link" });
  });
});
