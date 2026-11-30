// Shared secret handling for encryption-at-rest and cookie signing.
//
// Rules:
//  * In production a missing secret THROWS — we never silently fall back to a key that is written in the
//    source code (anyone with a database dump could then decrypt every stored token and access code).
//  * Outside production (dev, vitest, e2e) a clearly-named dev key is allowed so the app runs unconfigured.
//  * LEGACY_DEV_* are the old built-in keys. They are accepted for DECRYPT ONLY so data written before the
//    real keys were configured stays readable until `npm run secrets:rotate` re-encrypts it.

import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

export const LEGACY_DEV_KEY_SECRET = "cluvex-dev-only-do-not-use-in-production";
export const LEGACY_DEV_SESSION_SECRET = "cluvex-dev-session-secret";

const ALGO = "aes-256-gcm";

function firstEnv(names: string[]): string | undefined {
  for (const n of names) {
    const v = process.env[n]?.trim();
    if (v) return v;
  }
  return undefined;
}

function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

/** Secret for signing cookies. Throws in production when none of `names` is set. */
export function sessionSecret(names: string[]): string {
  const v = firstEnv(names);
  if (v) return v;
  if (isProduction()) throw new Error(`Missing secret: set ${names.join(" or ")} (cookie signing).`);
  return LEGACY_DEV_SESSION_SECRET;
}

export interface Cipher {
  encrypt(plaintext: string): string;
  decrypt(payload: string): string;
  randomToken(bytes?: number): string;
}

/** AES-256-GCM envelope "iv:tag:ciphertext" (base64). `salt` keeps each domain's key distinct. */
export function makeCipher(salt: string, envNames: string[]): Cipher {
  // scrypt is deliberately slow; the same secret always gives the same key, so derive it once per secret.
  const derived = new Map<string, Buffer>();
  const derive = (secret: string): Buffer => {
    let k = derived.get(secret);
    if (!k) { k = scryptSync(secret, salt, 32); derived.set(secret, k); }
    return k;
  };

  function currentKey(): Buffer {
    const v = firstEnv(envNames);
    if (v) return derive(v);
    if (isProduction()) throw new Error(`Missing secret: set ${envNames.join(" or ")} (encryption at rest).`);
    return derive(LEGACY_DEV_KEY_SECRET);
  }

  function open(payload: string, key: Buffer): string {
    const [ivB64, tagB64, ctB64] = payload.split(":");
    if (!ivB64 || !tagB64 || !ctB64) throw new Error("Malformed encrypted payload");
    const d = createDecipheriv(ALGO, key, Buffer.from(ivB64, "base64"));
    d.setAuthTag(Buffer.from(tagB64, "base64"));
    return Buffer.concat([d.update(Buffer.from(ctB64, "base64")), d.final()]).toString("utf8");
  }

  return {
    encrypt(plaintext) {
      const iv = randomBytes(12);
      const c = createCipheriv(ALGO, currentKey(), iv);
      const ct = Buffer.concat([c.update(plaintext, "utf8"), c.final()]);
      return `${iv.toString("base64")}:${c.getAuthTag().toString("base64")}:${ct.toString("base64")}`;
    },
    decrypt(payload) {
      try {
        return open(payload, currentKey());
      } catch (e) {
        // Data written before real keys existed: readable with the legacy dev key (never writable).
        if (firstEnv(envNames)) {
          try { return open(payload, derive(LEGACY_DEV_KEY_SECRET)); } catch { /* fall through */ }
        }
        throw e;
      }
    },
    randomToken(bytes = 32) {
      return randomBytes(bytes).toString("base64url");
    },
  };
}
