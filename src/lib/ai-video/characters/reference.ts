// Turns a stored upload (a character's photo or sheet, or a finished picture) into a fresh Kie AI address. Kie deletes a file after 24 hours, so this runs when a
// job starts, never when a character is saved. Server only. The address is kept in memory for a short while so several scenes do not upload the same file again.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { kieUpload, lastKieError } from "@/lib/ai-images/kie";
import { ensureLocalUpload, uploadDir } from "@/lib/uploads/storage";
import { uploadOwner } from "@/lib/uploads/owners";
import type { WorkspaceId } from "@/lib/workspace";

export const REF_TTL_MS = 20 * 60_000;
const cache = new Map<string, { url: string; at: number }>();

const nameOf = (upload: string): string | null => {
  const m = /^(?:\/api\/uploads\/)?([A-Za-z0-9][A-Za-z0-9._-]*)$/.exec(upload.trim());
  return m && !m[1].includes("..") ? m[1] : null;
};
const mimeOf = (b: Buffer): string => (b[0] === 0x89 ? "image/png" : b[0] === 0xff ? "image/jpeg" : "image/webp");

/** A Kie address for one of this workspace's uploads. Null (and `lastKieError`) when the file is missing, not this workspace's, or Kie refused it. */
export async function kieUrlForUpload(ws: WorkspaceId, upload: string, key: string, fetcher: typeof fetch = fetch, now = Date.now()): Promise<string | null> {
  const name = nameOf(upload);
  if (!name) return null;
  const owner = uploadOwner(name);
  if (owner !== undefined && owner !== ws) return null; // another workspace's file is never sent to Kie
  const hit = cache.get(`${ws}:${name}`);
  if (hit && now - hit.at < REF_TTL_MS) return hit.url;
  if (!(await ensureLocalUpload(name))) return null;
  const bytes = await readFile(path.join(/*turbopackIgnore: true*/ uploadDir(), name)).catch(() => null);
  if (!bytes || !bytes.length) return null;
  const url = await kieUpload(bytes, mimeOf(bytes), name, key, fetcher);
  if (!url) return null;
  cache.set(`${ws}:${name}`, { url, at: now });
  for (const [k, v] of cache) if (now - v.at > REF_TTL_MS) cache.delete(k);
  return url;
}
export const referenceError = (): string => lastKieError() || "A picture could not be copied to the image service. Try again.";
export const clearReferenceCache = (): void => cache.clear();
