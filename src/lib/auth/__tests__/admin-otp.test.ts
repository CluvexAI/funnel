// Two-step admin sign-in by email: the password alone never opens a session; the emailed code does, once. Wrong codes, expired tokens,
// resend throttling, other accounts' tokens and the off switch.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "admin-otp-test-"));
process.env.AUTH_STORE_PATH = path.join(dir, "auth.json");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const sent: { to: string; subject: string; text: string }[] = [];
let mailWorks = true;
vi.mock("../mail", () => ({
  emailConfigured: () => true,
  appBaseUrl: () => "http://localhost:3000",
  escapeHtml: (s: string) => s,
  sendAccountEmail: async (to: string, subject: string, _html: string, text: string) => { if (!mailWorks) return false; sent.push({ to, subject, text }); return true; },
}));

import { resendAdminCode, verifyAdminCode } from "../admin-otp";
import { OTP_MAX_TRIES, OTP_MINUTES, OTP_RESEND_GAP_MS } from "../otp";
import { needsTwoStepSetup } from "../policy";
import { bootstrapAdmin, createUser, loginWithPassword } from "../service";
import { serializeToken } from "../session";
import { getAuthDb, mutateAuthDb } from "../store";

const PW = "correct horse battery staple";
const T0 = Date.now();
let n = 0;
const ctx = (now = T0) => ({ ip: `10.1.0.${++n}`, userAgent: "test", now });
const codeOf = () => /(\d{3}) (\d{3})/.exec(sent[sent.length - 1].text)!.slice(1, 3).join("");
const wrongOf = (c: string) => (c === "000000" ? "111111" : "000000");

async function passwordStep(now = T0) {
  const r = await loginWithPassword({ email: "boss@example.com", password: PW }, ctx(now));
  if (!r.ok || r.step !== "email-code") throw new Error(`expected email-code, got ${JSON.stringify(r)}`);
  return r;
}

beforeEach(async () => {
  delete process.env.ADMIN_EMAIL_OTP;
  mailWorks = true;
  mutateAuthDb((db) => { db.users = []; db.sessions = []; db.emailCodes = []; });
  sent.length = 0;
  const r = await bootstrapAdmin({ email: "boss@example.com", name: "Boss", password: PW });
  if (!r.ok) throw new Error("setup");
});

describe("admin email code sign-in", () => {
  it("the password emails a code and opens no session; the code signs in once", async () => {
    const step = await passwordStep();
    expect(step.sentTo).toBe("bo***@example.com");
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("boss@example.com");
    expect(getAuthDb().sessions).toHaveLength(0);
    // Only a hash of the code is stored.
    expect(JSON.stringify(getAuthDb().emailCodes)).not.toContain(codeOf());

    const code = codeOf();
    const ok = verifyAdminCode({ mfaToken: step.mfaToken, code }, ctx());
    expect(ok).toMatchObject({ ok: true, step: "done", user: { kind: "admin" } });
    expect(getAuthDb().sessions).toHaveLength(1);
    expect(verifyAdminCode({ mfaToken: step.mfaToken, code }, ctx())).toMatchObject({ ok: false, code: "bad_code" }); // single use
  });

  it("refuses a wrong code, and kills the code after too many wrong tries", async () => {
    const step = await passwordStep();
    const code = codeOf();
    expect(verifyAdminCode({ mfaToken: step.mfaToken, code: "12" }, ctx())).toMatchObject({ ok: false });
    for (let i = 0; i < OTP_MAX_TRIES - 1; i++) verifyAdminCode({ mfaToken: step.mfaToken, code: wrongOf(code) }, ctx());
    expect(verifyAdminCode({ mfaToken: step.mfaToken, code }, ctx())).toMatchObject({ ok: false });
    expect(getAuthDb().sessions).toHaveLength(0);
  });

  it("refuses an expired code, a forged token and a token from the authenticator step", async () => {
    const step = await passwordStep();
    const code = codeOf();
    expect(verifyAdminCode({ mfaToken: step.mfaToken, code }, ctx(T0 + OTP_MINUTES * 60_000 + 1))).toMatchObject({ ok: false, code: "mfa_expired" });
    expect(verifyAdminCode({ mfaToken: step.mfaToken + "x", code }, ctx())).toMatchObject({ ok: false, code: "mfa_expired" });
    const uid = getAuthDb().users[0].id;
    expect(verifyAdminCode({ mfaToken: serializeToken({ p: "mfa", uid, exp: T0 + 60_000 }), code }, ctx())).toMatchObject({ ok: false, code: "mfa_expired" });
    expect(getAuthDb().sessions).toHaveLength(0);
  });

  it("a reseller with a password is not asked for an admin code, and an admin token can't sign in a reseller", async () => {
    const made = await createUser({ kind: "reseller", email: "r@example.com", name: "R", resellerId: "rs_1" });
    if (!made.ok) throw new Error("setup");
    const r = await loginWithPassword({ email: "r@example.com", password: made.temporaryPassword }, ctx());
    expect(r).toMatchObject({ ok: true, step: "done" });
    const rid = getAuthDb().users.find((u) => u.email === "r@example.com")!.id;
    expect(verifyAdminCode({ mfaToken: serializeToken({ p: "email-mfa", uid: rid, exp: T0 + 60_000 }), code: "123456" }, ctx())).toMatchObject({ ok: false, code: "mfa_expired" });
  });

  it("resend waits a minute, then sends a new code that replaces the old one", async () => {
    const step = await passwordStep();
    const first = codeOf();
    expect(await resendAdminCode(step.mfaToken, T0 + 1000)).toMatchObject({ ok: false, code: "throttled" });
    const again = await resendAdminCode(step.mfaToken, T0 + OTP_RESEND_GAP_MS + 1);
    expect(again).toMatchObject({ ok: true, sentTo: "bo***@example.com" });
    if (!again.ok) return;
    const second = codeOf();
    expect(sent).toHaveLength(2);
    if (first !== second) expect(verifyAdminCode({ mfaToken: again.mfaToken, code: first }, ctx(T0 + OTP_RESEND_GAP_MS + 2))).toMatchObject({ ok: false });
    expect(verifyAdminCode({ mfaToken: again.mfaToken, code: second }, ctx(T0 + OTP_RESEND_GAP_MS + 3))).toMatchObject({ ok: true, step: "done" });
  });

  it("says so when the email can't be sent, and opens no session", async () => {
    mailWorks = false;
    const r = await loginWithPassword({ email: "boss@example.com", password: PW }, ctx());
    expect(r).toMatchObject({ ok: false, code: "email_failed" });
    expect(getAuthDb().sessions).toHaveLength(0);
  });

  it("a wrong password sends no code", async () => {
    const r = await loginWithPassword({ email: "boss@example.com", password: "wrong password here" }, ctx());
    expect(r).toMatchObject({ ok: false, code: "bad_credentials" });
    expect(sent).toHaveLength(0);
  });

  it("counts as the admin's two-step sign-in, and can be turned off with ADMIN_EMAIL_OTP=off", async () => {
    expect(needsTwoStepSetup({ kind: "admin", totp: null })).toBe(false);
    process.env.ADMIN_EMAIL_OTP = "off";
    expect(needsTwoStepSetup({ kind: "admin", totp: null })).toBe(true);
    const r = await loginWithPassword({ email: "boss@example.com", password: PW }, ctx());
    expect(r).toMatchObject({ ok: true, step: "done" });
    expect(sent).toHaveLength(0);
  });
});
