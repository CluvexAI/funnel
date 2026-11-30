// TOTP (RFC 6238, HMAC-SHA1, 6 digits, 30 s) with RFC 4648 base32 secrets, plus single-use recovery codes.
// Compatible with Google Authenticator, Authy, 1Password, etc. No dependency.

import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;

export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) throw new Error("Invalid base32");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

/** 160-bit random secret, base32 (what the authenticator app stores). */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function hotp(secretBase32: string, counter: number, digits = TOTP_DIGITS): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac("sha1", base32Decode(secretBase32)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const bin = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(bin % 10 ** digits).padStart(digits, "0");
}

export const stepAt = (nowMs: number) => Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);

export function totpAt(secretBase32: string, nowMs: number): string {
  return hotp(secretBase32, stepAt(nowMs));
}

const safeEq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Accepts the current code and one step either side (clock drift). Returns the matched step, or null.
 * Pass the last accepted step as `afterStep` so a code can never be used twice (replay protection).
 */
export function verifyTotp(secretBase32: string, code: string, nowMs: number, afterStep = -1, window = 1): number | null {
  const clean = String(code ?? "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(clean)) return null;
  const now = stepAt(nowMs);
  let matched: number | null = null;
  // Check every step (no early exit) so timing doesn't reveal which one matched.
  for (let s = now - window; s <= now + window; s++) {
    if (safeEq(hotp(secretBase32, s), clean) && s > afterStep && matched === null) matched = s;
  }
  return matched;
}

/** otpauth:// URI that authenticator apps read from a QR code (or accept pasted). */
export function otpauthUri(secretBase32: string, account: string, issuer = "Cluvex"): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_STEP_SECONDS}`;
}

// ─── Recovery codes ─────────────────────────────────────────────────────────

const RC_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

export function generateRecoveryCodes(count = 8): string[] {
  return Array.from({ length: count }, () => {
    let c = "";
    for (let i = 0; i < 10; i++) c += RC_ALPHABET[randomInt(0, RC_ALPHABET.length)];
    return `${c.slice(0, 5)}-${c.slice(5)}`;
  });
}

const normalizeRecovery = (c: string) => c.toLowerCase().replace(/[^a-z0-9]/g, "");
export const hashRecoveryCode = (c: string) => createHash("sha256").update(normalizeRecovery(c)).digest("hex");

/** Index of the stored hash matching `code`, or -1. The caller removes it (single use). */
export function matchRecoveryCode(hashes: string[], code: string): number {
  const want = hashRecoveryCode(code);
  let found = -1;
  hashes.forEach((h, i) => { if (safeEq(h, want) && found < 0) found = i; });
  return found;
}
