// Private, encrypted store for sensitive documents (KYC: PAN card, cancelled cheque, agreements). Separate from the
// public media in lib/uploads, which is served from public, cacheable /api/uploads URLs.
//
//  * Encrypted before it leaves the server: every file gets its own random AES-256-GCM key; that key is wrapped
//    with the master key (FILES_ENC_KEY / TOKEN_ENC_KEY, fail-closed in production) and kept in the registry. The
//    storage bucket only ever holds ciphertext, so a leaked bucket or database dump alone reveals nothing.
//  * Bound to its record: the file id, kind and owner are part of the authentication data, so a swapped or
//    re-labelled blob fails to decrypt.
//  * Never public: bytes are only handed out through /api/private-files/<id> with a short-lived, single-use,
//    user-bound link AND a signed-in session. There is deliberately no "aadhaar" kind (see FILE_KINDS).
//  * Time-boxed: each file has a retention date; the cron purges it (crypto-shredding: key wiped, object removed).
//  * Audited: uploads, link creation, downloads, deletes are logged.

import { createAdminClient } from "@insforge/sdk";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { docIO } from "@/lib/insforge/doc-store";
import { makeCipher, sessionSecret } from "@/lib/security/secrets";

/**
 * What may be stored. Aadhaar cards / numbers are intentionally NOT a kind: see the legal note in
 * docs/kyc-and-aadhaar.md. Identity is established with PAN + a verified bank account instead.
 */
export const FILE_KINDS = ["pan_card", "bank_proof", "gst_certificate", "agreement", "business_document"] as const;
export type FileKind = (typeof FILE_KINDS)[number];

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const DEFAULT_RETENTION_DAYS = Number(process.env.PRIVATE_FILE_RETENTION_DAYS) > 0 ? Number(process.env.PRIVATE_FILE_RETENTION_DAYS) : 365;
export const LINK_DEFAULT_SECONDS = 60;
export const LINK_MAX_SECONDS = 300;

/** Allowed content types with the leading bytes a real file of that type starts with (the browser's label is not trusted). */
const SIGNATURES: Record<string, (b: Buffer) => boolean> = {
  "application/pdf": (b) => b.subarray(0, 5).toString("latin1") === "%PDF-",
  "image/jpeg": (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  "image/png": (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  "image/webp": (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP",
};
const EXT_FOR: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Filenames that signal an Aadhaar document. A cheap guard, not a detector: the real control is the missing kind + the policy. */
const AADHAAR_HINT = /aadh?a+r|uidai|\buid\b|eaadhaar/i;

export interface PrivateFileRecord {
  id: string;
  ownerKind: "reseller" | "admin" | "system";
  ownerId: string;
  kind: FileKind;
  /** Original file name, sanitised for display only. */
  name: string;
  mime: string;
  size: number;
  sha256: string;
  iv: string;
  tag: string;
  /** Data key encrypted with the master key; emptied when the file is shredded. */
  wrappedKey: string;
  backend: "insforge" | "disk";
  createdAt: number;
  retainUntil: number;
  deletedAt: number | null;
  uploadedBy: string | null;
}

interface Registry { version: 1; files: PrivateFileRecord[] }
interface AuditLog { version: 1; entries: AuditEntry[] }
export interface AuditEntry { at: number; fileId: string; action: "upload" | "link" | "download" | "delete" | "purge" | "denied"; actor: string; detail?: string }

const registryIo = docIO("private-files", "PRIVATE_FILES_REGISTRY_PATH", "private-files-registry.json");
const auditIo = docIO("private-file-audit", "PRIVATE_FILES_AUDIT_PATH", "private-file-audit.json");
const wrap = makeCipher("cluvex-private-files-v1", ["FILES_ENC_KEY", "TOKEN_ENC_KEY"]);

const BUCKET = () => process.env.PRIVATE_FILES_BUCKET?.trim() || "private-files";
const remote = (): boolean => !!(process.env.INSFORGE_URL && process.env.INSFORGE_API_KEY) && process.env.FILES_BACKEND !== "local" && !process.env.VITEST && process.env.NODE_ENV !== "test";
const diskDir = (): string => process.env.PRIVATE_FILES_DIR || path.join(/*turbopackIgnore: true*/ process.cwd(), ".data", "private-files");
const admin = () => createAdminClient({ baseUrl: process.env.INSFORGE_URL!, apiKey: process.env.INSFORGE_API_KEY! });

let bucketReady: Promise<void> | null = null;
function ensureBucket(): Promise<void> {
  bucketReady ??= (async () => {
    const res = await fetch(`${process.env.INSFORGE_URL!.replace(/\/+$/, "")}/api/storage/buckets`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.INSFORGE_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ bucketName: BUCKET(), isPublic: false }),
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    if (!res.ok && res.status !== 409 && !/exist/i.test(text)) throw new Error(`Could not create the private bucket "${BUCKET()}" (${res.status}).`);
  })().catch((e) => { bucketReady = null; throw e; });
  return bucketReady;
}

const loadRegistry = (): Registry => {
  const raw = registryIo.read() as Partial<Registry> | null;
  return { version: 1, files: Array.isArray(raw?.files) ? raw!.files : [] };
};
const saveRegistry = (r: Registry) => registryIo.write(r);

export function audit(entry: Omit<AuditEntry, "at">, now = Date.now()): void {
  const raw = auditIo.read() as Partial<AuditLog> | null;
  const entries = Array.isArray(raw?.entries) ? raw!.entries : [];
  entries.push({ at: now, ...entry });
  auditIo.write({ version: 1, entries: entries.slice(-5000) } satisfies AuditLog);
}
export const readAudit = (fileId?: string): AuditEntry[] => {
  const raw = auditIo.read() as Partial<AuditLog> | null;
  const all = Array.isArray(raw?.entries) ? raw!.entries : [];
  return fileId ? all.filter((e) => e.fileId === fileId) : all;
};

const aad = (r: { id: string; kind: string; ownerId: string }) => Buffer.from(`pf1|${r.id}|${r.kind}|${r.ownerId}`);

export const isFileKind = (v: unknown): v is FileKind => typeof v === "string" && (FILE_KINDS as readonly string[]).includes(v);
const cleanName = (n: string) => n.replace(/[\u0000-\u001f\u007f"\\/<>:*?|]+/g, "_").trim().slice(0, 120) || "document";

export type PutResult = { ok: true; record: PrivateFileRecord } | { ok: false; error: string; status: 400 | 413 | 415 };

export async function putPrivateFile(
  input: { ownerKind: PrivateFileRecord["ownerKind"]; ownerId: string; kind: unknown; name: string; bytes: Buffer; uploadedBy: string | null; retentionDays?: number },
  now = Date.now(),
): Promise<PutResult> {
  if (!isFileKind(input.kind)) return { ok: false, status: 400, error: "That document type isn't accepted. Upload a PAN card, cancelled cheque or bank statement page." };
  if (!input.ownerId) return { ok: false, status: 400, error: "Missing owner." };
  if (AADHAAR_HINT.test(input.name)) return { ok: false, status: 400, error: "Aadhaar documents are not collected. Use your PAN card and a cancelled cheque instead." };
  if (input.bytes.length === 0) return { ok: false, status: 400, error: "The file is empty." };
  if (input.bytes.length > MAX_FILE_BYTES) return { ok: false, status: 413, error: "The file is larger than 5 MB." };
  const mime = Object.keys(SIGNATURES).find((m) => SIGNATURES[m](input.bytes));
  if (!mime) return { ok: false, status: 415, error: "Only PDF, JPG, PNG or WebP files are accepted." };

  const id = `pf_${randomBytes(12).toString("base64url")}`;
  const dataKey = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", dataKey, iv);
  cipher.setAAD(aad({ id, kind: input.kind, ownerId: input.ownerId }));
  const ciphertext = Buffer.concat([cipher.update(input.bytes), cipher.final()]);

  const record: PrivateFileRecord = {
    id, ownerKind: input.ownerKind, ownerId: input.ownerId, kind: input.kind,
    name: cleanName(input.name), mime, size: input.bytes.length,
    sha256: createHash("sha256").update(input.bytes).digest("hex"),
    iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"),
    wrappedKey: wrap.encrypt(dataKey.toString("base64")),
    backend: remote() ? "insforge" : "disk",
    createdAt: now,
    retainUntil: now + (input.retentionDays ?? DEFAULT_RETENTION_DAYS) * 86_400_000,
    deletedAt: null,
    uploadedBy: input.uploadedBy,
  };

  // Ciphertext first, registry second: a crash in between leaves an unreferenced encrypted blob, never a dangling record.
  if (record.backend === "insforge") {
    await ensureBucket();
    const { error } = await admin().storage.from(BUCKET()).upload(`${id}.bin`, new Blob([new Uint8Array(ciphertext)], { type: "application/octet-stream" }));
    if (error) throw new Error(error.message ?? String(error));
  } else {
    await mkdir(diskDir(), { recursive: true });
    await writeFile(path.join(diskDir(), `${id}.bin`), ciphertext);
  }
  const reg = loadRegistry();
  reg.files.push(record);
  saveRegistry(reg);
  audit({ fileId: id, action: "upload", actor: input.uploadedBy ?? "system", detail: `${input.kind} ${record.size}B` }, now);
  return { ok: true, record };
}

export const getRecord = (id: string): PrivateFileRecord | undefined => loadRegistry().files.find((f) => f.id === id && f.deletedAt === null);

export const listFiles = (ownerKind: PrivateFileRecord["ownerKind"], ownerId: string): PrivateFileRecord[] =>
  loadRegistry().files.filter((f) => f.ownerKind === ownerKind && f.ownerId === ownerId && f.deletedAt === null);

/** Public-safe view of a record (no key material). */
export const describe = (r: PrivateFileRecord) => ({ id: r.id, kind: r.kind, name: r.name, mime: r.mime, size: r.size, createdAt: r.createdAt, retainUntil: r.retainUntil });

async function readCiphertext(r: PrivateFileRecord): Promise<Buffer> {
  if (r.backend === "insforge") {
    const { data, error } = await admin().storage.from(BUCKET()).download(`${r.id}.bin`);
    if (error || !data) throw new Error("The stored file could not be read.");
    return Buffer.from(await data.arrayBuffer());
  }
  return readFile(path.join(diskDir(), `${r.id}.bin`));
}

/** Decrypt a file. Throws if it was tampered with, re-labelled or its key was shredded. */
export async function readPrivateFile(id: string): Promise<{ record: PrivateFileRecord; bytes: Buffer } | null> {
  const record = getRecord(id);
  if (!record || !record.wrappedKey) return null;
  const ciphertext = await readCiphertext(record);
  const dataKey = Buffer.from(wrap.decrypt(record.wrappedKey), "base64");
  const d = createDecipheriv("aes-256-gcm", dataKey, Buffer.from(record.iv, "base64"));
  d.setAAD(aad(record));
  d.setAuthTag(Buffer.from(record.tag, "base64"));
  const bytes = Buffer.concat([d.update(ciphertext), d.final()]);
  if (createHash("sha256").update(bytes).digest("hex") !== record.sha256) throw new Error("Integrity check failed.");
  return { record, bytes };
}

export const extensionFor = (mime: string): string => EXT_FOR[mime] ?? "bin";

/** Delete now: remove the object and wipe the wrapped key (so even a surviving copy of the blob is unreadable). */
export async function deletePrivateFile(id: string, actor: string, action: "delete" | "purge" = "delete", now = Date.now()): Promise<boolean> {
  const reg = loadRegistry();
  const record = reg.files.find((f) => f.id === id && f.deletedAt === null);
  if (!record) return false;
  try {
    if (record.backend === "insforge") await admin().storage.from(BUCKET()).remove(`${id}.bin`);
    else await rm(path.join(diskDir(), `${id}.bin`), { force: true });
  } catch (e) {
    console.error("[private-files] could not remove object", id, e instanceof Error ? e.message : e);
  }
  record.deletedAt = now;
  record.wrappedKey = "";
  saveRegistry(reg);
  audit({ fileId: id, action, actor }, now);
  return true;
}

/** Cron: delete everything past its retention date. */
export async function purgeExpired(now = Date.now()): Promise<number> {
  const due = loadRegistry().files.filter((f) => f.deletedAt === null && f.retainUntil <= now);
  let n = 0;
  for (const f of due) if (await deletePrivateFile(f.id, "retention", "purge", now)) n++;
  return n;
}

// ─── Short-lived download links ─────────────────────────────────────────────

interface LinkPayload { f: string; u: string | null; e: number; j: string }
const usedLinks = new Map<string, number>();

const sign = (body: string) => createHmac("sha256", sessionSecret(["SESSION_SECRET", "FILES_ENC_KEY", "TOKEN_ENC_KEY"])).update(`pfile-link|${body}`).digest("base64url");

/** A link valid for `ttlSeconds` (max 5 min), usable once, and only by the user it was issued to. */
export function createFileLink(fileId: string, userId: string | null, ttlSeconds = LINK_DEFAULT_SECONDS, now = Date.now()): { token: string; expiresAt: number } {
  const ttl = Math.min(LINK_MAX_SECONDS, Math.max(5, Math.floor(ttlSeconds)));
  const payload: LinkPayload = { f: fileId, u: userId, e: now + ttl * 1000, j: randomBytes(9).toString("base64url") };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return { token: `${body}.${sign(body)}`, expiresAt: payload.e };
}

export type LinkCheck = { ok: true; fileId: string } | { ok: false; reason: "invalid" | "expired" | "used" | "wrong_user" };

/** Verifies signature, expiry, user binding and single use. `consume` marks it used (the download route does). */
export function checkFileLink(token: string | null | undefined, fileId: string, userId: string | null, consume = true, now = Date.now()): LinkCheck {
  const [body, sig] = (token ?? "").split(".");
  if (!body || !sig) return { ok: false, reason: "invalid" };
  const want = Buffer.from(sign(body)), got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return { ok: false, reason: "invalid" };
  let p: LinkPayload;
  try { p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as LinkPayload; } catch { return { ok: false, reason: "invalid" }; }
  if (p.f !== fileId) return { ok: false, reason: "invalid" };
  if (now > p.e) return { ok: false, reason: "expired" };
  if (p.u !== userId) return { ok: false, reason: "wrong_user" };
  if (usedLinks.has(p.j)) return { ok: false, reason: "used" };
  if (consume) {
    usedLinks.set(p.j, p.e);
    if (usedLinks.size > 2000) for (const [j, e] of usedLinks) if (e < now) usedLinks.delete(j);
  }
  return { ok: true, fileId: p.f };
}
