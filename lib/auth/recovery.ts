// "Forgot password" by email: request a link, then choose a new password with it.
//
// - The form always answers the same way, so it can't be used to find out which emails have accounts.
// - Links last 30 minutes, work once, and a newer request cancels older ones. Only a hash is stored.
// - Throttled per address and per email. Two-step sign-in is NOT reset: someone who only controls the mailbox
//   still can't sign in to an account that has an authenticator.
// - Resetting ends every session, clears the lockout and the "must change password" flag.

import { createHash, randomBytes } from "node:crypto";
import { appBaseUrl, escapeHtml, sendAccountEmail } from "./mail";
import { checkPassword, hashPassword } from "./password";
import { findUserByEmail, getAuthDb, mutateAuthDb, newId, normalizeEmail } from "./store";

export const RESET_MINUTES = 30;
const PER_EMAIL_MAX = 3, PER_EMAIL_WINDOW = 60 * 60_000;
const PER_IP_MAX = 8, PER_IP_WINDOW = 15 * 60_000;

const hits = new Map<string, number[]>();
function throttled(key: string, max: number, windowMs: number, now: number): boolean {
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) { hits.set(key, list); return true; }
  list.push(now); hits.set(key, list);
  return false;
}
/** Test seam. */
export const resetRecoveryThrottles = () => hits.clear();

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

export type Fail = { ok: false; error: string; code: string; status: number };

/** Always resolves to the same public answer. `sent` is for tests/logging only, never sent to the browser. */
export async function requestPasswordReset(emailRaw: string, ctx: { ip: string; now: number }): Promise<{ ok: true; sent: boolean } | Fail> {
  if (throttled(`ip:${ctx.ip}`, PER_IP_MAX, PER_IP_WINDOW, ctx.now)) {
    return { ok: false, status: 429, code: "throttled", error: "Too many requests. Try again in a few minutes." };
  }
  const email = normalizeEmail(String(emailRaw ?? ""));
  const user = email ? findUserByEmail(getAuthDb(), email) : undefined;
  if (!user || user.status !== "active" || throttled(`email:${email}`, PER_EMAIL_MAX, PER_EMAIL_WINDOW, ctx.now)) return { ok: true, sent: false };

  const base = appBaseUrl();
  const token = randomBytes(32).toString("base64url");
  mutateAuthDb((db) => {
    for (const r of db.resets) if (r.userId === user.id && r.usedAt == null) r.usedAt = ctx.now; // newer link wins
    db.resets.push({ id: newId("rst"), userId: user.id, tokenHash: hashToken(token), createdAt: ctx.now, expiresAt: ctx.now + RESET_MINUTES * 60_000, usedAt: null });
  });
  if (!base) {
    console.error("[auth] Password reset not emailed: set APP_BASE_URL (public address of this app).");
    return { ok: true, sent: false };
  }
  const link = `${base}/reset-password#token=${token}`;
  const sent = await sendAccountEmail(
    user.email,
    "Reset your Cluvex password",
    `<p>Hi ${escapeHtml(user.name)},</p><p>Someone asked to reset the password for this account. Choose a new one here (the link works once and expires in ${RESET_MINUTES} minutes):</p>` +
      `<p><a href="${link}">Choose a new password</a></p><p>If that wasn't you, ignore this email. Your password stays as it is.</p>`,
    link,
  );
  return { ok: true, sent };
}

export async function redeemPasswordReset(tokenRaw: string, next: string, now = Date.now()): Promise<{ ok: true } | Fail> {
  const bad: Fail = { ok: false, status: 400, code: "bad_link", error: "This link is invalid or has expired. Request a new one." };
  const token = String(tokenRaw ?? "");
  if (token.length < 20 || token.length > 200) return bad;
  const hash = hashToken(token);
  const live = getAuthDb().resets.find((r) => r.tokenHash === hash && r.usedAt == null && r.expiresAt > now);
  if (!live) return bad;
  const user = getAuthDb().users.find((u) => u.id === live.userId);
  if (!user || user.status !== "active") return bad;
  const weak = checkPassword(String(next ?? ""), [user.email.split("@")[0], user.name]);
  if (weak) return { ok: false, status: 400, code: "weak_password", error: weak };
  const passwordHash = await hashPassword(next);
  return mutateAuthDb((db) => {
    const r = db.resets.find((x) => x.id === live.id);
    const u = db.users.find((x) => x.id === live.userId);
    if (!r || r.usedAt != null || r.expiresAt <= now || !u || u.status !== "active") return bad; // raced with another use
    r.usedAt = now;
    u.passwordHash = passwordHash;
    u.mustChangePassword = false;
    u.codeFailedAttempts = 0;
    u.codeLockedUntil = null;
    for (const x of db.resets) if (x.userId === u.id && x.usedAt == null) x.usedAt = now;
    for (const s of db.sessions) if (s.userId === u.id && s.revokedAt == null) s.revokedAt = now;
    return { ok: true as const };
  });
}
