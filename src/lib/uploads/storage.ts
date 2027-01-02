// Uploaded-file storage (server only). Files live in a PRIVATE InsForge Storage bucket when InsForge is
// configured; otherwise (tests, local runs without InsForge, UPLOADS_BACKEND=local) they stay in ./uploads.
//
// Public URLs never change: everything is still addressed as /api/uploads/<name>. That route serves a local
// file when there is one and otherwise redirects to a short-lived signed storage URL, so every URL already
// saved in portals, courses and funnels keeps working after a file is moved.

import { createAdminClient } from "@insforge/sdk";
import { createHmac, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { sessionSecret } from "@/lib/security/secrets";

export function uploadDir(): string {
  return path.join(/*turbopackIgnore: true*/ process.cwd(), "uploads");
}

export function storageEnabled(): boolean {
  return (
    !!(process.env.INSFORGE_URL && process.env.INSFORGE_API_KEY) &&
    process.env.UPLOADS_BACKEND !== "local" &&
    !process.env.VITEST &&
    process.env.NODE_ENV !== "test"
  );
}

export function bucketName(): string {
  return process.env.UPLOADS_BUCKET?.trim() || "uploads";
}

function baseUrl(): string {
  return process.env.INSFORGE_URL!.replace(/\/+$/, "");
}

function admin() {
  return createAdminClient({ baseUrl: baseUrl(), apiKey: process.env.INSFORGE_API_KEY! });
}

async function rest(method: "POST", pathname: string, body: unknown): Promise<{ ok: boolean; status: number; json: unknown; text: string }> {
  const res = await fetch(`${baseUrl()}${pathname}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.INSFORGE_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  let json: unknown = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  return { ok: res.ok, status: res.status, json, text };
}

let bucketReady: Promise<void> | null = null;

/** Creates the private bucket on first use. "Already exists" is success. */
export function ensureBucket(): Promise<void> {
  bucketReady ??= (async () => {
    const r = await rest("POST", "/api/storage/buckets", { bucketName: bucketName(), isPublic: false });
    if (!r.ok && r.status !== 409 && !/exist/i.test(r.text)) {
      throw new Error(`Could not create storage bucket "${bucketName()}" (${r.status}). Create it as a PRIVATE bucket in InsForge → Storage. ${r.text.slice(0, 160)}`);
    }
  })().catch((e) => {
    bucketReady = null;
    throw e;
  });
  return bucketReady;
}

// ─── Direct (browser → storage) uploads ─────────────────────────────────────

export interface UploadStrategy {
  method: "presigned" | "direct";
  uploadUrl: string;
  fields?: Record<string, string>;
  key: string;
  confirmRequired: boolean;
  confirmUrl?: string;
}

export async function requestUploadStrategy(name: string, contentType: string, size: number): Promise<UploadStrategy> {
  await ensureBucket();
  const r = await rest("POST", `/api/storage/buckets/${encodeURIComponent(bucketName())}/upload-strategy`, { filename: name, contentType, size });
  if (!r.ok || !r.json || typeof r.json !== "object") throw new Error(`upload-strategy failed (${r.status}): ${r.text.slice(0, 160)}`);
  return r.json as UploadStrategy;
}

/** Tells storage the browser finished uploading. `confirmUrl` must be a storage API path on our own InsForge. */
export async function confirmUpload(confirmUrl: string, size: number, contentType: string): Promise<void> {
  if (!confirmUrl.startsWith("/api/storage/")) throw new Error("Refusing to confirm against an unexpected URL.");
  const r = await rest("POST", confirmUrl, { size, contentType });
  if (!r.ok) throw new Error(`confirm failed (${r.status}): ${r.text.slice(0, 160)}`);
}

// Short-lived HMAC token tying a confirm call to the exact strategy the server issued, so the browser can
// never choose the URL the server calls with the admin key.
export function signToken(payload: Record<string, unknown>, ttlSeconds = 900): string {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + ttlSeconds * 1000 }), "utf8").toString("base64url");
  const sig = createHmac("sha256", sessionSecret(["SESSION_SECRET", "TOKEN_ENC_KEY"])).update(`upload:${body}`).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyToken<T>(token: unknown): (T & { exp: number }) | null {
  if (typeof token !== "string") return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", sessionSecret(["SESSION_SECRET", "TOKEN_ENC_KEY"])).update(`upload:${body}`).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T & { exp: number };
    return typeof parsed.exp === "number" && Date.now() <= parsed.exp ? parsed : null;
  } catch {
    return null;
  }
}

// ─── Server-side reads and writes ───────────────────────────────────────────

export async function putUpload(name: string, bytes: Uint8Array, contentType: string): Promise<void> {
  await ensureBucket();
  const { error } = await admin().storage.from(bucketName()).upload(name, new Blob([bytes as BlobPart], { type: contentType }));
  if (error) throw new Error(error.message ?? String(error));
}

/**
 * Saves generated or proxied bytes: to storage when enabled, otherwise (or if storage fails) to ./uploads so a
 * storage outage never loses a file. Returns where it landed.
 */
export async function saveUploadBytes(name: string, bytes: Uint8Array, contentType: string): Promise<"storage" | "disk"> {
  if (storageEnabled()) {
    try {
      await putUpload(name, bytes, contentType);
      return "storage";
    } catch (e) {
      console.error("[uploads] storage write failed, keeping the file on disk:", e instanceof Error ? e.message : e);
    }
  }
  await mkdir(uploadDir(), { recursive: true });
  const tmp = path.join(uploadDir(), `${name}.tmp`);
  await writeFile(tmp, bytes);
  await rename(tmp, path.join(uploadDir(), name));
  return "disk";
}

/** Synchronous variant for call sites that cannot await (kept for the disk path only). */
export function saveUploadBytesSync(name: string, bytes: Uint8Array): void {
  mkdirSync(uploadDir(), { recursive: true });
  const tmp = path.join(uploadDir(), `${name}.tmp`);
  writeFileSync(tmp, bytes);
  renameSync(tmp, path.join(uploadDir(), name));
}

export async function signedUploadUrl(name: string, expiresIn = 3600): Promise<string | null> {
  const { data, error } = await admin().storage.from(bucketName()).createSignedUrl(name, expiresIn);
  return error || !data?.signedUrl ? null : data.signedUrl;
}

/** The bytes of an uploaded file, from this server's disk or the bucket. Null when it is not there. */
export async function readUpload(name: string): Promise<Buffer | null> {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) || name.includes("..")) return null;
  try { return await readFile(path.join(uploadDir(), name)); } catch { /* not on disk */ }
  if (!storageEnabled()) return null;
  const url = await signedUploadUrl(name, 600).catch(() => null);
  const res = url ? await fetch(url, { signal: AbortSignal.timeout(30_000) }).catch(() => null) : null;
  return res?.ok ? Buffer.from(await res.arrayBuffer()) : null;
}

export async function removeUpload(name: string): Promise<void> {
  if (!storageEnabled()) return;
  const { error } = await admin().storage.from(bucketName()).remove(name);
  if (error) console.error("[uploads] could not remove", name, error.message ?? error);
}

/**
 * Makes sure /api/uploads/<name> exists on local disk, pulling it from storage when needed. For code that must read
 * the bytes synchronously (e.g. rendering an app icon from an uploaded logo). Returns false when it can't be found.
 */
export async function ensureLocalUpload(urlOrName: string | null | undefined): Promise<boolean> {
  const match = /^(?:\/api\/uploads\/)?([A-Za-z0-9][A-Za-z0-9._-]*)$/.exec((urlOrName ?? "").trim());
  if (!match || match[1].includes("..")) return false;
  const name = match[1];
  const file = path.join(uploadDir(), name);
  if (existsSync(file)) return true;
  if (!storageEnabled()) return false;
  try {
    const { data, error } = await admin().storage.from(bucketName()).download(name);
    if (error || !data) return false;
    saveUploadBytesSync(name, new Uint8Array(await data.arrayBuffer()));
    return existsSync(file);
  } catch {
    return false;
  }
}
