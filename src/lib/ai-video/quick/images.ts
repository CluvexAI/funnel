// Quick Studio > Image to video: the pictures a person added. Each one is copied to Kie AI (free, Kie deletes it after 24 hours) and kept here as an opaque
// reference, so the browser never sends a web address of its own to a paid model: it can only use a picture this workspace added.

import { randomBytes } from "node:crypto";
import { ambientDoc } from "@/lib/workspace-context";

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGES = 20;
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
/** Kie keeps an uploaded file for 24 hours; a reference is dropped a little earlier. */
export const IMAGE_TTL_MS = 23 * 60 * 60_000;
const MAX_KEPT = 200;

export interface StoredImage { ref: string; url: string; name: string; bytes: number; createdAt: number }
interface Db { version: 1; images: StoredImage[] }
const io = ambientDoc("ai-video-images", "AI_VIDEO_IMAGES_STORE_PATH", "ai-video-images-store.json");

const load = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, images: Array.isArray(raw?.images) ? (raw!.images as StoredImage[]) : [] };
};

export const newImageRef = () => `im_${randomBytes(8).toString("base64url").replace(/[^a-zA-Z0-9]/g, "x")}`;

/** The kind of picture a file really is, from its first bytes (the browser's own type label is not trusted). */
export function sniffImage(b: Buffer): (typeof IMAGE_TYPES)[number] | null {
  if (b.length > 12 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

export function addImage(url: string, name: string, bytes: number, now = Date.now()): StoredImage {
  const db = load();
  const img: StoredImage = { ref: newImageRef(), url, name: name.slice(0, 80), bytes, createdAt: now };
  db.images = [...db.images.filter((x) => now - x.createdAt < IMAGE_TTL_MS), img].slice(-MAX_KEPT);
  io.write(db);
  return img;
}

/** The picture for a reference, or null when it is unknown or has expired. */
export function getImage(ref: unknown, now = Date.now()): StoredImage | null {
  if (typeof ref !== "string") return null;
  const img = load().images.find((x) => x.ref === ref);
  return img && now - img.createdAt < IMAGE_TTL_MS ? img : null;
}
