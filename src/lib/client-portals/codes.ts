// Client Portals — access codes (CP-3, CP-6, §9).
//
// Codes are generated with a CSPRNG, stored as `salt$sha256(salt + code)` for
// validation and AES-256-GCM encrypted for the agency reveal control. Weak
// patterns are rejected on generation and change. Brute-force protection lives
// on the portal record: 5 failures lock the gate for 15 minutes; a CAPTCHA
// challenge is required after 3 failures within one lockout window.

import { createHash, randomInt, timingSafeEqual } from "node:crypto";

export const DEFAULT_CODE_DIGITS = 6;
export const ALLOWED_CODE_DIGITS = [4, 6] as const;
export const MAX_CODE_ATTEMPTS = 5;
export const LOCKOUT_MINUTES = 15;
export const CAPTCHA_AFTER_FAILURES = 3;

/** Trivially guessable patterns — rejected on generation and change (CP-3). */
const WEAK_PATTERNS = [
  /^0+$/,
  /^(\d)\1+$/, // 000000, 111111 …
  /^0123456789$/,
  /^1234567890$/,
  /^123456?$/, // 123456 / 12345
  /^11111?1?$/, // 1111 / 11111 / 111111
  /^1234$/, // 1234 (the classic)
  /^(\d)\1{2,}$/, // 0000, 1111 …
];

/** A code is weak when it is all-identical digits or a straight ascending/descending run. */
export function isWeakCode(code: string): boolean {
  if (!/^\d{4,8}$/.test(code)) return true;
  if (WEAK_PATTERNS.some((re) => re.test(code))) return true;
  const digits = code.split("").map(Number);
  let asc = true;
  let desc = true;
  for (let i = 1; i < digits.length; i++) {
    if (digits[i] !== digits[i - 1] + 1) asc = false;
    if (digits[i] !== digits[i - 1] - 1) desc = false;
  }
  return asc || desc;
}

/** CSPRNG code of `digits` decimal digits, never a weak pattern (CP-3). */
export function generateCode(digits: number = DEFAULT_CODE_DIGITS): string {
  const n = Math.max(4, Math.min(8, Math.trunc(digits) || DEFAULT_CODE_DIGITS));
  for (let attempt = 0; attempt < 32; attempt++) {
    let code = "";
    for (let i = 0; i < n; i++) code += String(randomInt(0, 10));
    if (!isWeakCode(code)) return code;
  }
  // Astronomically unlikely fallback — still random, just not pattern-filtered.
  let code = "";
  for (let i = 0; i < n; i++) code += String(randomInt(0, 10));
  return code;
}

/** Stored form: "salt$sha256(salt + code)" — validation only (CP-4). */
export function hashCode(code: string): string {
  const salt = randomInt(0, 2 ** 31).toString(36);
  const digest = createHash("sha256").update(salt + code).digest("hex");
  return `${salt}$${digest}`;
}

export function verifyCode(stored: string, candidate: string): boolean {
  const [salt, digest] = stored.split("$");
  if (!salt || !digest) return false;
  const expected = Buffer.from(digest, "hex");
  const actual = Buffer.from(createHash("sha256").update(salt + candidate).digest("hex"), "hex");
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}

// ─── Brute-force protection (CP-6) ──────────────────────────────────────────

export interface LockState {
  codeFailedAttempts: number;
  codeLockedUntil: number | null;
}

export function isLocked(state: LockState, now: number): boolean {
  return state.codeLockedUntil != null && state.codeLockedUntil > now;
}

/** CAPTCHA is demanded once 3 failures accumulate in the current window. */
export function needsCaptcha(state: LockState): boolean {
  return state.codeFailedAttempts >= CAPTCHA_AFTER_FAILURES;
}

/** A wrong guess bumps the counter; the 5th failure locks the gate (CP-6). */
export function recordFailure(state: LockState, now: number): LockState {
  const attempts = state.codeFailedAttempts + 1;
  if (attempts >= MAX_CODE_ATTEMPTS) {
    return { codeFailedAttempts: 0, codeLockedUntil: now + LOCKOUT_MINUTES * 60_000 };
  }
  return { codeFailedAttempts: attempts, codeLockedUntil: null };
}

export function recordSuccess(): LockState {
  return { codeFailedAttempts: 0, codeLockedUntil: null };
}

/** Simple arithmetic CAPTCHA used after 3 failures (simulated challenge provider). */
export interface CaptchaChallenge {
  question: string;
  answer: number;
}

export function makeCaptcha(): CaptchaChallenge {
  const a = randomInt(2, 9);
  const b = randomInt(2, 9);
  return { question: `What is ${a} × ${b}?`, answer: a * b };
}
