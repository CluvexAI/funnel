// Sign in with email + a one-time 6-digit code (reseller accounts).
//
// Rules: 10 minute life, single use, 5 wrong guesses per code, 60 s between codes, 5 codes per email per hour, a new code
// cancels the old one. Only an HMAC of the code (with the account id) is stored. The request always answers the same
// way and returns at once whether or not an email was sent, so it can't be used to find out which emails have accounts.
// A correct code proves the mailbox, so the email counts as verified. Admins never use codes.

import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { isLocked } from "@/lib/client-portals/codes";
import { sessionSecret } from "@/lib/security/secrets";
import { escapeHtml, sendAccountEmail } from "./mail";
import { canSignInWithCode } from "./policy";
import { provisionFromResellerRecord, syncLoginFromResellerRecord } from "./provision";
import { ipHit, ipWait, openSession, toPublic, type LoginOutcome } from "./service";
import { MFA_TOKEN_MINUTES, serializeToken } from "./session";
import { EMAIL_RE, findUserByEmail, getAuthDb, mutateAuthDb, newId, normalizeEmail } from "./store";

export const OTP_MINUTES = 10;
export const OTP_MAX_TRIES = 5;
export const OTP_RESEND_GAP_MS = 60_000;
export const OTP_PER_HOUR = 5;

export const hashOtp = (userId: string, code: string): string =>
  createHmac("sha256", sessionSecret(["SESSION_SECRET", "AUTH_ENC_KEY", "TOKEN_ENC_KEY"])).update(`signin-code-v1|${userId}|${code}`).digest("hex");

export interface OtpCtx { ip: string; userAgent?: string; now: number; remember?: boolean }
type Fail = { ok: false; error: string; code: string; status: number; retryInMs?: number };

/**
 * Always `ok` unless this address is being throttled. `delivery` resolves when the email is handed over (tests await it);
 * the HTTP route does not, which keeps the response time the same for every address.
 */
export function requestSignInCode(emailRaw: string, ctx: OtpCtx): { ok: true; delivery: Promise<boolean> } | Fail {
  const wait = ipWait(ctx.ip, ctx.now);
  if (wait) return { ok: false, status: 429, code: "throttled", error: `Too many attempts from this address. Try again in ${wait}s.`, retryInMs: wait * 1000 };
  ipHit(ctx.ip, ctx.now);

  const none = { ok: true as const, delivery: Promise.resolve(false) };
  const email = normalizeEmail(String(emailRaw ?? ""));
  if (!EMAIL_RE.test(email)) return none;
  // An approved reseller record with no login yet gets one now; the code below proves the mailbox.
  const existing = findUserByEmail(getAuthDb(), email);
  const user = existing ? syncLoginFromResellerRecord(existing, ctx.now) : provisionFromResellerRecord(email, ctx.now);
  if (!user || !canSignInWithCode(user)) {
    // Server log only (never sent to the browser, which must not learn which emails have accounts).
    if (process.env.NODE_ENV !== "production") console.warn(`[auth] No sign-in code sent to ${email}: ${!user ? "no reseller account or approved reseller record with this email" : user.kind === "admin" ? "this is an admin account (admins sign in with password)" : "account is suspended or not a reseller"}.`);
    return none;
  }

  const mine = getAuthDb().emailCodes.filter((c) => c.userId === user.id && c.purpose === "login");
  if (ctx.now - mine.reduce((m, c) => Math.max(m, c.createdAt), 0) < OTP_RESEND_GAP_MS) return none;
  if (mine.filter((c) => ctx.now - c.createdAt < 3_600_000).length >= OTP_PER_HOUR) return none;

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  mutateAuthDb((db) => {
    for (const c of db.emailCodes) if (c.userId === user.id && c.purpose === "login" && c.usedAt == null) c.usedAt = ctx.now;
    db.emailCodes.push({ id: newId("otp"), userId: user.id, email: user.email, codeHash: hashOtp(user.id, code), createdAt: ctx.now, expiresAt: ctx.now + OTP_MINUTES * 60_000, attempts: 0, usedAt: null, purpose: "login" });
  });
  const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
  const delivery = sendAccountEmail(
    user.email,
    `${spaced} is your Cluvex sign-in code`,
    `<p>Hi ${escapeHtml(user.name)},</p><p>Your sign-in code is:</p>` +
      `<p style="font-size:28px;font-weight:700;letter-spacing:6px;font-family:monospace">${spaced}</p>` +
      `<p>It works once and expires in ${OTP_MINUTES} minutes. If you didn't try to sign in, ignore this email.</p>`,
    `Sign-in code: ${spaced}`,
  ).catch(() => false);
  return { ok: true, delivery };
}

const BAD: Fail = { ok: false, status: 401, code: "bad_code", error: "That code isn't right or has expired. Request a new one." };

export function verifySignInCode(emailRaw: string, codeRaw: string, ctx: OtpCtx): LoginOutcome {
  const wait = ipWait(ctx.ip, ctx.now);
  if (wait) return { ok: false, status: 429, code: "throttled", error: `Too many attempts from this address. Try again in ${wait}s.`, retryInMs: wait * 1000 };
  ipHit(ctx.ip, ctx.now);

  const code = String(codeRaw ?? "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(code)) return BAD;
  const found = findUserByEmail(getAuthDb(), String(emailRaw ?? ""));
  if (!found || !canSignInWithCode(found) || isLocked(found, ctx.now)) return BAD;

  return mutateAuthDb((db) => {
    const u = db.users.find((x) => x.id === found.id);
    if (!u || !canSignInWithCode(u)) return BAD;
    const live = db.emailCodes.filter((c) => c.userId === u.id && c.purpose === "login" && c.usedAt == null && c.expiresAt > ctx.now).sort((a, b) => b.createdAt - a.createdAt)[0];
    if (!live) return BAD;
    live.attempts += 1;
    if (live.attempts > OTP_MAX_TRIES) { live.usedAt = ctx.now; return BAD; }
    const a = Buffer.from(live.codeHash), b = Buffer.from(hashOtp(u.id, code));
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      if (live.attempts >= OTP_MAX_TRIES) live.usedAt = ctx.now; // the 5th wrong guess kills the code
      return BAD;
    }
    live.usedAt = ctx.now;
    if (u.emailVerifiedAt == null) u.emailVerifiedAt = ctx.now; // the code proved the mailbox
    if (u.totp?.enabled) return { ok: true as const, step: "mfa" as const, mfaToken: serializeToken({ p: "mfa", uid: u.id, exp: ctx.now + MFA_TOKEN_MINUTES * 60_000 }) };
    const session = openSession(db, u, { ip: ctx.ip, userAgent: ctx.userAgent ?? "", now: ctx.now, remember: !!ctx.remember });
    return { ok: true as const, step: "done" as const, session, user: toPublic(u) };
  });
}
