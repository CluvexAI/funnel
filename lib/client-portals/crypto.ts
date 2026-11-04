// Client Portals — encryption at rest (AES-256-GCM envelope with a key derived from
// PORTAL_ENC_KEY / TOKEN_ENC_KEY). Plaintext access codes and provider tokens never
// touch the disk or the logs (CP-4, §9).

import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

const ALGO = "aes-256-gcm";

function key(): Buffer {
  const secret = process.env.PORTAL_ENC_KEY || process.env.TOKEN_ENC_KEY;
  if (secret) return scryptSync(secret, "cluvex-portal-secrets-v1", 32);
  // Deterministic dev key so the demo works without configuration. Production must set
  // PORTAL_ENC_KEY; the README calls this out explicitly.
  return scryptSync("cluvex-dev-only-do-not-use-in-production", "cluvex-portal-secrets-v1", 32);
}

/** Returns "iv:tag:ciphertext", all base64. */
export function encrypt(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGO, key(), iv);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64")}:${tag.toString("base64")}:${ct.toString("base64")}`;
}

export function decrypt(payload: string): string {
  const [ivB64, tagB64, ctB64] = payload.split(":");
  if (!ivB64 || !tagB64 || !ctB64) throw new Error("Malformed encrypted payload");
  const decipher = createDecipheriv(ALGO, key(), Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(ctB64, "base64")), decipher.final()]).toString("utf8");
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}
