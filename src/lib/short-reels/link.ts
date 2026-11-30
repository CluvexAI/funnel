// Short Video Reels: "Video link". A direct link to a video FILE (an MP4, MOV, WebM or MKV address: your own storage, a CDN, a Dropbox link ending in ?dl=1) is downloaded by the server and then handled exactly like
// an upload. A YouTube link goes a different way (youtube.ts): only for a video the person owns or may use, and only once they confirm it.
// The download is safe to point at: http(s) only, no credentials, public addresses only (every redirect is checked again), a size cap, and a time cap.

import { createWriteStream } from "node:fs";
import { rm } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { assertPublicHost, normalizePublicUrl, UnsafeUrlError } from "@/lib/net/safe-fetch";
import { maxVideoBytes } from "./shared";
import { isYoutubeHost } from "./youtube";

const PLATFORM_PAGES = /(^|\.)(vimeo\.com|facebook\.com|fb\.watch|instagram\.com|tiktok\.com|drive\.google\.com|twitter\.com|x\.com|dailymotion\.com)$/i;

/** For a direct file link that sends the download on to YouTube: the YouTube address itself is the one to paste, with the ownership box ticked. */
export const YOUTUBE_MESSAGE = "That link leads to YouTube. Paste the YouTube video address itself and confirm you own the video, or upload the file.";

export type LinkCheck = { ok: true; url: URL; youtube: boolean } | { ok: false; error: string };

/** A link the person typed, checked before anything is fetched. */
export function checkLink(raw: string): LinkCheck {
  let url: URL;
  try { url = normalizePublicUrl(raw); } catch (e) { return { ok: false, error: e instanceof UnsafeUrlError ? e.message.replace("website address", "link").replace("a website", "a public site") : "That does not look like a link." }; }
  if (isYoutubeHost(url.hostname)) return { ok: true, url, youtube: true };
  if (PLATFORM_PAGES.test(url.hostname)) return { ok: false, error: "That is a page of a video site, not a link to the video file. Upload the file, or paste a direct link to it (an address that ends in .mp4, .mov or .webm)." };
  return { ok: true, url, youtube: false };
}

const TYPES: Record<string, string> = { "video/mp4": ".mp4", "video/quicktime": ".mov", "video/webm": ".webm", "video/x-matroska": ".mkv", "video/x-m4v": ".m4v" };
const EXTS = [".mp4", ".mov", ".m4v", ".webm", ".mkv"];

export interface DownloadDeps { fetcher: typeof fetch; assertHost: (u: URL) => Promise<void>; totalMs: number; maxBytes: number; /** Cancelled by the person. */ signal?: AbortSignal }
export const realDownloadDeps = (): DownloadDeps => ({ fetcher: fetch, assertHost: assertPublicHost, totalMs: 3 * 3600_000, maxBytes: maxVideoBytes() });

export class LinkError extends Error {}

/** Downloads the file the link points at to `dest`. Returns what it is called and how big it is. Deletes the partial file when it fails. */
export async function downloadVideo(startUrl: URL, dest: string, onProgress?: (received: number, total: number) => void, deps: DownloadDeps = realDownloadDeps()): Promise<{ name: string; ext: string; bytes: number }> {
  const total = deps.signal ? AbortSignal.any([AbortSignal.timeout(deps.totalMs), deps.signal]) : AbortSignal.timeout(deps.totalMs);
  try {
    let url = startUrl;
    let res: Response | null = null;
    for (let hop = 0; hop <= 4; hop++) {
      await deps.assertHost(url);
      res = await deps.fetcher(url, { redirect: "manual", signal: total, headers: { "user-agent": "CluvexReels/1.0", accept: "video/*,application/octet-stream;q=0.8,*/*;q=0.1" } });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        url = normalizePublicUrl(new URL(res.headers.get("location")!, url).toString());
        if (isYoutubeHost(url.hostname)) throw new LinkError(YOUTUBE_MESSAGE);
        res = null;
        continue;
      }
      break;
    }
    if (!res) throw new LinkError("The link redirects too many times.");
    if (!res.ok || !res.body) throw new LinkError(`The link did not give the file (the server answered HTTP ${res.status}).`);
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (/^text\//.test(type) || type === "application/json" || type.includes("html")) throw new LinkError("That link opens a web page, not a video file. Use a direct link to the file (for Dropbox, end the link with ?dl=1), or upload the file.");
    const length = Number(res.headers.get("content-length")) || 0;
    if (length > deps.maxBytes) throw new LinkError(`That file is larger than ${Math.round(deps.maxBytes / 1e9)} GB.`);
    const fromPath = EXTS.find((e) => url.pathname.toLowerCase().endsWith(e));
    const ext = fromPath ?? TYPES[type] ?? ".mp4";
    const base = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() ?? "video").replace(/[^\w.\- ]+/g, "").slice(0, 120) || "video";
    let bytes = 0;
    const counter = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        bytes += chunk.length;
        if (bytes > deps.maxBytes) return cb(new LinkError(`That file is larger than ${Math.round(deps.maxBytes / 1e9)} GB.`));
        onProgress?.(bytes, length);
        cb(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(res.body as never), counter, createWriteStream(dest), { signal: total });
    if (bytes < 1024) throw new LinkError("The link gave an empty file.");
    return { name: base.toLowerCase().endsWith(ext) ? base : `${base}${ext}`, ext, bytes };
  } catch (e) {
    await rm(dest, { force: true }).catch(() => undefined);
    if (deps.signal?.aborted) throw new LinkError("Download cancelled.");
    if (e instanceof LinkError || e instanceof UnsafeUrlError) throw new LinkError(e.message);
    throw new LinkError((e as Error)?.name === "TimeoutError" ? "The download took too long." : "The file could not be downloaded from that link.");
  }
}
