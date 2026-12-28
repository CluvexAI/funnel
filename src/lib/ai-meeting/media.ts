// AI Meeting: a persona's voice sample, face video and photo, kept per workspace on the server's disk (.data/ai-meeting-media/<workspace>/<persona>/<kind>.<ext>).
// Only the signed-in owner's routes read or write them (the workspace comes from the sign-in, never the request). Nothing here talks to a provider.

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { currentWorkspace } from "@/lib/workspace-context";
import { safeWs } from "@/lib/workspace";

import { POSE_KEYS, poseMedia, type PoseKey } from "./poses";

export type PoseMedia = `pose-${PoseKey}`;
export type MediaKind = "voice" | "video" | "photo" | "sheet" | PoseMedia;
export const MEDIA_KINDS: readonly MediaKind[] = ["voice", "video", "photo", "sheet", ...POSE_KEYS.map(poseMedia)];
export const isMediaKind = (v: unknown): v is MediaKind => typeof v === "string" && (MEDIA_KINDS as readonly string[]).includes(v);

const MB = 1024 * 1024;
const IMAGE_RULE = { maxBytes: 15 * MB, prefix: "image/", allow: ["image/jpeg", "image/png", "image/webp"] as readonly string[] };
export const MEDIA_RULES: Record<MediaKind, { maxBytes: number; prefix: string; allow?: readonly string[] }> = {
  ...(Object.fromEntries(POSE_KEYS.map((k) => [poseMedia(k), IMAGE_RULE])) as Record<PoseMedia, typeof IMAGE_RULE>),
  voice: { maxBytes: 25 * MB, prefix: "audio/" },
  video: { maxBytes: 150 * MB, prefix: "video/" },
  photo: { maxBytes: 10 * MB, prefix: "image/", allow: ["image/jpeg", "image/png", "image/webp"] },
  /** The character sheet: one wide picture of the persona from every side, with expressions. Made by Kie AI, or uploaded. */
  sheet: { maxBytes: 15 * MB, prefix: "image/", allow: ["image/jpeg", "image/png", "image/webp"] },
};
/** A voice sample must run this long (seconds) to be cloned. */
export const MIN_VOICE_SECONDS = 60;

const EXT: Record<string, string> = {
  "audio/webm": "webm", "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/aac": "aac",
  "video/webm": "webm", "video/mp4": "mp4", "video/quicktime": "mov",
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
};
const MIME_OF = Object.fromEntries(Object.entries(EXT).map(([m, e]) => [e, m])) as Record<string, string>;

const safeId = (id: string): string | null => (/^[\w-]{4,80}$/.test(id) ? id : null);
const baseDir = (): string => path.join(/*turbopackIgnore: true*/ process.env.AI_MEETING_MEDIA_DIR?.trim() || path.join(/*turbopackIgnore: true*/ process.cwd(), ".data", "ai-meeting-media"));
const dirFor = (personaId: string): string | null => {
  const id = safeId(personaId);
  return id ? path.join(/*turbopackIgnore: true*/ baseDir(), currentWorkspace() === null ? "company" : safeWs(currentWorkspace() as string), id) : null;
};

/** "audio/webm;codecs=opus" -> "audio/webm". */
export const baseMime = (raw: string | null | undefined): string => (raw ?? "").split(";")[0].trim().toLowerCase();

export function checkUpload(kind: MediaKind, mimeRaw: string | null, size: number): string | null {
  const rule = MEDIA_RULES[kind];
  const mime = baseMime(mimeRaw);
  if (!mime.startsWith(rule.prefix) || (rule.allow && !rule.allow.includes(mime)) || !EXT[mime]) {
    return kind === "voice" ? "Use an audio file (mp3, wav, m4a, webm or ogg)." : kind === "video" ? "Use a video file (mp4, mov or webm)." : "Use a JPG, PNG or WebP photo.";
  }
  if (size <= 0) return "The file is empty.";
  if (size > rule.maxBytes) return `That file is too large. The limit is ${Math.round(rule.maxBytes / MB)} MB.`;
  return null;
}

export const extFor = (mime: string): string => EXT[baseMime(mime)] ?? "bin";

export function saveMedia(personaId: string, kind: MediaKind, bytes: Buffer, mimeRaw: string): { mime: string; size: number } | null {
  const dir = dirFor(personaId);
  const mime = baseMime(mimeRaw);
  if (!dir || !EXT[mime]) return null;
  mkdirSync(dir, { recursive: true });
  removeMedia(personaId, kind); // one file per kind: a new one replaces the old (whatever its type)
  writeFileSync(path.join(/*turbopackIgnore: true*/ dir, `${kind}.${EXT[mime]}`), bytes);
  return { mime, size: bytes.length };
}

function fileOf(personaId: string, kind: MediaKind): string | null {
  const dir = dirFor(personaId);
  if (!dir || !existsSync(/*turbopackIgnore: true*/ dir)) return null;
  const hit = readdirSync(dir).find((n) => n.startsWith(`${kind}.`));
  return hit ? path.join(/*turbopackIgnore: true*/ dir, hit) : null;
}

export function readMedia(personaId: string, kind: MediaKind): { bytes: Buffer; mime: string } | null {
  const f = fileOf(personaId, kind);
  if (!f) return null;
  return { bytes: readFileSync(/*turbopackIgnore: true*/ f), mime: MIME_OF[path.extname(f).slice(1)] ?? "application/octet-stream" };
}

export const mediaSize = (personaId: string, kind: MediaKind): number => { const f = fileOf(personaId, kind); return f ? statSync(/*turbopackIgnore: true*/ f).size : 0; };

export function removeMedia(personaId: string, kind: MediaKind): void {
  const dir = dirFor(personaId);
  if (!dir || !existsSync(/*turbopackIgnore: true*/ dir)) return;
  for (const n of readdirSync(dir)) if (n.startsWith(`${kind}.`)) rmSync(path.join(/*turbopackIgnore: true*/ dir, n), { force: true });
}

/** Every file of a persona (used when its consent is withdrawn or it is deleted). */
export function purgePersonaMedia(personaId: string): void {
  const dir = dirFor(personaId);
  if (dir) rmSync(dir, { recursive: true, force: true });
}

/** `Range: bytes=a-b` for a file of `size` bytes: the inclusive span to send, or null for the whole file / an unusable range. */
export function parseRange(header: string | null, size: number): { start: number; end: number } | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec((header ?? "").trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
  let start = m[1] === "" ? size - Number(m[2]) : Number(m[1]);
  let end = m[1] === "" || m[2] === "" ? size - 1 : Number(m[2]);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  start = Math.max(0, start); end = Math.min(size - 1, end);
  return start <= end && start < size ? { start, end } : null;
}


// ── Pictures of a live demo run, kept with the meeting ──────────────────────
const demoShotDir = (meetingId: string): string | null => {
  const id = safeId(meetingId);
  return id ? path.join(/*turbopackIgnore: true*/ baseDir(), currentWorkspace() === null ? "company" : safeWs(currentWorkspace() as string), `demo-${id}`) : null;
};
const SHOT_BYTES = 400_000;
export function saveDemoShot(meetingId: string, run: number, n: number, bytes: Buffer): boolean {
  const dir = demoShotDir(meetingId);
  if (!dir || !Number.isInteger(run) || !Number.isInteger(n) || run < 0 || n < 0 || run > 99 || n > 99 || bytes.length === 0 || bytes.length > SHOT_BYTES || bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });
  writeFileSync(path.join(/*turbopackIgnore: true*/ dir, `${run}-${n}.jpg`), bytes);
  return true;
}
export function readDemoShot(meetingId: string, run: number, n: number): Buffer | null {
  const dir = demoShotDir(meetingId);
  if (!dir || !Number.isInteger(run) || !Number.isInteger(n) || run < 0 || n < 0 || run > 99 || n > 99) return null;
  const f = path.join(/*turbopackIgnore: true*/ dir, `${run}-${n}.jpg`);
  return existsSync(/*turbopackIgnore: true*/ f) ? readFileSync(/*turbopackIgnore: true*/ f) : null;
}
export function purgeDemoShots(meetingId: string): void {
  const dir = demoShotDir(meetingId);
  if (dir && existsSync(/*turbopackIgnore: true*/ dir)) rmSync(/*turbopackIgnore: true*/ dir, { recursive: true, force: true });
}
