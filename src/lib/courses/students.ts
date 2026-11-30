// Student accounts (LMS mode) — password hashing, session tokens, throttling. Server-only helpers, no I/O.

import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 200;
export const SESSION_DAYS = 30;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** "" when the password is acceptable, otherwise what to tell the person. */
export function checkPassword(p: unknown): string {
  if (typeof p !== "string" || p.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters for the password.`;
  if (p.length > MAX_PASSWORD) return "That password is too long.";
  return "";
}

export const normalizeEmail = (e: string) => e.trim().toLowerCase();

// scrypt with a random per-password salt; stored as "scrypt$<salt hex>$<hash hex>".
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("hex")}$${scryptSync(password, salt, 64).toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltHex, hashHex] = stored.split("$");
  // Exactly the shape hashPassword writes (16-byte salt, 64-byte hash). Anything else — including text that
  // decodes to zero bytes — is rejected, never "matched".
  if (scheme !== "scrypt" || !/^[0-9a-f]{32}$/.test(saltHex ?? "") || !/^[0-9a-f]{128}$/.test(hashHex ?? "")) return false;
  try {
    const want = Buffer.from(hashHex, "hex");
    const got = scryptSync(password, Buffer.from(saltHex, "hex"), 64);
    return timingSafeEqual(want, got);
  } catch { return false; }
}

// Checked when the email is unknown, so "no such account" costs as much time as "wrong password".
const DUMMY = hashPassword(randomBytes(12).toString("hex"));
export const burnPasswordCheck = (password: string) => { verifyPassword(password, DUMMY); };

export const newSessionToken = () => randomBytes(32).toString("base64url");
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

/** Easy to read out loud, no look-alike characters. */
export function generatePassword(length = 12): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

export const sessionCookieName = (academyId: string) => `cx_stu_${academyId.replace(/[^a-zA-Z0-9_]/g, "")}`;

// ─── Throttling (in memory: it resets on restart, which is fine for slowing down guessing) ───

export interface Limiter {
  /** Seconds the caller must wait, or 0 if it may go ahead. */
  wait(key: string, now?: number): number;
  /** Record one attempt. */
  hit(key: string, now?: number): void;
  reset(key: string): void;
}

export function makeLimiter(max: number, windowMs: number): Limiter {
  const hits = new Map<string, number[]>();
  const live = (key: string, now: number) => {
    const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (list.length) hits.set(key, list); else hits.delete(key);
    return list;
  };
  return {
    wait(key, now = Date.now()) {
      const list = live(key, now);
      return list.length >= max ? Math.max(1, Math.ceil((list[0] + windowMs - now) / 1000)) : 0;
    },
    hit(key, now = Date.now()) {
      const list = live(key, now);
      list.push(now);
      hits.set(key, list);
      if (hits.size > 5000) hits.delete(hits.keys().next().value as string);
    },
    reset(key) { hits.delete(key); },
  };
}

/** 5 wrong passwords per account, and 30 per address, then a 15-minute pause. */
export const loginByAccount = makeLimiter(5, 15 * 60_000);
export const loginByAddress = makeLimiter(30, 15 * 60_000);
/** New accounts per address per hour. */
export const signupByAddress = makeLimiter(10, 60 * 60_000);
