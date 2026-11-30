// Short Video Reels: a YouTube link, for a video the person owns or has permission to use. YouTube offers no official way to download a video, so the server runs the yt-dlp program (it must be installed on the
// server: see ytdlpPath), and only after the person ticked that they own the video or have permission. One video at a time (never a playlist or channel), at most 1080p, within the size and length limits, no shell
// (the address is passed as an argument), and an admin can switch it off with REELS_YOUTUBE_DOWNLOADS=off.

import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdtemp, readdir, rename, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ffmpegPath } from "@/lib/content-studio/render";
import { LIMITS, maxVideoBytes } from "./shared";

const HOSTS = /^(www\.|m\.|music\.)?(youtube\.com|youtube-nocookie\.com)$|^youtu\.be$/i;
const ID = /^[A-Za-z0-9_-]{11}$/;

export const NOT_ENABLED = "YouTube downloads are switched off on this server.";
export const NEEDS_RIGHTS = "Tick the box to confirm you own this video or have permission to use it. YouTube does not let other tools download videos, so this is only for your own content.";
export const NEEDS_PROGRAM = "YouTube downloads need the yt-dlp program on the server. Install it (Windows: winget install yt-dlp; or save yt-dlp.exe in the .data/tools folder; or set YT_DLP_PATH), then try again. You can also upload the video file.";

export const youtubeEnabled = (env: NodeJS.ProcessEnv = process.env): boolean => (env.REELS_YOUTUBE_DOWNLOADS ?? "on").trim().toLowerCase() !== "off";

export const isYoutubeHost = (host: string): boolean => HOSTS.test(host) || /(^|\.)youtubekids\.com$/i.test(host);

export type Parsed = { ok: true; id: string; url: string } | { ok: false; error: string };

/** One video: a watch address, a short, a live address, an embed or a youtu.be address. A playlist, channel or search page is refused. */
export function parseYoutube(u: URL): Parsed {
  let id = "";
  const parts = u.pathname.split("/").filter(Boolean);
  if (/^youtu\.be$/i.test(u.hostname)) id = parts[0] ?? "";
  else if (parts[0] === "watch") id = u.searchParams.get("v") ?? "";
  else if (["shorts", "live", "embed", "v"].includes(parts[0] ?? "")) id = parts[1] ?? "";
  if (!ID.test(id)) return { ok: false, error: "That YouTube link is not a single video. Paste the address of one video (a watch, shorts or youtu.be link), not a playlist, channel or search page." };
  return { ok: true, id, url: `https://www.youtube.com/watch?v=${id}` };
}

/** Where the yt-dlp program is: YT_DLP_PATH, then .data/tools, then the PATH. Null when it is not installed. */
export async function ytdlpPath(env: NodeJS.ProcessEnv = process.env, probe: (cmd: string) => Promise<boolean> = canRun): Promise<string | null> {
  const fromEnv = (env.YT_DLP_PATH ?? "").trim();
  if (fromEnv) return existsSync(fromEnv) ? fromEnv : null;
  const local = path.join(/*turbopackIgnore: true*/ process.cwd(), ".data", "tools", process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp");
  if (existsSync(/*turbopackIgnore: true*/ local)) return local;
  return (await probe("yt-dlp")) ? "yt-dlp" : null;
}

function canRun(cmd: string): Promise<boolean> {
  return new Promise((resolve) => {
    const p = spawn(cmd, ["--version"], { stdio: "ignore", windowsHide: true });
    p.on("error", () => resolve(false));
    p.on("close", (code) => resolve(code === 0));
  });
}

/**
 * How this server proves itself to YouTube. A server (above all a data-centre or flagged address) is often told "Sign in to confirm you're not a bot", for every video; only a signed-in session or another
 * network gets past that. Set by the admin, never by a workspace:
 *   - YT_COOKIES_FILE, or a youtube-cookies.txt file in .data/tools: cookies exported (Netscape format) from a browser signed in to a YouTube account;
 *   - YT_COOKIES_FROM_BROWSER (e.g. "firefox" or "edge:Profile 1"): read the cookies from a browser on this machine;
 *   - YT_PROXY (http://user:pass@host:port or socks5://…): send YouTube traffic through another network (a residential proxy).
 */
type Env = Record<string, string | undefined>;

export function cookiesFile(env: Env = process.env): string | null {
  const fromEnv = (env.YT_COOKIES_FILE ?? "").trim();
  if (fromEnv) return existsSync(/*turbopackIgnore: true*/ fromEnv) ? fromEnv : null;
  const local = path.join(/*turbopackIgnore: true*/ process.cwd(), ".data", "tools", "youtube-cookies.txt");
  return existsSync(/*turbopackIgnore: true*/ local) ? local : null;
}

export function accessArgs(env: Env = process.env): string[] {
  const args: string[] = [];
  const proxy = (env.YT_PROXY ?? "").trim();
  if (/^(https?|socks5h?|socks4a?):\/\/\S+$/i.test(proxy)) args.push("--proxy", proxy);
  const file = cookiesFile(env);
  const browser = (env.YT_COOKIES_FROM_BROWSER ?? "").trim();
  if (file) args.push("--cookies", file);
  else if (/^(brave|chrome|chromium|edge|firefox|opera|safari|vivaldi|whale)(:[\w .()-]{1,80})?$/i.test(browser)) args.push("--cookies-from-browser", browser);
  return args;
}

/** True when the admin gave YouTube a way in (cookies or a proxy). */
export const hasAccess = (env: Env = process.env): boolean => accessArgs(env).length > 0;

export const BOT_CHECK = "YouTube asked this server to prove it is not a robot, so it would not hand over the video. Upload the video file instead.";
export const BOT_CHECK_SETUP = "YouTube is blocking this server as a robot. An admin can fix it once: add YouTube cookies (a cookies.txt exported from a browser signed in to YouTube) with the button below, or save the file as .data/tools/youtube-cookies.txt (or set YT_COOKIES_FILE, YT_COOKIES_FROM_BROWSER=firefox, or YT_PROXY). Until then, upload the video file.";
export const BOT_CHECK_EXPIRED = "YouTube still says this server is a robot: the saved YouTube cookies have probably expired, or the proxy is flagged. An admin should add fresh YouTube cookies (the button below, or .data/tools/youtube-cookies.txt). Until then, upload the video file.";

export class YoutubeError extends Error {}

/** The last "ERROR:" line yt-dlp printed, short, so a failure can be understood and reported. */
export const errorLine = (stderr: string): string => (stderr.split(/\r?\n/).reverse().find((l) => /^ERROR:/i.test(l.trim())) ?? "").replace(/^ERROR:\s*/i, "").replace(/\[[a-z:]+\]\s*/gi, "").trim().slice(0, 160);

/** What yt-dlp says when it fails, in plain words. */
export function explain(stderr: string, access: boolean = hasAccess()): string {
  const s = stderr.toLowerCase();
  if (/sign in to confirm|not a bot|confirm you.?re not a bot/.test(s)) return `${BOT_CHECK} ${access ? BOT_CHECK_EXPIRED : BOT_CHECK_SETUP}`;
  if (/could not (find|copy|decrypt).*cookie|failed to decrypt|cookies? database|does not look like a netscape/.test(s)) return "The YouTube cookies set up on this server could not be read. An admin should export them again as a Netscape cookies.txt file to .data/tools/youtube-cookies.txt. Until then, upload the video file.";
  if (/private video|this video is private/.test(s)) return "That video is private. Make it unlisted or public, or upload the file.";
  if (/video unavailable|this video is not available|removed|has been terminated/.test(s)) return "That video is not available.";
  if (/age|confirm your age|inappropriate/.test(s)) return "That video is age-restricted, so it cannot be downloaded here. Upload the file instead.";
  if (/members-only|join this channel/.test(s)) return "That video is for channel members only. Upload the file instead.";
  if (/live event|is live|premiere/.test(s)) return "That video is live or has not started yet.";
  if (/does not pass filter|duration/.test(s)) return `That video is longer than ${LIMITS.maxVideoSeconds / 3600} hours.`;
  if (/larger than|max-filesize|file is larger/.test(s)) return `That video is larger than ${Math.round(maxVideoBytes() / 1e9)} GB.`;
  if (/javascript runtime|js runtime|challenge|signature|n.?sig/.test(s)) return "YouTube's player could not be read by this server (yt-dlp needs Node and the yt-dlp-ejs package: python -m pip install yt-dlp-ejs). Upload the file instead.";
  if (/requested format is not available|no video formats/.test(s)) return "YouTube offered no downloadable version of that video to this server. Upload the file instead.";
  const why = errorLine(stderr);
  return `The video could not be downloaded from YouTube${why ? ` (${why})` : ""}. Upload the file instead.`;
}

export interface YtDeps { spawnFn: (cmd: string, args: string[]) => ChildProcess; program: () => Promise<string | null>; totalMs: number; ffmpeg: () => string; /** Give up when nothing has been heard from yt-dlp for this long. */ stallMs?: number; /** Cancelled by the person. */ signal?: AbortSignal; kill?: (c: ChildProcess) => void; /** yt-dlp options that get past YouTube's robot check (cookies, proxy): see accessArgs. */ access?: () => string[]; /** The pauses before trying again when YouTube asks for its robot check (one per retry). */ retryDelaysMs?: number[] }

/**
 * YouTube's robot check comes and goes: the same server is let through a minute later, or by another YouTube player. So when it asks, wait and try again (twice), the second time as other players.
 * Each try gets the extra yt-dlp options for it.
 */
export const RETRY_CLIENTS: string[][] = [[], [], ["--extractor-args", "youtube:player_client=tv,web_safari,mweb,android_vr"]];
const isBotCheck = (e: unknown): boolean => e instanceof YoutubeError && e.message.startsWith(BOT_CHECK);
async function withRetry<T>(deps: YtDeps, attempt: (extra: string[]) => Promise<T>, onRetry?: (n: number) => void): Promise<T> {
  const delays = deps.retryDelaysMs ?? [6_000, 15_000];
  for (let i = 0; ; i++) {
    try { return await attempt(RETRY_CLIENTS[Math.min(i, RETRY_CLIENTS.length - 1)]); }
    catch (e) {
      if (!isBotCheck(e) || i >= delays.length || deps.signal?.aborted) throw e;
      onRetry?.(i + 1);
      const ok = await new Promise<boolean>((resolve) => {
        const t = setTimeout(() => { deps.signal?.removeEventListener("abort", stop); resolve(true); }, delays[i]);
        const stop = () => { clearTimeout(t); resolve(false); };
        deps.signal?.addEventListener("abort", stop, { once: true });
      });
      if (!ok) throw new YoutubeError("Download cancelled.");
    }
  }
}
/** Stops yt-dlp and what it started (on Windows the pip launcher starts Python as a child, so the whole tree is stopped). */
export function killTree(c: ChildProcess): void {
  if (process.platform === "win32" && c.pid) { try { spawn("taskkill", ["/pid", String(c.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }); return; } catch { /* fall through */ } }
  c.kill("SIGKILL");
}

export const realYtDeps = (signal?: AbortSignal): YtDeps => ({ spawnFn: (cmd, args) => spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true }), program: () => ytdlpPath(), totalMs: 3 * 3600_000, ffmpeg: ffmpegPath, stallMs: 180_000, signal, kill: killTree, access: () => accessArgs() });

export const MAX_HEIGHT = 1080;
/** The picture height asked for (144 to 1080); anything else means the best there is, up to 1080p. */
export const cleanHeight = (h: unknown): number => { const n = Number(h); return Number.isInteger(n) && n >= 144 && n <= MAX_HEIGHT ? n : MAX_HEIGHT; };

/** The quality asked for, as H.264 picture and AAC sound when YouTube has them (an MP4 that plays everywhere and posts cleanly), else whatever it has at that height. */
export const formatFor = (height: unknown): string => { const h = cleanHeight(height); return `bv*[height<=${h}][vcodec^=avc1]+ba[acodec^=mp4a]/bv*[height<=${h}]+ba/b[height<=${h}]/b`; };

export interface YoutubePreview { id: string; url: string; title: string; channel: string; durationSec: number; thumbnail: string; options: { height: number; sizeBytes: number }[] }

/**
 * What a YouTube link holds, before anything is downloaded: its title, channel, length, picture and the qualities on offer (each with its approximate size, picture plus sound). Only asks YouTube about the video;
 * nothing is saved. Throws YoutubeError in words when the video cannot be read.
 */
export async function inspectYoutube(url: string, deps: YtDeps = realYtDeps()): Promise<YoutubePreview> {
  const parsed = parseYoutube(new URL(url));
  if (!parsed.ok) throw new YoutubeError(parsed.error);
  const program = await deps.program();
  if (!program) throw new YoutubeError(NEEDS_PROGRAM);
  return withRetry(deps, (extra) => inspectOnce(program, parsed, deps, extra));
}

async function inspectOnce(program: string, parsed: { id: string; url: string }, deps: YtDeps, extra: string[]): Promise<YoutubePreview> {
  const child = deps.spawnFn(program, ["-J", "--no-playlist", "--no-warnings", "--no-cache-dir", "--ignore-config", "--js-runtimes", `node:${process.execPath}`, ...(deps.access?.() ?? []), ...extra, "--", parsed.url]);
  let out = "", err = "";
  const stop = () => (deps.kill ?? ((c: ChildProcess) => c.kill()))(child);
  const timer = setTimeout(stop, Math.min(deps.totalMs, 60_000));
  child.stdout?.on("data", (d: Buffer) => { if (out.length < 30_000_000) out += d.toString(); });
  child.stderr?.on("data", (d: Buffer) => { err = (err + d.toString()).slice(-3000); });
  const code = await new Promise<number>((resolve, reject) => { child.on("error", reject); child.on("close", (c) => resolve(c ?? 1)); }).catch((e: NodeJS.ErrnoException) => { throw new YoutubeError(e?.code === "ENOENT" ? NEEDS_PROGRAM : "YouTube could not be reached."); }).finally(() => clearTimeout(timer));
  if (code !== 0) throw new YoutubeError(explain(err, (deps.access?.() ?? []).length > 0));
  let info: { title?: string; channel?: string; uploader?: string; duration?: number; thumbnail?: string; formats?: { vcodec?: string; acodec?: string; height?: number; filesize?: number | null; filesize_approx?: number | null; abr?: number }[] };
  try { info = JSON.parse(out); } catch { throw new YoutubeError("YouTube's answer could not be read. Try again."); }
  const size = (f: { filesize?: number | null; filesize_approx?: number | null }) => Number(f.filesize ?? f.filesize_approx ?? 0) || 0;
  const formats = info.formats ?? [];
  const audio = formats.filter((f) => f.vcodec === "none" && f.acodec && f.acodec !== "none").sort((a, b) => (b.abr ?? 0) - (a.abr ?? 0))[0];
  const best = new Map<number, number>();
  for (const f of formats) {
    if (!f.height || f.height > MAX_HEIGHT || !f.vcodec || f.vcodec === "none") continue;
    const withSound = f.acodec && f.acodec !== "none";
    const total = size(f) + (withSound ? 0 : audio ? size(audio) : 0);
    if (!best.has(f.height) || total > (best.get(f.height) ?? 0)) best.set(f.height, total);
  }
  const options = [...best.entries()].map(([height, sizeBytes]) => ({ height, sizeBytes })).sort((a, b) => b.height - a.height);
  const thumb = typeof info.thumbnail === "string" && /^https:\/\//i.test(info.thumbnail) ? info.thumbnail : "";
  return { id: parsed.id, url: parsed.url, title: String(info.title ?? "YouTube video").slice(0, 200), channel: String(info.channel ?? info.uploader ?? "").slice(0, 120), durationSec: Number(info.duration) || 0, thumbnail: thumb, options };
}

/** Downloads one YouTube video as an MP4 (at most 1080p, or the `height` chosen) to `dest`. Returns its title and size. Removes everything it made when it fails. */
export async function downloadYoutube(url: string, dest: string, onProgress?: (received: number, total: number) => void, deps: YtDeps = realYtDeps(), onPhase?: (message: string) => void, height: number = MAX_HEIGHT): Promise<{ name: string; ext: string; bytes: number }> {
  const program = await deps.program();
  if (!program) throw new YoutubeError(NEEDS_PROGRAM);
  return withRetry(deps, (extra) => downloadOnce(program, url, dest, onProgress, deps, onPhase, height, extra), (n) => onPhase?.(`YouTube asked for a robot check. Trying again (${n} of 2)…`));
}

async function downloadOnce(program: string, url: string, dest: string, onProgress: ((received: number, total: number) => void) | undefined, deps: YtDeps, onPhase: ((message: string) => void) | undefined, height: number, extra: string[]): Promise<{ name: string; ext: string; bytes: number }> {
  // The download is made next to where it is kept (the uploads folder, which can be on another drive than the system temp folder): moving it into place is then instant and needs no second copy.
  const work = await mkdtemp(path.join(path.dirname(dest), "reel-yt-")).catch(() => mkdtemp(path.join(tmpdir(), "reel-yt-")));
  try {
    const args = [
      "--no-playlist", "--no-warnings", "--newline", "--progress", "--js-runtimes", `node:${process.execPath}`, "--no-cache-dir", "--no-part", "--ignore-config",
      "-f", formatFor(height), "--merge-output-format", "mp4", "--ffmpeg-location", deps.ffmpeg(),
      "--max-filesize", String(maxVideoBytes()), "--match-filter", `duration<=${LIMITS.maxVideoSeconds}`,
      "--no-simulate", "--print", "before_dl:TITLE=%(title).120s", "--print", "before_dl:SIZE=%(filesize,filesize_approx)s", "--progress-template", "download:PROGRESS=%(progress.downloaded_bytes)s/%(progress.total_bytes_estimate)s",
      ...(deps.access?.() ?? []), ...extra, "-o", path.join(work, "video.%(ext)s"), "--", url,
    ];
    const child = deps.spawnFn(program, args);
    let title = "", err = "", stalled = false, cancelled = false, last = Date.now();
    const stop = () => (deps.kill ?? ((c: ChildProcess) => c.kill()))(child);
    const timer = setTimeout(stop, deps.totalMs);
    // Nothing heard from yt-dlp for a few minutes: it is stuck (YouTube stopped answering). Stop it and say so.
    const watch = setInterval(() => { if (Date.now() - last > (deps.stallMs ?? 180_000)) { stalled = true; stop(); } }, Math.min(10_000, (deps.stallMs ?? 180_000) / 2));
    const onAbort = () => { cancelled = true; stop(); };
    if (deps.signal?.aborted) onAbort(); else deps.signal?.addEventListener("abort", onAbort, { once: true });
    // yt-dlp downloads the picture and the sound as two streams, each counting from zero: the figures are added up, and the whole size (when YouTube says it) is the total.
    let base = 0, prev = 0, expected = 0, streams = 0;
    child.stdout?.on("data", (d: Buffer) => {
      last = Date.now();
      for (const line of d.toString().split(/\r?\n/)) {
        if (line.startsWith("TITLE=")) title = line.slice(6).trim();
        const size = /^SIZE=(\d+)/.exec(line);
        if (size) expected = Number(size[1]);
        const m = /^PROGRESS=(\d+)\/(\d+|NA)/.exec(line);
        if (m) {
          const cur = Number(m[1]);
          if (cur < prev) base += prev; // within one stream the figure only grows: a smaller one means the next stream started counting again
          prev = cur;
          onProgress?.(base + cur, expected || 0);
        }
        if (/^\[download\] Destination:/.test(line)) { streams++; onPhase?.(streams === 1 ? "Downloading the video…" : "Downloading the sound…"); }
        if (/^\[Merger\]|^\[VideoRemuxer\]/.test(line)) onPhase?.("Joining the video and sound…");
      }
    });
    child.stderr?.on("data", (d: Buffer) => { last = Date.now(); err = (err + d.toString()).slice(-3000); });
    const code = await new Promise<number>((resolve, reject) => { child.on("error", reject); child.on("close", (c) => resolve(c ?? 1)); }).finally(() => { clearTimeout(timer); clearInterval(watch); deps.signal?.removeEventListener("abort", onAbort); });
    if (cancelled) throw new YoutubeError("Download cancelled.");
    if (stalled) throw new YoutubeError("YouTube stopped sending data. Try again, or upload the video file.");
    if (code !== 0) { console.error(`[short-reels] yt-dlp exited ${code}: ${errorLine(err) || err.slice(-300)}`); throw new YoutubeError(explain(err, (deps.access?.() ?? []).length > 0)); }
    const made = (await readdir(work)).find((f) => /^video\.(mp4|mkv|webm)$/i.test(f));
    if (!made) throw new YoutubeError(explain(err, (deps.access?.() ?? []).length > 0));
    const bytes = (await stat(path.join(work, made))).size;
    if (bytes < 1024) throw new YoutubeError("YouTube gave an empty file.");
    try { await rename(path.join(work, made), dest); }
    catch {
      // Another drive (or a lock): copy it instead, and say what went wrong when that fails too.
      try { await copyFile(path.join(work, made), dest); }
      catch (e) { const code = (e as NodeJS.ErrnoException)?.code; throw new YoutubeError(code === "ENOSPC" ? "The server's disk is full, so the video could not be saved. Free some space (delete videos in Media) and try again." : `The video was downloaded but could not be saved on the server${code ? ` (${code})` : ""}.`); }
    }
    const ext = path.extname(made).toLowerCase();
    const baseName = (title.replace(/[^\w.\- ]+/g, "").trim().slice(0, 100)) || "youtube video";
    return { name: `${baseName}${ext}`, ext, bytes };
  } catch (e) {
    await rm(dest, { force: true }).catch(() => undefined);
    if (e instanceof YoutubeError) throw e;
    throw new YoutubeError((e as NodeJS.ErrnoException)?.code === "ENOENT" ? NEEDS_PROGRAM : "The video could not be downloaded from YouTube. Upload the file instead.");
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}
