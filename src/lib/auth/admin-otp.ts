// Two-step admin sign-in by email: after the password is accepted, a 6-digit code is emailed to the admin, and the session opens only
// once that code is entered (step "email-code", token purpose "email-mfa"). Admins with an authenticator use it instead.
//
// Rules (as the reseller sign-in codes): 10 minute life, single use, 5 wrong guesses per code, 60 s between codes, 5 codes per hour, a new
// code cancels the old one. Only an HMAC of the code is stored. Wrong codes also count toward the account lock-out, like a wrong password.
// Turn it off with ADMIN_EMAIL_OTP=off (server access only). Server only.

import { randomInt, timingSafeEqual } from "node:crypto";
import { isLocked, recordFailure, recordSuccess } from "@/lib/client-portals/codes";
import { emailConfigured, escapeHtml, sendAccountEmail } from "./mail";
import { hashOtp, OTP_MAX_TRIES, OTP_MINUTES, OTP_PER_HOUR, OTP_RESEND_GAP_MS } from "./otp-rules";
import { adminEmailCodeOn } from "./policy";
import { openSession, toPublic, type LoginCtx, type LoginOutcome } from "./service";
import { parseToken, serializeToken } from "./session";
import { getAuthDb, mutateAuthDb, newId, type AuthUser } from "./store";

export { adminEmailCodeOn };
/** How long the admin has to enter the code (the code's own life). */
export const ADMIN_CODE_MINUTES = OTP_MINUTES;

type Fail = { ok: false; error: string; code: string; status: number; retryInMs?: number };
const fail = (status: number, code: string, error: string, retryInMs?: number): Fail => ({ ok: false, status, code, error, ...(retryInMs !== undefined ? { retryInMs } : {}) });
const EXPIRED = fail(401, "mfa_expired", "That sign-in expired. Start again.");
const PURPOSE = "admin-login" as const;

/** "admin@example.com" -> "ad***@example.com". */
export function maskEmail(email: string): string {
  const [name, domain] = email.split("@");
  if (!domain) return "your email";
  return `${name.slice(0, Math.min(2, name.length))}***@${domain}`;
}

/** Emails a new code to the admin. Fails when codes are being asked for too often, or (in production) when no email could be sent. */
/** `reuse`: when a code went out under a minute ago and is still good, keep it instead of failing (signing in twice in a row). */
export async function sendAdminCode(user: Pick<AuthUser, "id" | "email" | "name">, now: number, reuse = true): Promise<{ ok: true } | Fail> {
  const mine = getAuthDb().emailCodes.filter((c) => c.userId === user.id && c.purpose === PURPOSE);
  const last = mine.reduce((m, c) => Math.max(m, c.createdAt), 0);
  const live = mine.some((c) => c.usedAt == null && c.expiresAt > now);
  if (now - last < OTP_RESEND_GAP_MS) {
    // A code sent moments ago is still good: signing in again within the minute reuses it rather than failing.
    if (live && reuse) return { ok: true };
    const wait = Math.ceil((OTP_RESEND_GAP_MS - (now - last)) / 1000);
    return fail(429, "throttled", `Wait ${wait}s before asking for another code.`, wait * 1000);
  }
  if (mine.filter((c) => now - c.createdAt < 3_600_000).length >= OTP_PER_HOUR) return fail(429, "throttled", "Too many codes asked for. Try again in an hour.", 3_600_000);

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  mutateAuthDb((db) => {
    for (const c of db.emailCodes) if (c.userId === user.id && c.purpose === PURPOSE && c.usedAt == null) c.usedAt = now;
    db.emailCodes.push({ id: newId("otp"), userId: user.id, email: user.email, codeHash: hashOtp(user.id, code), createdAt: now, expiresAt: now + OTP_MINUTES * 60_000, attempts: 0, usedAt: null, purpose: PURPOSE });
  });
  const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
  const sent = await sendAccountEmail(
    user.email,
    `${spaced} is your Cluvex admin sign-in code`,
    `<p>Hi ${escapeHtml(user.name)},</p><p>Your admin sign-in code is:</p>` +
      `<p style="font-size:28px;font-weight:700;letter-spacing:6px;font-family:monospace">${spaced}</p>` +
      `<p>It works once and expires in ${OTP_MINUTES} minutes. If you didn't just sign in with your password, change it now.</p>`,
    `Admin sign-in code: ${spaced}`,
  ).catch(() => false);
  // Outside production with no email set up, the code is printed to the server log (lib/auth/mail.ts), so local sign-in still works.
  if (!sent && (process.env.NODE_ENV === "production" || emailConfigured())) {
    return fail(503, "email_failed", "The sign-in code email could not be sent. Check the email settings (SMTP) on the server, or set ADMIN_EMAIL_OTP=off there to sign in with the password only.");
  }
  return { ok: true };
}

/** Second step: the emailed code. Opens the session. */
export function verifyAdminCode(input: { mfaToken: string; code: string }, ctx: LoginCtx): LoginOutcome {
  const token = parseToken(input.mfaToken, "email-mfa", ctx.now);
  if (!token) return EXPIRED;
  const code = String(input.code ?? "").replace(/\s+/g, "");
  return mutateAuthDb((db) => {
    const u = db.users.find((x) => x.id === token.uid);
    if (!u || u.kind !== "admin" || u.status !== "active" || !adminEmailCodeOn()) return EXPIRED;
    if (isLocked(u, ctx.now)) return fail(429, "locked", "Too many attempts. This account is locked for 15 minutes.", Math.max(0, (u.codeLockedUntil ?? ctx.now) - ctx.now));
    const bad = (): LoginOutcome => {
      const next = recordFailure(u, ctx.now);
      u.codeFailedAttempts = next.codeFailedAttempts;
      u.codeLockedUntil = next.codeLockedUntil;
      return next.codeLockedUntil != null ? fail(429, "locked", "Too many attempts. This account is locked for 15 minutes.", Math.max(0, next.codeLockedUntil - ctx.now)) : fail(401, "bad_code", "That code isn't right or has expired. Request a new one.");
    };
    if (!/^\d{6}$/.test(code)) return bad();
    const live = db.emailCodes.filter((c) => c.userId === u.id && c.purpose === PURPOSE && c.usedAt == null && c.expiresAt > ctx.now).sort((a, b) => b.createdAt - a.createdAt)[0];
    if (!live) return bad();
    live.attempts += 1;
    const a = Buffer.from(live.codeHash), b = Buffer.from(hashOtp(u.id, code));
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      if (live.attempts >= OTP_MAX_TRIES) live.usedAt = ctx.now; // the 5th wrong guess kills the code
      return bad();
    }
    live.usedAt = ctx.now;
    Object.assign(u, recordSuccess());
    const session = openSession(db, u, { ip: ctx.ip, userAgent: ctx.userAgent, now: ctx.now, remember: !!ctx.remember });
    return { ok: true as const, step: "done" as const, session, user: toPublic(u) };
  });
}

/** "Send a new code" on the code screen. Needs the token from the password step, so only someone who knew the password can ask. */
export async function resendAdminCode(mfaToken: string, now: number): Promise<{ ok: true; mfaToken: string; sentTo: string } | Fail> {
  const token = parseToken(mfaToken, "email-mfa", now);
  if (!token) return EXPIRED;
  const u = getAuthDb().users.find((x) => x.id === token.uid);
  if (!u || u.kind !== "admin" || u.status !== "active" || !adminEmailCodeOn()) return EXPIRED;
  if (isLocked(u, now)) return fail(429, "locked", "Too many attempts. This account is locked for 15 minutes.");
  const sent = await sendAdminCode(u, now, false);
  if (!sent.ok) return sent;
  return { ok: true, mfaToken: serializeToken({ p: "email-mfa", uid: u.id, exp: now + ADMIN_CODE_MINUTES * 60_000 }), sentTo: maskEmail(u.email) };
}
