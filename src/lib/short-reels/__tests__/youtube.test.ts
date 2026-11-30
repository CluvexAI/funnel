// Short Video Reels: a YouTube link, for a video the person owns or may use. The yt-dlp program is replaced by a stand-in: no network, nothing is downloaded.
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "sr-yt-"));
// The temp drive of a test machine may be nearly full: the tests ask for no spare room.
process.env.REELS_DISK_MARGIN_GB = "0"; process.env.REELS_MIN_FREE_GB = "0";
process.env.SHORT_REELS_STORE_PATH = path.join(dir, "sr.json");
process.env.FFMPEG_PATH = path.join(process.cwd(), "node_modules", "ffmpeg-static", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
// One small real video, so what the stand-in program "downloads" is a file that can be checked and kept.
const REAL = path.join(dir, "real.mp4");
spawnSync(process.env.FFMPEG_PATH, ["-y", "-f", "lavfi", "-i", "testsrc=size=160x120:rate=5:duration=3", "-f", "lavfi", "-i", "sine=frequency=300:duration=3", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", REAL]);
vi.spyOn(process, "cwd").mockReturnValue(dir);
mkdirSync(path.join(dir, "uploads"), { recursive: true });

const yt = await import("../youtube");
const link = await import("../link");
const up = await import("../upload");

/** A stand-in yt-dlp: records its arguments, prints a title and progress, writes the video where it was told, and exits with `code`. */
function fakeProgram(opts: { code?: number; stderr?: string; write?: boolean; bytes?: number; /** The first tries meet YouTube's robot check. */ botChecks?: number } = {}) {
  const calls: { cmd: string; args: string[] }[] = [];
  const spawnFn = ((cmd: string, args: string[]) => {
    calls.push({ cmd, args });
    const blocked = calls.length <= (opts.botChecks ?? 0);
    const code = blocked ? 1 : opts.code, stderr = blocked ? "ERROR: [youtube] x: Sign in to confirm you're not a bot." : opts.stderr;
    const ev = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough; kill: () => void };
    ev.stdout = new PassThrough(); ev.stderr = new PassThrough(); ev.kill = () => undefined;
    setTimeout(() => {
      const out = args[args.indexOf("-o") + 1];
      if (opts.write !== false && (code ?? 0) === 0) { if (opts.bytes) writeFileSync(out.replace("%(ext)s", "mp4"), new Uint8Array(opts.bytes).fill(1)); else copyFileSync(REAL, out.replace("%(ext)s", "mp4")); }
      ev.stdout.write("TITLE=My Launch Talk: Week 1?\nSIZE=5000\n[download] Destination: video.f137.mp4\nPROGRESS=1000/5000\nPROGRESS=5000/NA\n[download] Destination: video.f140.m4a\nPROGRESS=800/NA\n[Merger] Merging formats into video.mp4\n");
      if (stderr) ev.stderr.write(stderr);
      ev.emit("close", code ?? 0);
    }, 5);
    return ev;
  }) as unknown as import("../youtube").YtDeps["spawnFn"];
  const deps: import("../youtube").YtDeps = { spawnFn, program: async () => "C:/tools/yt-dlp.exe", totalMs: 60_000, ffmpeg: () => "C:/ffmpeg.exe", retryDelaysMs: [1, 1] };
  return { calls, deps };
}

describe("looking at a YouTube link before downloading", () => {
  const info = { title: "How To Earn 10 Crores Using AI", channel: "Nitin Bajaj", duration: 1133, thumbnail: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hq.jpg", formats: [
    { vcodec: "none", acodec: "mp4a", abr: 128, filesize: 9_000_000 }, { vcodec: "none", acodec: "opus", abr: 48, filesize: 3_000_000 },
    { vcodec: "avc1", acodec: "none", height: 720, filesize: 140_000_000 }, { vcodec: "vp9", acodec: "none", height: 720, filesize: 120_000_000 },
    { vcodec: "avc1", acodec: "none", height: 360, filesize_approx: 42_000_000 }, { vcodec: "avc1", acodec: "none", height: 2160, filesize: 900_000_000 },
  ] };
  const fake = (json: string, code = 0, stderr = "") => {
    const calls: string[][] = [];
    const spawnFn = ((_c: string, args: string[]) => { calls.push(args); const ev = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough; kill: () => void }; ev.stdout = new PassThrough(); ev.stderr = new PassThrough(); ev.kill = () => undefined; setTimeout(() => { ev.stdout.write(json); if (stderr) ev.stderr.write(stderr); ev.emit("close", code); }, 5); return ev; }) as unknown as import("../youtube").YtDeps["spawnFn"];
    return { calls, deps: { spawnFn, program: async () => "yt-dlp", totalMs: 60_000, ffmpeg: () => "ffmpeg", retryDelaysMs: [1, 1] } as import("../youtube").YtDeps };
  };
  it("gives the title, channel, length, picture and each quality with its size (sound included), best first, never above 1080p", async () => {
    const f = fake(JSON.stringify(info));
    const p = await yt.inspectYoutube("https://youtu.be/dQw4w9WgXcQ", f.deps);
    expect(p).toMatchObject({ id: "dQw4w9WgXcQ", title: "How To Earn 10 Crores Using AI", channel: "Nitin Bajaj", durationSec: 1133, thumbnail: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hq.jpg" });
    expect(p.options).toEqual([{ height: 720, sizeBytes: 149_000_000 }, { height: 360, sizeBytes: 51_000_000 }]);
    expect(f.calls[0]).toContain("-J");
    expect(f.calls[0].slice(-2)).toEqual(["--", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"]);
  });
  it("says why a video cannot be read, and refuses what is not one video", async () => {
    await expect(yt.inspectYoutube("https://www.youtube.com/watch?v=dQw4w9WgXcQ", fake("", 1, "ERROR: Private video").deps)).rejects.toThrow(/private/i);
    await expect(yt.inspectYoutube("https://www.youtube.com/playlist?list=PLx", fake("{}").deps)).rejects.toThrow(/not a single video/);
    await expect(yt.inspectYoutube("https://youtu.be/dQw4w9WgXcQ", fake("not json").deps)).rejects.toThrow(/could not be read/);
  });
  it("downloads the quality chosen, and only a sensible one", async () => {
    expect(yt.cleanHeight(720)).toBe(720);
    expect(yt.cleanHeight(4320)).toBe(1080);
    expect(yt.cleanHeight("x; rm")).toBe(1080);
    const f = fakeProgram();
    await yt.downloadYoutube("https://www.youtube.com/watch?v=dQw4w9WgXcQ", path.join(dir, "uploads", "q.part"), undefined, f.deps, undefined, 360);
    expect(f.calls[0].args[f.calls[0].args.indexOf("-f") + 1]).toBe("bv*[height<=360][vcodec^=avc1]+ba[acodec^=mp4a]/bv*[height<=360]+ba/b[height<=360]/b"); // H.264 + AAC first, anything at that height next
  });
});

describe("reading a YouTube address", () => {
  const id = "dQw4w9WgXcQ";
  const p = (u: string) => yt.parseYoutube(new URL(u));
  it("takes one video from a watch, shorts, live, embed or youtu.be address, and makes a clean address of it", () => {
    for (const u of [`https://www.youtube.com/watch?v=${id}&list=PLabc&t=30s`, `https://youtu.be/${id}?si=x`, `https://www.youtube.com/shorts/${id}`, `https://m.youtube.com/live/${id}`, `https://www.youtube.com/embed/${id}`]) {
      expect(p(u), u).toEqual({ ok: true, id, url: `https://www.youtube.com/watch?v=${id}` });
    }
  });
  it("refuses a playlist, a channel and a search page", () => {
    for (const u of ["https://www.youtube.com/playlist?list=PL123", "https://www.youtube.com/@somechannel", "https://www.youtube.com/results?search_query=x", "https://www.youtube.com/watch?v=short"]) expect(p(u), u).toMatchObject({ ok: false, error: expect.stringContaining("single video") });
  });
  it("knows YouTube hosts only", () => {
    expect(yt.isYoutubeHost("www.youtube.com")).toBe(true);
    expect(yt.isYoutubeHost("youtu.be")).toBe(true);
    expect(yt.isYoutubeHost("notyoutube.com")).toBe(false);
    expect(yt.isYoutubeHost("youtube.com.evil.example")).toBe(false);
  });
});

describe("where the program is", () => {
  it("is found from YT_DLP_PATH, the tools folder or the PATH, and is missing when none has it", async () => {
    expect(await yt.ytdlpPath({ YT_DLP_PATH: path.join(dir, "nope.exe") } as unknown as NodeJS.ProcessEnv)).toBeNull();
    const here = path.join(dir, "yt-dlp-here.exe");
    writeFileSync(here, "x");
    expect(await yt.ytdlpPath({ YT_DLP_PATH: here } as unknown as NodeJS.ProcessEnv)).toBe(here);
    expect(await yt.ytdlpPath({} as unknown as NodeJS.ProcessEnv, async () => true)).toBe("yt-dlp");
    expect(await yt.ytdlpPath({} as unknown as NodeJS.ProcessEnv, async () => false)).toBeNull();
    mkdirSync(path.join(dir, ".data", "tools"), { recursive: true });
    const local = path.join(dir, ".data", "tools", process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp");
    writeFileSync(local, "x");
    expect(await yt.ytdlpPath({} as unknown as NodeJS.ProcessEnv, async () => false)).toBe(local);
  });
  it("can be switched off by the admin", () => {
    expect(yt.youtubeEnabled({} as unknown as NodeJS.ProcessEnv)).toBe(true);
    expect(yt.youtubeEnabled({ REELS_YOUTUBE_DOWNLOADS: "off" } as unknown as NodeJS.ProcessEnv)).toBe(false);
  });
});

describe("downloading", () => {
  it("runs one video at a time, with no shell and the address last, names the file from the title and reports progress", async () => {
    const f = fakeProgram();
    const seen: [number, number][] = [];
    const dest = path.join(dir, "uploads", "yt-a.part");
    const phases: string[] = [];
    const out = await yt.downloadYoutube("https://www.youtube.com/watch?v=dQw4w9WgXcQ", dest, (a, b) => seen.push([a, b]), f.deps, (m) => phases.push(m));
    expect(out).toMatchObject({ ext: ".mp4", name: "My Launch Talk Week 1.mp4" });
    expect(out.bytes).toBeGreaterThan(1024);
    expect(existsSync(dest)).toBe(true);
    const { cmd, args } = f.calls[0];
    expect(cmd).toBe("C:/tools/yt-dlp.exe");
    expect(args).toEqual(expect.arrayContaining(["--no-playlist", "--progress", "--js-runtimes", `node:${process.execPath}`, "--ignore-config", "--merge-output-format", "mp4", "--ffmpeg-location", "C:/ffmpeg.exe"]));
    expect(args.slice(-2)).toEqual(["--", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"]);
    expect(args.join(" ")).toContain("height<=1080");
    expect(seen).toEqual([[1000, 5000], [5000, 5000], [5800, 5000]]); // the picture and the sound count from zero each: the amounts add up, and the size comes from SIZE=
    expect(phases).toEqual(["Downloading the video…", "Downloading the sound…", "Joining the video and sound…"]);
  });

  it("says in words why YouTube would not hand the video over, and leaves nothing behind", async () => {
    const dest = path.join(dir, "uploads", "yt-b.part");
    const run = (stderr: string) => yt.downloadYoutube("https://www.youtube.com/watch?v=dQw4w9WgXcQ", dest, undefined, fakeProgram({ code: 1, stderr }).deps);
    await expect(run("ERROR: Sign in to confirm you're not a bot")).rejects.toThrow(/not a robot/);
    await expect(run("ERROR: Private video. Sign in if you've been granted access")).rejects.toThrow(/private/);
    await expect(run("ERROR: Video unavailable")).rejects.toThrow(/not available/);
    await expect(run("ERROR: something odd")).rejects.toThrow(/\(something odd\)\. Upload the file instead/);
    await expect(run("ERROR: [youtube] abc: Requested format is not available")).rejects.toThrow(/no downloadable version/);
    await expect(run("WARNING: No supported JavaScript runtime could be found\nERROR: [youtube] abc: nsig extraction failed")).rejects.toThrow(/yt-dlp-ejs/);
    expect(existsSync(dest)).toBe(false);
  });

  it("explains how to install the program when it is not there", async () => {
    const f = fakeProgram();
    await expect(yt.downloadYoutube("https://www.youtube.com/watch?v=dQw4w9WgXcQ", path.join(dir, "uploads", "x.part"), undefined, { ...f.deps, program: async () => null })).rejects.toThrow(/yt-dlp/);
    expect(f.calls).toHaveLength(0);
  });
});

describe("from the link box to a video the project can use", () => {
  const ytUrl = "https://youtu.be/dQw4w9WgXcQ";
  const wait = async (id: string) => { let st = up.uploadStatus(id); for (let i = 0; i < 100 && st.ok && st.value.state === "downloading"; i++) { await new Promise((r) => setTimeout(r, 20)); st = up.uploadStatus(id); } return st; };

  it("does nothing until the person confirms they own the video", async () => {
    const f = fakeProgram();
    expect(await up.startLinkDownload(ytUrl, Date.now(), undefined, { yt: f.deps })).toMatchObject({ ok: false, error: yt.NEEDS_RIGHTS });
    expect(await up.startLinkDownload(ytUrl, Date.now(), undefined, { confirmRights: false, yt: f.deps })).toMatchObject({ ok: false });
    expect(f.calls).toHaveLength(0);
  });

  it("refuses a playlist even when confirmed, and everything when the admin switched it off", async () => {
    const f = fakeProgram();
    expect(await up.startLinkDownload("https://www.youtube.com/playlist?list=PL1", Date.now(), undefined, { confirmRights: true, yt: f.deps })).toMatchObject({ ok: false, error: expect.stringContaining("single video") });
    process.env.REELS_YOUTUBE_DOWNLOADS = "off";
    try { expect(await up.startLinkDownload(ytUrl, Date.now(), undefined, { confirmRights: true, yt: f.deps })).toMatchObject({ ok: false, error: yt.NOT_ENABLED }); }
    finally { delete process.env.REELS_YOUTUBE_DOWNLOADS; }
    expect(f.calls).toHaveLength(0);
  });

  it("downloads a confirmed video in the background and shows it ready under its title", async () => {
    const f = fakeProgram();
    const s = await up.startLinkDownload(ytUrl, Date.now(), undefined, { confirmRights: true, yt: f.deps });
    if (!s.ok) throw new Error(s.error);
    expect(await wait(s.value.uploadId)).toMatchObject({ ok: true, value: { state: "ready", name: "My Launch Talk Week 1.mp4", mediaId: expect.stringMatching(/^srm/) } });
    expect(f.calls[0].args.slice(-1)[0]).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  });

  it("shows a failed download with the reason", async () => {
    const f = fakeProgram({ code: 1, stderr: "Sign in to confirm you're not a bot" });
    const s = await up.startLinkDownload(ytUrl, Date.now(), undefined, { confirmRights: true, yt: f.deps });
    if (!s.ok) throw new Error(s.error);
    expect(await wait(s.value.uploadId)).toMatchObject({ ok: true, value: { state: "failed", error: expect.stringContaining("not a robot") } });
  });

  it("still sends a direct file link that leads to YouTube away", () => {
    expect(link.checkLink("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toMatchObject({ ok: true, youtube: true });
    expect(link.checkLink("https://cdn.example.com/a.mp4")).toMatchObject({ ok: true, youtube: false });
    expect(link.YOUTUBE_MESSAGE).toMatch(/confirm you own/);
  });

  it("stops a download that goes quiet, and says YouTube stopped sending data", async () => {
    let killed = 0;
    const ev = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough; kill: () => void };
    ev.stdout = new PassThrough(); ev.stderr = new PassThrough(); ev.kill = () => undefined;
    const deps: import("../youtube").YtDeps = { spawnFn: (() => ev) as never, program: async () => "yt-dlp", totalMs: 60_000, ffmpeg: () => "ffmpeg", stallMs: 60, kill: () => { killed++; ev.emit("close", 1); } };
    await expect(yt.downloadYoutube("https://www.youtube.com/watch?v=dQw4w9WgXcQ", path.join(dir, "uploads", "stall.part"), undefined, deps)).rejects.toThrow(/stopped sending data/);
    expect(killed).toBeGreaterThan(0);
  });

  it("is stopped when the person cancels, from the upload that holds it", async () => {
    let killed = 0;
    const ev = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough; kill: () => void };
    ev.stdout = new PassThrough(); ev.stderr = new PassThrough(); ev.kill = () => undefined;
    const deps: import("../youtube").YtDeps = { spawnFn: (() => ev) as never, program: async () => "yt-dlp", totalMs: 60_000, ffmpeg: () => "ffmpeg", stallMs: 60_000, kill: () => { killed++; ev.emit("close", 1); } };
    const s = await up.startLinkDownload("https://youtu.be/dQw4w9WgXcQ", Date.now(), undefined, { confirmRights: true, yt: deps });
    if (!s.ok) throw new Error(s.error);
    await new Promise((r) => setTimeout(r, 30));
    expect(up.uploadStatus(s.value.uploadId)).toMatchObject({ ok: true, value: { state: "downloading" } });
    await up.cancelUpload(s.value.uploadId);
    await new Promise((r) => setTimeout(r, 30));
    expect(killed).toBe(1);
    expect(up.uploadStatus(s.value.uploadId)).toMatchObject({ ok: false, status: 404 });
  });
});

describe("getting past YouTube's robot check", () => {
  it("passes no access options when the admin set none up", () => {
    expect(yt.accessArgs({})).toEqual([]);
    expect(yt.hasAccess({})).toBe(false);
  });

  it("uses a cookies file saved in .data/tools, or the one YT_COOKIES_FILE names", () => {
    const file = path.join(dir, ".data", "tools", "youtube-cookies.txt");
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, "# Netscape HTTP Cookie File\n");
    expect(yt.accessArgs({})).toEqual(["--cookies", file]);
    expect(yt.accessArgs({ YT_COOKIES_FILE: path.join(dir, "missing.txt") })).toEqual([]);
    expect(yt.accessArgs({ YT_COOKIES_FILE: file, YT_COOKIES_FROM_BROWSER: "firefox" })).toEqual(["--cookies", file]); // a file wins over the browser
    rmSync(file);
  });

  it("reads cookies from a named browser and adds a proxy, refusing anything that looks like an extra option", () => {
    expect(yt.accessArgs({ YT_COOKIES_FROM_BROWSER: "firefox", YT_PROXY: "http://u:p@proxy.example:8080" })).toEqual(["--proxy", "http://u:p@proxy.example:8080", "--cookies-from-browser", "firefox"]);
    expect(yt.accessArgs({ YT_COOKIES_FROM_BROWSER: "--exec calc", YT_PROXY: "--exec calc" })).toEqual([]);
  });

  it("sends the access options to yt-dlp, before the address", async () => {
    const f = fakeProgram();
    const dest = path.join(dir, "uploads", "yt-access.part");
    await yt.downloadYoutube("https://www.youtube.com/watch?v=dQw4w9WgXcQ", dest, undefined, { ...f.deps, access: () => ["--cookies", "C:/c.txt"] });
    const args = f.calls[0].args;
    expect(args.indexOf("--cookies")).toBeLessThan(args.indexOf("--"));
    expect(args[args.indexOf("--cookies") + 1]).toBe("C:/c.txt");
  });

  it("tells the admin how to fix the robot check, and that the cookies expired when they were already set", async () => {
    const dest = path.join(dir, "uploads", "yt-bot.part");
    const bot = "ERROR: [youtube] x: Sign in to confirm you're not a bot.";
    await expect(yt.downloadYoutube("https://www.youtube.com/watch?v=dQw4w9WgXcQ", dest, undefined, { ...fakeProgram({ code: 1, stderr: bot }).deps, access: () => [] })).rejects.toThrow(/youtube-cookies\.txt/);
    await expect(yt.downloadYoutube("https://www.youtube.com/watch?v=dQw4w9WgXcQ", dest, undefined, { ...fakeProgram({ code: 1, stderr: bot }).deps, access: () => ["--cookies", "c.txt"] })).rejects.toThrow(/expired/);
    expect(yt.explain("ERROR: 'c.txt' does not look like a Netscape format cookies file", true)).toMatch(/could not be read/);
  });
});

describe("when YouTube's robot check comes and goes", () => {
  const url = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";

  it("waits and tries again, the last time as other YouTube players, and the video still arrives", async () => {
    const f = fakeProgram({ botChecks: 2 });
    const phases: string[] = [];
    const dest = path.join(dir, "uploads", "yt-retry.part");
    const got = await yt.downloadYoutube(url, dest, undefined, f.deps, (m) => phases.push(m));
    expect(got.bytes).toBeGreaterThan(1024);
    expect(existsSync(dest)).toBe(true);
    expect(f.calls).toHaveLength(3);
    expect(f.calls[0].args.join(" ")).not.toContain("player_client");
    expect(f.calls[2].args.join(" ")).toContain("youtube:player_client=");
    expect(phases).toContain("YouTube asked for a robot check. Trying again (1 of 2)…");
  });

  it("gives up after three tries with the robot-check message, leaving nothing behind", async () => {
    const f = fakeProgram({ botChecks: 9 });
    const dest = path.join(dir, "uploads", "yt-retry-fail.part");
    await expect(yt.downloadYoutube(url, dest, undefined, { ...f.deps, access: () => [] })).rejects.toThrow(/not a robot/);
    expect(f.calls).toHaveLength(3);
    expect(existsSync(dest)).toBe(false);
  });

  it("does not try again for other failures, or once the person cancelled", async () => {
    const priv = fakeProgram({ code: 1, stderr: "ERROR: Private video" });
    await expect(yt.downloadYoutube(url, path.join(dir, "uploads", "p.part"), undefined, priv.deps)).rejects.toThrow(/private/);
    expect(priv.calls).toHaveLength(1);
    const ctrl = new AbortController();
    const slow = fakeProgram({ botChecks: 9 });
    const run = yt.downloadYoutube(url, path.join(dir, "uploads", "c.part"), undefined, { ...slow.deps, retryDelaysMs: [60_000, 60_000], signal: ctrl.signal });
    setTimeout(() => ctrl.abort(), 50);
    await expect(run).rejects.toThrow(/cancelled/);
    expect(slow.calls).toHaveLength(1);
  });
});
