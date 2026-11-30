// Short Video Reels: getting a video onto this server and into the Media library. Three ways in:
//   - a file from the browser, sent in chunks (up to 50 MB each) so a video of any size gets through the request limit;
//   - a direct link to a video file, downloaded by the server;
//   - a YouTube link, for a video the person owns or may use, downloaded by yt-dlp (see youtube.ts).
// Whichever way it came, the finished file is checked (it must really be a video), given its final name in the uploads folder and added to the Media library. The library has no limit of its own: only the
// disk of this server does, so a download or upload is refused when the disk would not hold it.

import { randomBytes } from "node:crypto";
import { appendFile, copyFile, mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { probeVideo } from "@/lib/content-studio/video-edit";
import { uploadDir } from "@/lib/uploads/storage";
import { currentWorkspace } from "@/lib/workspace-context";
import { checkLink, downloadVideo, realDownloadDeps, type DownloadDeps } from "./link";
import { diskInfo } from "./disk";
import { addMedia, deleteMedia, mediaUsedBytes, updateMedia } from "./store";
import { cleanHeight, downloadYoutube, NEEDS_RIGHTS, NOT_ENABLED, parseYoutube, realYtDeps, youtubeEnabled, type YtDeps } from "./youtube";
import { maxVideoBytes, mediaQuotaBytes, type MediaItem } from "./shared";

export { diskInfo };

/** Is this download still running on this server (for Media, to tell a live download from one a restart cut off). */
export const downloadAlive = (uploadId: string): boolean => { const u = pending().get(uploadId); return !!u && u.state === "downloading"; };
export const CHUNK_MAX_BYTES = 100 * 1024 * 1024;
const EXTS = new Set([".mp4", ".mov", ".m4v", ".webm", ".mkv"]);
const GB = 1024 ** 3;

interface Pending {
  ws: string; name: string; ext: string; size: number; received: number; chunks: number; tmp: string; createdAt: number;
  /** "uploading": chunks arriving from the browser. "downloading": the server is fetching it. "ready": it is in the Media library. */
  state: "uploading" | "downloading" | "failed" | "ready"; error: string; abort?: AbortController;
  /** What is happening now, in words ("Downloading the sound…"). */
  phase: string; mediaId: string; source: MediaItem["source"]; link: string;
}
const g = globalThis as unknown as { __srUploads?: Map<string, Pending> };
const pending = (): Map<string, Pending> => (g.__srUploads ??= new Map());
const wsKey = (): string => currentWorkspace() ?? "agency";

async function sweep(now: number): Promise<void> {
  for (const [id, u] of pending()) if (now - u.createdAt > 6 * 3600_000) { pending().delete(id); if (u.tmp) await rm(u.tmp, { force: true }).catch(() => undefined); }
}

export type UploadResult<T> = { ok: true; value: T } | { ok: false; error: string; status: 400 | 404 | 409 | 413 };
const bad = (error: string, status: 400 | 404 | 409 | 413 = 400): { ok: false; error: string; status: 400 | 404 | 409 | 413 } => ({ ok: false, error, status });

// ─── Disk space ─────────────────────────────────────────────────────────────

const gb = (n: number) => `${(n / 1e9).toFixed(1)} GB`;
const num = (v: string | undefined, d: number) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : d; };
/** How much of the disk is always left free (REELS_DISK_MARGIN_GB, default 1), and how much must be free to start a download whose size is not known yet (REELS_MIN_FREE_GB, default 2). */
const margin = () => num(process.env.REELS_DISK_MARGIN_GB, 1) * GB;
const minFreeToStart = () => num(process.env.REELS_MIN_FREE_GB, 2) * GB;
/** An error when the disk would not hold `need` bytes, with the margin left over. */
async function roomFor(need: number): Promise<string | null> {
  const quota = mediaQuotaBytes();
  try { const used = mediaUsedBytes(); if (used + need > quota) return `Your Media is full: it holds ${gb(used)} of ${gb(quota)}. Delete videos in Media to make room.`; } catch { /* the quota check never stops a download by itself failing */ }
  try { const d = await diskInfo(); return d.freeBytes < need + margin() ? `This server's disk does not have room for that video (${gb(d.freeBytes)} free, about ${gb(need)} needed). Free some space, for example by deleting videos in Media.` : null; }
  catch { return null; }
}

// ─── From the browser ───────────────────────────────────────────────────────

export async function startUpload(input: { name: unknown; size: unknown }, now = Date.now()): Promise<UploadResult<{ uploadId: string; chunkBytes: number }>> {
  await sweep(now);
  const name = typeof input.name === "string" ? path.basename(input.name).slice(0, 160) : "";
  const size = Number(input.size);
  const ext = path.extname(name).toLowerCase();
  if (!name || !EXTS.has(ext)) return bad("Upload a video file: MP4, MOV, M4V, WebM or MKV.");
  if (!Number.isFinite(size) || size < 1024) return bad("That file is empty.");
  if (size > maxVideoBytes()) return bad(`That video is larger than ${Math.round(maxVideoBytes() / GB)} GB, the ceiling for one file.`, 413);
  if ([...pending().values()].filter((u) => u.ws === wsKey() && (u.state === "uploading" || u.state === "downloading")).length >= 3) return bad("Three uploads are already in progress. Wait for one to finish.", 409);
  const full = await roomFor(size * 1.05);
  if (full) return bad(full, 413);
  const id = randomBytes(9).toString("base64url");
  const tmp = path.join(uploadDir(), `reel-up-${id}.part`);
  await mkdir(uploadDir(), { recursive: true });
  await writeFile(tmp, new Uint8Array(0));
  pending().set(id, { ws: wsKey(), name, ext, size, received: 0, chunks: 0, tmp, createdAt: now, state: "uploading", error: "", phase: "Uploading…", mediaId: "", source: "upload", link: "" });
  return { ok: true, value: { uploadId: id, chunkBytes: 50 * 1024 * 1024 } };
}

/** Adds the next chunk. Chunks must come in order: index 0, 1, 2... */
export async function addChunk(id: string, index: number, bytes: Uint8Array): Promise<UploadResult<{ received: number }>> {
  const u = pending().get(id);
  if (!u || u.ws !== wsKey() || u.state !== "uploading") return bad("This upload was not found. Start it again.", 404);
  if (index !== u.chunks) return bad(`Expected chunk ${u.chunks}, got ${index}.`, 409);
  if (bytes.length === 0 || bytes.length > CHUNK_MAX_BYTES) return bad("A chunk must be between 1 byte and 100 MB.", 413);
  if (u.received + bytes.length > u.size + 1024) return bad("More data arrived than the file's size.", 413);
  await appendFile(u.tmp, bytes);
  u.received += bytes.length;
  u.chunks += 1;
  return { ok: true, value: { received: u.received } };
}

/**
 * Checks a finished file (it must be a real, playable video), gives it its final name and adds it to the Media library. A file that is not a video is deleted. How long the video is does not matter here:
 * a project checks that when it is made.
 */
async function intoLibrary(u: Pending, id: string, now: number, keepOnFail = false): Promise<UploadResult<MediaItem>> {
  // A file that cannot be kept is deleted. A download keeps its entry (marked failed) so the screen can read why; an upload's entry is dropped.
  const discard = async (error: string, status: 400 | 409 = 400) => { if (!keepOnFail) pending().delete(id); await rm(u.tmp, { force: true }).catch(() => undefined); u.tmp = ""; return bad(error, status); };
  const size = await stat(u.tmp).then((s) => s.size).catch(() => 0);
  if (u.source === "upload" && Math.abs(size - u.size) > 1024) return discard(`The upload is incomplete (${Math.round((size / Math.max(u.size, 1)) * 100)}% arrived). Try again.`, 409);
  let probe;
  try { probe = await probeVideo(u.tmp); } catch { return discard("This file does not look like a playable video."); }
  if (probe.durationSec < 1) return discard("This file does not look like a playable video.");
  const final = `reel-src-${now.toString(36)}-${id.slice(0, 6).replace(/[^A-Za-z0-9]/g, "x")}${u.ext}`;
  const finalPath = path.join(uploadDir(), final);
  try {
    await rename(u.tmp, finalPath);
  } catch {
    // Cross-device move (temp dir and uploads dir are on different drives) — copy instead.
    try { await copyFile(u.tmp, finalPath); }
    catch (e) {
      const code = (e as NodeJS.ErrnoException)?.code;
      return discard(code === "ENOSPC" ? "The server's disk is full, so the video could not be saved. Free some space (delete videos in Media) and try again." : `The video was downloaded but could not be saved on the server${code ? ` (${code})` : ""}.`);
    }
    await rm(u.tmp, { force: true }).catch(() => undefined);
  }
  u.tmp = "";
  const info = { name: u.name, file: final, sizeBytes: size, durationSec: Math.round(probe.durationSec * 10) / 10, width: probe.width, height: probe.height, hasAudio: probe.hasAudio, source: u.source, link: u.link, status: "ready" as const, error: "", uploadId: "" };
  // A download already has its place in Media (shown as "downloading"): it is completed, not added a second time.
  const item = (u.mediaId ? updateMedia(u.mediaId, info) : null) ?? addMedia(info, now);
  u.state = "ready"; u.mediaId = item.id; u.tmp = ""; u.phase = "Saved to Media."; u.received = size; u.size = size;
  return { ok: true, value: item };
}

/** The last chunk is in: the file goes into the Media library. */
export async function finishUpload(id: string, now = Date.now()): Promise<UploadResult<MediaItem>> {
  const u = pending().get(id);
  if (!u || u.ws !== wsKey()) return bad("This upload was not found. Start it again.", 404);
  if (u.state === "downloading") return bad("The video is still downloading from the link. Wait for it to finish.", 409);
  if (u.state === "failed") { pending().delete(id); return bad(u.error || "The download failed.", 400); }
  if (u.state === "ready") return bad("This video is already in Media.", 409);
  return intoLibrary(u, id, now);
}

/** Gives up an upload or a download (the person cancelled). A video already in Media is left alone. */
export async function cancelUpload(id: string): Promise<void> {
  const u = pending().get(id);
  if (!u || u.ws !== wsKey()) return;
  u.abort?.abort(); // a download from a link is stopped
  pending().delete(id);
  if (u.tmp) await rm(u.tmp, { force: true }).catch(() => undefined);
  if (u.mediaId && u.state !== "ready") deleteMedia(u.mediaId); // the half-made entry in Media goes with it
}

// ─── From a link ────────────────────────────────────────────────────────────

/**
 * Starts downloading the file a link points at, in the background of this server. The answer is an upload id: poll uploadStatus until it is "ready" (the video is then in the Media library) or "failed".
 * A YouTube address is only for a video the person owns or may use, and only when the server allows it (see youtube.ts).
 */
export async function startLinkDownload(raw: unknown, now = Date.now(), deps: DownloadDeps = realDownloadDeps(), extra: { confirmRights?: boolean; yt?: YtDeps; height?: number } = {}): Promise<UploadResult<{ uploadId: string }>> {
  await sweep(now);
  const c = checkLink(typeof raw === "string" ? raw : "");
  if (!c.ok) return bad(c.error);
  let yt: { url: string } | null = null;
  if (c.youtube) {
    if (!youtubeEnabled()) return bad(NOT_ENABLED);
    if (extra.confirmRights !== true) return bad(NEEDS_RIGHTS);
    const parsed = parseYoutube(c.url);
    if (!parsed.ok) return bad(parsed.error);
    yt = { url: parsed.url };
  }
  if ([...pending().values()].filter((u) => u.ws === wsKey() && (u.state === "uploading" || u.state === "downloading")).length >= 3) return bad("Three uploads are already in progress. Wait for one to finish.", 409);
  const full = await roomFor(minFreeToStart()); // the size is not known yet: some room must be free to start
  if (full) return bad(full, 413);
  const id = randomBytes(9).toString("base64url");
  const tmp = path.join(uploadDir(), `reel-up-${id}.part`);
  await mkdir(uploadDir(), { recursive: true });
  const abort = new AbortController();
  const entry: Pending = { ws: wsKey(), name: "video", ext: ".mp4", size: 0, received: 0, chunks: 0, tmp, createdAt: now, state: "downloading", error: "", abort, phase: yt ? "Starting the download from YouTube…" : "Starting the download…", mediaId: "", source: yt ? "youtube" : "link", link: (yt?.url ?? c.url.toString()).slice(0, 500) };
  pending().set(id, entry);
  // It is in Media from now on, marked "downloading": nothing that was started can go missing, and a failure stays visible with its reason.
  try { entry.mediaId = addMedia({ name: entry.link.replace(/^https?:\/\//, "").slice(0, 80) || "Video", file: "", sizeBytes: 0, durationSec: 0, width: 0, height: 0, hasAudio: false, source: entry.source, link: entry.link, status: "downloading", error: "", uploadId: id }, now).id; } catch { /* Media is filled in when the download ends */ }
  const fail = (message: string) => { entry.state = "failed"; entry.error = message; if (entry.mediaId) updateMedia(entry.mediaId, { status: "failed", error: message, uploadId: "" }); };
  const progress = (received: number, total: number) => {
    entry.received = received; entry.size = total || entry.size;
    // What is going on, from the figures themselves (yt-dlp does not always say): data is arriving, and when all of it has, the video and sound are being joined and checked.
    if (received > 0 && /^Starting/.test(entry.phase)) entry.phase = "Downloading…";
    if (entry.size > 0 && received >= entry.size && entry.phase === "Downloading…") entry.phase = "Finishing up: joining the video and sound…";
  };
  const phase = (message: string) => { entry.phase = message; };
  void (yt ? downloadYoutube(yt.url, tmp, progress, extra.yt ? { ...extra.yt, signal: abort.signal } : realYtDeps(abort.signal), phase, cleanHeight(extra.height)) : downloadVideo(c.url, tmp, progress, { ...deps, signal: abort.signal }))
    .then(async (r) => {
      if (abort.signal.aborted) return;
      entry.name = r.name; entry.ext = r.ext; entry.size = r.bytes; entry.received = r.bytes; entry.phase = "Checking the video…";
      const done = await intoLibrary(entry, id, Date.now(), true);
      if (!done.ok) fail(done.error);
    })
    .catch((e: Error) => { if (!abort.signal.aborted) fail(e.message); });
  return { ok: true, value: { uploadId: id } };
}

/** How an upload or a download is going: for the progress display. When it is "ready", `mediaId` is the video in the Media library. */
export function uploadStatus(id: string): UploadResult<{ state: Pending["state"]; received: number; total: number; error: string; name: string; phase: string; mediaId: string }> {
  const u = pending().get(id);
  if (!u || u.ws !== wsKey()) return bad("This upload was not found.", 404);
  return { ok: true, value: { state: u.state, received: u.received, total: u.size, error: u.error, name: u.name, phase: u.phase, mediaId: u.mediaId } };
}

