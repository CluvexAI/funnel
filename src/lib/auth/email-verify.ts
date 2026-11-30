// Email verification for reseller and client accounts: we mail a 6-digit code, the person types it in.
//
// - Only a keyed hash of the code is stored. Codes last 15 minutes, allow 5 wrong tries and work once.
// - A newer code cancels older ones. Resending needs a 60 second gap and is capped at 5 per hour per account.
// - The code is sent to the address on the account, never to one supplied by the caller.

import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { sessionSecret } from "@/lib/security/secrets";
import { escapeHtml, sendAccountEmail } from "./mail";
import { getAuthDb, mutateAuthDb, newId } from "./store";

export const CODE_MINUTES = 15;
export const MAX_CODE_TRIES = 5;
export const RESEND_GAP_MS = 60_000;
const SENDS_PER_HOUR = 5;

export type Fail = { ok: false; error: string; code: string; status: number };

const hashCode = (userId: string, code: string): string =>
  createHmac("sha256", sessionSecret(["SESSION_SECRET", "AUTH_ENC_KEY", "TOKEN_ENC_KEY"])).update(`email-code-v1|${userId}|${code}`).digest("hex");

export async function sendVerificationCode(userId: string, now = Date.now()): Promise<{ ok: true; alreadyVerified?: boolean } | Fail> {
  const user = getAuthDb().users.find((u) => u.id === userId);
  if (!user || user.status !== "active") return { ok: false, status: 404, code: "no_user", error: "Account not found." };
  if (user.emailVerifiedAt !== null && user.emailVerifiedAt !== undefined) return { ok: true, alreadyVerified: true };

  const mine = getAuthDb().emailCodes.filter((c) => c.userId === user.id && c.purpose !== "login");
  const last = mine.reduce((m, c) => Math.max(m, c.createdAt), 0);
  if (now - last < RESEND_GAP_MS) {
    const wait = Math.ceil((RESEND_GAP_MS - (now - last)) / 1000);
    return { ok: false, status: 429, code: "too_soon", error: `Wait ${wait} seconds before asking for another code.` };
  }
  if (mine.filter((c) => now - c.createdAt < 3_600_000).length >= SENDS_PER_HOUR) {
    return { ok: false, status: 429, code: "throttled", error: "Too many codes requested. Try again in an hour." };
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  mutateAuthDb((db) => {
    for (const c of db.emailCodes) if (c.userId === user.id && c.purpose !== "login" && c.usedAt == null) c.usedAt = now; // newest code wins
    db.emailCodes.push({ id: newId("evc"), userId: user.id, email: user.email, codeHash: hashCode(user.id, code), createdAt: now, expiresAt: now + CODE_MINUTES * 60_000, attempts: 0, usedAt: null });
  });
  const sent = await sendAccountEmail(
    user.email,
    `${code} is your Cluvex verification code`,
    `<p>Hi ${escapeHtml(user.name)},</p><p>Your verification code is:</p>` +
      `<p style="font-size:28px;font-weight:700;letter-spacing:6px;font-family:monospace">${code}</p>` +
      `<p>It expires in ${CODE_MINUTES} minutes. If you didn't try to sign in to Cluvex, ignore this email.</p>`,
    `Verification code: ${code}`,
  );
  if (!sent) return { ok: false, status: 502, code: "send_failed", error: "We couldn't send the email. Try again shortly." };
  return { ok: true };
}

export function confirmVerificationCode(userId: string, codeRaw: string, now = Date.now()): { ok: true } | Fail {
  const bad: Fail = { ok: false, status: 400, code: "bad_code", error: "That code isn't right or has expired. Request a new one." };
  const code = String(codeRaw ?? "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(code)) return bad;
  return mutateAuthDb((db) => {
    const u = db.users.find((x) => x.id === userId);
    if (!u || u.status !== "active") return bad;
    if (u.emailVerifiedAt !== null && u.emailVerifiedAt !== undefined) return { ok: true as const };
    const live = db.emailCodes.filter((c) => c.userId === u.id && c.purpose !== "login" && c.usedAt == null && c.expiresAt > now && c.email === u.email).sort((a, b) => b.createdAt - a.createdAt)[0];
    if (!live) return bad;
    live.attempts += 1;
    if (live.attempts > MAX_CODE_TRIES) { live.usedAt = now; return bad; }
    const a = Buffer.from(live.codeHash), b = Buffer.from(hashCode(u.id, code));
    if (a.length !== b.length || !timingSafeEqual(a, b)) return bad;
    live.usedAt = now;
    u.emailVerifiedAt = now;
    return { ok: true as const };
  });
}

/** Admin override: mark an account verified (e.g. the mailbox is unreachable). */
export function markEmailVerified(userId: string, now = Date.now()): boolean {
  return mutateAuthDb((db) => {
    const u = db.users.find((x) => x.id === userId);
    if (!u) return false;
    u.emailVerifiedAt = now;
    for (const c of db.emailCodes) if (c.userId === u.id && c.purpose !== "login" && c.usedAt == null) c.usedAt = now;
    return true;
  });
}
