// Re-encrypts every value in InsForge `app_documents` that was encrypted with the old built-in dev key
// (OAuth tokens, portal access codes, WhatsApp/domain/publisher credentials) under the real keys from
// .env.local, then you can stop trusting the dev key.
//
//   npm run secrets:rotate            # dry run: reports what WOULD change, writes nothing
//   npm run secrets:rotate -- --apply # backs up, then writes
//
// STOP the app first (dev server / production instance). It keeps a live copy of these documents in memory
// and writes it back on the next change, which would undo the rotation.

import { createDecipheriv, createCipheriv, randomBytes, scryptSync } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { LEGACY_DEV_KEY_SECRET } from "../src/lib/security/secrets";

const DOMAINS = [
  { salt: "cluvex-fb-token-v1", env: ["TOKEN_ENC_KEY"] },
  { salt: "cluvex-google-token-v1", env: ["TOKEN_ENC_KEY"] },
  { salt: "cluvex-portal-secrets-v1", env: ["PORTAL_ENC_KEY", "TOKEN_ENC_KEY"] },
];
// iv(12B)=16 b64 chars, tag(16B)=24 b64 chars, then ciphertext.
const ENVELOPE = /^[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+={0,2}$/;

function newSecret(names: string[]): string {
  for (const n of names) if (process.env[n]?.trim()) return process.env[n]!.trim();
  throw new Error(`Set ${names.join(" or ")} in .env.local before rotating.`);
}

function open(payload: string, key: Buffer): string | null {
  try {
    const [iv, tag, ct] = payload.split(":");
    const d = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(ct, "base64")), d.final()]).toString("utf8");
  } catch { return null; }
}

function seal(plain: string, key: Buffer): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `${iv.toString("base64")}:${c.getAuthTag().toString("base64")}:${ct.toString("base64")}`;
}

const legacy = DOMAINS.map((d) => ({ ...d, old: scryptSync(LEGACY_DEV_KEY_SECRET, d.salt, 32), next: scryptSync(newSecret(d.env), d.salt, 32) }));

function walk(node: unknown, onHit: () => void): unknown {
  if (typeof node === "string") {
    if (!ENVELOPE.test(node)) return node;
    for (const d of legacy) {
      const plain = open(node, d.old);
      if (plain !== null) { onHit(); return seal(plain, d.next); }
    }
    return node;
  }
  if (Array.isArray(node)) return node.map((v) => walk(v, onHit));
  if (node && typeof node === "object") {
    return Object.fromEntries(Object.entries(node as Record<string, unknown>).map(([k, v]) => [k, walk(v, onHit)]));
  }
  return node;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const url = process.env.INSFORGE_URL, apiKey = process.env.INSFORGE_API_KEY;
  if (!url || !apiKey) throw new Error("INSFORGE_URL / INSFORGE_API_KEY missing (run via npm so .env.local is loaded).");
  // Dynamic import: the SDK is ESM-only and cannot be require()d when tsx runs this file as CommonJS.
  const { createAdminClient } = await import("@insforge/sdk");
  const db = createAdminClient({ baseUrl: url, apiKey }).database;
  const { data, error } = await db.from("app_documents").select("key,doc");
  if (error) throw new Error(error.message ?? String(error));
  const rows = (data ?? []) as { key: string; doc: unknown }[];

  const changed: { key: string; doc: unknown; count: number }[] = [];
  for (const row of rows) {
    let count = 0;
    const doc = walk(row.doc, () => { count++; });
    console.log(`${count ? "•" : " "} ${row.key}: ${count} value(s) encrypted with the dev key`);
    if (count) changed.push({ key: row.key, doc, count });
  }
  if (!changed.length) { console.log("Nothing to rotate."); return; }
  if (!apply) { console.log("\nDry run — nothing written. Re-run with --apply (app stopped)."); return; }

  const dir = path.join(process.cwd(), ".data", "secret-rotation-backups");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `app_documents-${Date.now()}.json`);
  writeFileSync(file, JSON.stringify(rows), { mode: 0o600 });
  console.log(`Backup of all rows: ${file} (contains old ciphertext — delete once verified)`);

  for (const c of changed) {
    const { error: e } = await db.from("app_documents").update({ doc: c.doc, updated_at: new Date().toISOString() }).eq("key", c.key);
    if (e) throw new Error(`Update failed for ${c.key}: ${e.message ?? e}`);
    console.log(`Rotated ${c.key} (${c.count})`);
  }
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
