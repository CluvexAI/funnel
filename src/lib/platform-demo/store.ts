// The Platform Demo video shown on every reseller's Dashboard. One document for the whole platform: the admin uploads a video
// (Control Center → Platform Demo) and every reseller sees it in the "Platform Demo" card. Only the address of an uploaded file is kept here;
// the file itself is stored by the normal upload path and served from /api/uploads/<name>.
import { docIO } from "@/lib/insforge/doc-store";

export interface DemoVideo { url: string; name: string; sizeBytes: number; updatedAt: number; updatedBy: string }

const io = docIO("platform-demo", "PLATFORM_DEMO_STORE_PATH", "platform-demo-store.json");

/** Only a file this app stored itself can be the demo: an address under /api/uploads, never an outside link. */
export const isUploadUrl = (v: unknown): v is string => typeof v === "string" && /^\/api\/uploads\/[A-Za-z0-9][A-Za-z0-9._-]{0,150}\.(mp4|webm|mov|m4v|ogv)$/i.test(v) && !v.includes("..");

export function getDemoVideo(): DemoVideo | null {
  let raw: unknown = null;
  try { raw = io.read(); } catch { /* no document yet */ }
  const s = (raw && typeof raw === "object" ? raw : {}) as Partial<DemoVideo>;
  if (!isUploadUrl(s.url)) return null;
  return { url: s.url, name: typeof s.name === "string" ? s.name.slice(0, 160) : "", sizeBytes: typeof s.sizeBytes === "number" && s.sizeBytes >= 0 ? s.sizeBytes : 0, updatedAt: typeof s.updatedAt === "number" ? s.updatedAt : 0, updatedBy: typeof s.updatedBy === "string" ? s.updatedBy : "" };
}

export function setDemoVideo(input: { url: unknown; name?: unknown; sizeBytes?: unknown }, by: string, now = Date.now()): DemoVideo | null {
  if (!isUploadUrl(input.url)) return null;
  const size = Number(input.sizeBytes);
  const video: DemoVideo = { url: input.url, name: typeof input.name === "string" ? input.name.slice(0, 160) : "", sizeBytes: Number.isFinite(size) && size >= 0 ? size : 0, updatedAt: now, updatedBy: by.slice(0, 160) };
  io.write(video);
  return video;
}

export function clearDemoVideo(): void { io.write({}); }
