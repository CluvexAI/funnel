// Digital Products — the files a buyer receives (server only).
// They go into the same private bucket as other uploads but under a reserved "dp-" name, and /api/uploads refuses that prefix,
// so a file can only ever be fetched through /api/dp/download after a verified purchase.

import { randomBytes } from "node:crypto";
import { readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { removeUpload, saveUploadBytes, signedUploadUrl, storageEnabled, uploadDir } from "@/lib/uploads/storage";
import {
  DELIVERABLE_EXTS, DELIVERABLE_MIME, MAX_DELIVERABLE_BYTES, cleanFileName, extOf, matchesSignature, type DeliverableFile,
} from "./shared";

export const DELIVERABLE_PREFIX = "dp-";
export const isDeliverableName = (name: string): boolean => name.startsWith(DELIVERABLE_PREFIX);

export type SavedFile = Omit<DeliverableFile, "id">;
export type SaveResult = { ok: true; file: SavedFile } | { ok: false; status: 400 | 413 | 415; error: string };

/** Checks and stores one uploaded file. The type is judged by its extension AND its leading bytes, never by the browser's label. */
export async function saveDeliverable(name: string, bytes: Uint8Array): Promise<SaveResult> {
  const ext = extOf(name);
  if (!(DELIVERABLE_EXTS as readonly string[]).includes(ext)) return { ok: false, status: 415, error: `Unsupported file type. Use ${DELIVERABLE_EXTS.map((e) => e.toUpperCase()).join(", ")}.` };
  if (!bytes.byteLength) return { ok: false, status: 400, error: "The file is empty." };
  if (bytes.byteLength > MAX_DELIVERABLE_BYTES) return { ok: false, status: 413, error: `File too large. The maximum is ${MAX_DELIVERABLE_BYTES / 1024 / 1024} MB.` };
  if (!matchesSignature(ext, bytes)) return { ok: false, status: 415, error: `This doesn't look like a real .${ext} file.` };
  const storedName = `${DELIVERABLE_PREFIX}${randomBytes(16).toString("hex")}.${ext}`;
  await saveUploadBytes(storedName, bytes, DELIVERABLE_MIME[ext] ?? "application/octet-stream");
  return { ok: true, file: { name: cleanFileName(name), size: bytes.byteLength, ext, storedName } };
}

export async function deleteDeliverable(storedName: string): Promise<void> {
  if (!isDeliverableName(storedName) || !/^[A-Za-z0-9._-]+$/.test(storedName)) return;
  await removeUpload(storedName).catch(() => undefined);
  await rm(path.join(uploadDir(), storedName), { force: true }).catch(() => undefined);
}

export type Delivery = { kind: "bytes"; bytes: Buffer } | { kind: "redirect"; url: string } | null;

/** Where the bytes of a stored file come from: this server's disk when it is there, otherwise a one-minute signed storage URL. */
export async function openDeliverable(storedName: string): Promise<Delivery> {
  if (!isDeliverableName(storedName) || !/^[A-Za-z0-9._-]+$/.test(storedName)) return null;
  const local = path.join(uploadDir(), storedName);
  try {
    if ((await stat(local)).isFile()) return { kind: "bytes", bytes: await readFile(local) };
  } catch { /* not on disk: it lives in storage */ }
  if (!storageEnabled()) return null;
  const url = await signedUploadUrl(storedName, 60).catch(() => null);
  return url ? { kind: "redirect", url } : null;
}
