// Password hashing for admin / reseller / client accounts. Node's built-in scrypt, no dependency.
// Stored as "scrypt$N$r$p$<salt hex>$<hash hex>" so the cost can be raised later and old hashes still verify
// (see `needsRehash`).

import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";

export const MIN_PASSWORD = 10;
export const MAX_PASSWORD = 200;

const COST = { N: 2 ** 15, r: 8, p: 1 };
const KEYLEN = 64;

function scrypt(password: string, salt: Buffer, o: ScryptOptions & { N: number; r: number; p: number }): Promise<Buffer> {
  // scrypt needs ~128 * N * r bytes; give it headroom over the 32 MiB default limit.
  const maxmem = 256 * o.N * o.r;
  return new Promise((resolve, reject) =>
    scryptCb(password.normalize("NFKC"), salt, KEYLEN, { ...o, maxmem }, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, COST);
  return `scrypt$${COST.N}$${COST.r}$${COST.p}$${salt.toString("hex")}$${key.toString("hex")}`;
}

interface Parsed { N: number; r: number; p: number; salt: Buffer; hash: Buffer }

function parse(stored: string): Parsed | null {
  const [scheme, n, r, p, saltHex, hashHex] = stored.split("$");
  if (scheme !== "scrypt" || !/^[0-9a-f]{32}$/.test(saltHex ?? "") || !/^[0-9a-f]{128}$/.test(hashHex ?? "")) return null;
  const N = Number(n), R = Number(r), P = Number(p);
  // Bound the parameters so a tampered record can't make the server burn unbounded memory/CPU.
  if (!Number.isInteger(Math.log2(N)) || N < 2 ** 14 || N > 2 ** 17 || R < 1 || R > 16 || P < 1 || P > 4) return null;
  return { N, r: R, p: P, salt: Buffer.from(saltHex, "hex"), hash: Buffer.from(hashHex, "hex") };
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parse(stored);
  if (!parsed) return false;
  try {
    const got = await scrypt(password, parsed.salt, parsed);
    return got.length === parsed.hash.length && timingSafeEqual(got, parsed.hash);
  } catch {
    return false;
  }
}

/** True when the stored hash uses weaker parameters than the current cost (rehash after a successful login). */
export function needsRehash(stored: string): boolean {
  const parsed = parse(stored);
  return !parsed || parsed.N < COST.N || parsed.r < COST.r || parsed.p < COST.p;
}

// Verified when the account does not exist, so "no such user" costs as much time as "wrong password".
let dummy: Promise<string> | null = null;
export async function burnPasswordCheck(password: string): Promise<void> {
  dummy ??= hashPassword(randomBytes(12).toString("hex"));
  await verifyPassword(password, await dummy);
}

const COMMON = new Set(["password", "passw0rd", "qwertyuiop", "1234567890", "0123456789", "letmein123", "welcome123", "admin12345", "iloveyou12", "changeme123"]);

/** "" when the password is acceptable, otherwise what to tell the person. */
export function checkPassword(p: unknown, context: string[] = []): string {
  if (typeof p !== "string" || p.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters for the password.`;
  if (p.length > MAX_PASSWORD) return "That password is too long.";
  const lower = p.toLowerCase();
  if (COMMON.has(lower) || /^(.)\1+$/.test(p)) return "That password is too easy to guess.";
  if (context.some((c) => c.length >= 4 && lower.includes(c.toLowerCase()))) return "Don't put your name or email in the password.";
  if (new Set(p).size < 5) return "Use a password with more variety.";
  return "";
}

/** Easy to read out loud, no look-alike characters. Used for temporary passwords an admin hands out. */
export function generatePassword(length = 14): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}
