// Sign in with email + one-time code: single use, 10 minute life, 5 wrong tries, resend rules, no leaks between
// unknown / suspended / admin emails, stored value is not the plain code, a good code verifies the mailbox.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "otp-test-"));
process.env.AUTH_STORE_PATH = path.join(dir, "auth.json");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const sent: { to: string; subject: string; text: string }[] = [];
vi.mock("../mail", () => ({
  emailConfigured: () => true,
  appBaseUrl: () => "http://localhost:3000",
  escapeHtml: (s: string) => s,
  sendAccountEmail: async (to: string, subject: string, _html: string, text: string) => { sent.push({ to, subject, text }); return true; },
}));

import { OTP_MAX_TRIES, OTP_MINUTES, OTP_PER_HOUR, OTP_RESEND_GAP_MS, requestSignInCode, verifySignInCode } from "../otp";
import { loginWithPassword, createUser } from "../service";
import { getAuthDb, mutateAuthDb } from "../store";

const T0 = Date.now();
let n = 0;
const ctx = (now = T0) => ({ ip: `10.0.0.${++n}`, userAgent: "test", now });
const codeOf = () => /(\d{3}) (\d{3})/.exec(sent[sent.length - 1].text)!.slice(1, 3).join("");
const wrongOf = (c: string) => (c === "000000" ? "111111" : "000000");

async function request(email: string, now = T0) {
  const r = requestSignInCode(email, ctx(now));
  if (!r.ok) throw new Error("throttled");
  await r.delivery;
  return r;
}

beforeEach(async () => {
  mutateAuthDb((db) => { db.users = []; db.sessions = []; db.emailCodes = []; });
  sent.length = 0;
  const r = await createUser({ kind: "reseller", email: "r@example.com", name: "Reseller", resellerId: "rs_1", passwordless: true });
  if (!r.ok) throw new Error("setup");
});

describe("one-time code sign-in", () => {
  it("passwordless accounts have no password and cannot sign in with one", async () => {
    const u = getAuthDb().users[0];
    expect(u.passwordHash).toBe("");
    expect(u.mustChangePassword).toBe(false);
    const out = await loginWithPassword({ email: "r@example.com", password: "anything long enough" }, ctx());
    expect(out.ok).toBe(false);
  });

  it("emails a 6-digit code, stores only a hash, and signs in once", async () => {
    await request("R@Example.com");
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("r@example.com");
    const code = codeOf();
    expect(code).toMatch(/^\d{6}$/);
    expect(JSON.stringify(getAuthDb().emailCodes)).not.toContain(code);

    const out = verifySignInCode("r@example.com", code, ctx(T0 + 1000));
    expect(out.ok && out.step === "done").toBe(true);
    expect(getAuthDb().sessions).toHaveLength(1);
    expect(getAuthDb().users[0].emailVerifiedAt).toBe(T0 + 1000); // the code proved the mailbox
    expect(verifySignInCode("r@example.com", code, ctx(T0 + 2000)).ok).toBe(false); // single use
  });

  it("accepts the code with a space in the middle (as shown in the email)", async () => {
    await request("r@example.com");
    const c = codeOf();
    expect(verifySignInCode("r@example.com", `${c.slice(0, 3)} ${c.slice(3)}`, ctx(T0 + 1)).ok).toBe(true);
  });

  it("expires after 10 minutes", async () => {
    await request("r@example.com");
    expect(verifySignInCode("r@example.com", codeOf(), ctx(T0 + OTP_MINUTES * 60_000 + 1)).ok).toBe(false);
  });

  it("dies after 5 wrong guesses, even if the right code follows", async () => {
    await request("r@example.com");
    const good = codeOf();
    for (let i = 0; i < OTP_MAX_TRIES; i++) expect(verifySignInCode("r@example.com", wrongOf(good), ctx(T0 + 10)).ok).toBe(false);
    expect(verifySignInCode("r@example.com", good, ctx(T0 + 20)).ok).toBe(false);
    expect(getAuthDb().sessions).toHaveLength(0);
  });

  it("enforces a 60 second gap, a newer code cancels the older, and 5 per hour", async () => {
    await request("r@example.com", T0);
    await request("r@example.com", T0 + 5_000); // too soon: nothing sent
    expect(sent).toHaveLength(1);
    const first = codeOf();
    await request("r@example.com", T0 + OTP_RESEND_GAP_MS + 1);
    expect(sent).toHaveLength(2);
    if (codeOf() !== first) expect(verifySignInCode("r@example.com", first, ctx(T0 + 70_000)).ok).toBe(false);

    let t = T0 + OTP_RESEND_GAP_MS + 1;
    for (let i = 0; i < 10; i++) { t += OTP_RESEND_GAP_MS + 1; await request("r@example.com", t); }
    expect(sent.length).toBe(OTP_PER_HOUR);
  });

  it("gives the same answer and sends nothing for unknown, suspended and admin emails", async () => {
    const a = await createUser({ kind: "admin", email: "admin@example.com", name: "A" });
    if (!a.ok) throw new Error("setup");
    const s = await createUser({ kind: "reseller", email: "s@example.com", name: "S", resellerId: "rs_2", passwordless: true, accountState: "suspended" });
    if (!s.ok) throw new Error("setup");
    for (const email of ["nobody@example.com", "admin@example.com", "s@example.com", "not-an-email"]) {
      const r = requestSignInCode(email, ctx());
      expect(r.ok).toBe(true);
      if (r.ok) expect(await r.delivery).toBe(false);
    }
    expect(sent).toHaveLength(0);
    expect(verifySignInCode("s@example.com", "123456", ctx()).ok).toBe(false);
  });

  it("expired accounts can still sign in (to renew)", async () => {
    mutateAuthDb((db) => { db.users[0].accountState = "expired"; });
    await request("r@example.com");
    expect(verifySignInCode("r@example.com", codeOf(), ctx(T0 + 1)).ok).toBe(true);
  });

  it("throttles per address", async () => {
    const fixed = { ip: "9.9.9.9", now: T0 };
    let blocked = false;
    for (let i = 0; i < 40; i++) if (!requestSignInCode("x@example.com", fixed).ok) blocked = true;
    expect(blocked).toBe(true);
  });
});
