// Email verification: code is mailed, checked once, expires, locks after too many tries; unverified accounts are gated.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "evc-test-"));
process.env.AUTH_STORE_PATH = path.join(dir, "auth.json");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const sent: { to: string; subject: string; text: string }[] = [];
vi.mock("../mail", () => ({
  emailConfigured: () => true,
  appBaseUrl: () => "http://localhost:3000",
  escapeHtml: (s: string) => s,
  sendAccountEmail: async (to: string, subject: string, _html: string, text: string) => { sent.push({ to, subject, text }); return true; },
}));

import { confirmVerificationCode, markEmailVerified, MAX_CODE_TRIES, RESEND_GAP_MS, sendVerificationCode } from "../email-verify";
import { needsEmailVerification } from "../policy";
import { createUser } from "../service";
import { getAuthDb, mutateAuthDb } from "../store";

const lastCode = () => /(\d{6})/.exec(sent[sent.length - 1].text)![1];
let id = "";
const T0 = Date.now();

beforeEach(async () => {
  mutateAuthDb((db) => { db.users = []; db.sessions = []; db.emailCodes = []; });
  sent.length = 0;
  const c = await createUser({ kind: "reseller", email: "r@example.com", name: "Reseller", resellerId: "rs_1" });
  if (!c.ok) throw new Error("setup");
  id = c.user.id;
});

describe("email verification", () => {
  it("new reseller and client accounts start unverified; admins don't", async () => {
    expect(needsEmailVerification(getAuthDb().users[0])).toBe(true);
    const a = await createUser({ kind: "admin", email: "a@example.com", name: "A" });
    if (!a.ok) throw new Error("setup");
    expect(needsEmailVerification(getAuthDb().users.find((u) => u.id === a.user.id)!)).toBe(false);
  });

  it("older accounts without the field count as verified", () => {
    expect(needsEmailVerification({ kind: "reseller", emailVerifiedAt: undefined })).toBe(false);
  });

  it("mails a code to the account's address, then verifies once", async () => {
    expect((await sendVerificationCode(id, T0)).ok).toBe(true);
    expect(sent[0].to).toBe("r@example.com");
    const code = lastCode();
    expect(getAuthDb().emailCodes[0].codeHash).not.toContain(code);
    expect(confirmVerificationCode(id, code, T0 + 2000).ok).toBe(true);
    expect(needsEmailVerification(getAuthDb().users[0])).toBe(false);
    expect(getAuthDb().emailCodes[0].usedAt).toBe(T0 + 2000);
  });

  it("rejects a wrong code, a non-numeric code and an expired code", async () => {
    await sendVerificationCode(id, T0);
    const code = lastCode();
    const wrong = code === "000000" ? "111111" : "000000";
    expect(confirmVerificationCode(id, wrong, T0 + 2000).ok).toBe(false);
    expect(confirmVerificationCode(id, "abcdef", T0 + 2000).ok).toBe(false);
    expect(confirmVerificationCode(id, code, T0 + 16 * 60_000).ok).toBe(false);
  });

  it("locks the code after too many wrong tries, even if the right one follows", async () => {
    await sendVerificationCode(id, T0);
    const code = lastCode();
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < MAX_CODE_TRIES; i++) confirmVerificationCode(id, wrong, T0 + 2000);
    expect(confirmVerificationCode(id, code, T0 + 2000).ok).toBe(false);
  });

  it("a newer code cancels the older one and resends are spaced out", async () => {
    await sendVerificationCode(id, T0);
    const first = lastCode();
    const tooSoon = await sendVerificationCode(id, T0 + 5000);
    expect(tooSoon.ok).toBe(false);
    await sendVerificationCode(id, T0 + RESEND_GAP_MS + 1);
    const second = lastCode();
    if (first !== second) expect(confirmVerificationCode(id, first, T0 + 100_000).ok).toBe(false);
    expect(confirmVerificationCode(id, second, T0 + 100_000).ok).toBe(true);
  });

  it("caps requests per hour", async () => {
    let t = T0;
    for (let i = 0; i < 5; i++) { expect((await sendVerificationCode(id, t)).ok).toBe(true); t += RESEND_GAP_MS + 1; }
    expect((await sendVerificationCode(id, t)).ok).toBe(false);
  });

  it("admin override marks the account verified", () => {
    expect(markEmailVerified(id)).toBe(true);
    expect(needsEmailVerification(getAuthDb().users[0])).toBe(false);
    expect(markEmailVerified("nope")).toBe(false);
  });
});
