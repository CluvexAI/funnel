// Short Video Reels: "Video link". A direct link to a video file is downloaded safely and handled like an upload; a YouTube link is refused with a reason. No network: the downloads come from a stand-in server.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "sr-link-"));
// The temp drive of a test machine may be nearly full: the tests ask for no spare room.
process.env.REELS_DISK_MARGIN_GB = "0"; process.env.REELS_MIN_FREE_GB = "0";
process.env.SHORT_REELS_STORE_PATH = path.join(mkdtempSync(path.join(tmpdir(), "sr-link-store-")), "sr.json");
process.env.FFMPEG_PATH = path.join(process.cwd(), "node_modules", "ffmpeg-static", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
vi.spyOn(process, "cwd").mockReturnValue(dir);
mkdirSync(path.join(dir, "uploads"), { recursive: true });

const link = await import("../link");
const up = await import("../upload");
const store = await import("../store");
const ffmpeg = process.env.FFMPEG_PATH;
const haveFfmpeg = spawnSync(ffmpeg, ["-version"]).status === 0;
let video: Uint8Array;

beforeAll(() => {
  if (!haveFfmpeg) return;
  const f = path.join(dir, "src.mp4");
  const r = spawnSync(ffmpeg, ["-y", "-f", "lavfi", "-i", "testsrc=size=160x120:rate=5:duration=75", "-f", "lavfi", "-i", "sine=frequency=300:duration=75", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", f]);
  if (r.status !== 0) throw new Error(String(r.stderr));
  video = new Uint8Array(readFileSync(f));
}, 120_000);

const res = (body: Uint8Array | string, type: string, status = 200, extra: Record<string, string> = {}) =>
  new Response(typeof body === "string" ? body : (body as BodyInit), { status, headers: { "content-type": type, ...extra } });
const deps = (fetcher: typeof fetch, over: Partial<import("../link").DownloadDeps> = {}): import("../link").DownloadDeps => ({ fetcher, assertHost: async () => undefined, totalMs: 60_000, maxBytes: 10_000_000, ...over });
const dest = () => path.join(dir, `dl-${Math.random().toString(36).slice(2)}.part`);

describe("checking a link", () => {
  it("sends a YouTube address down its own path (it needs the ownership confirmation), and refuses pages of other video sites", () => {
    for (const u of ["https://www.youtube.com/watch?v=abc", "https://youtu.be/abc", "youtube.com/shorts/abc", "https://m.youtube.com/watch?v=abc"]) {
      expect(link.checkLink(u), u).toMatchObject({ ok: true, youtube: true });
    }
    expect(link.checkLink("https://vimeo.com/123")).toMatchObject({ ok: false, error: expect.stringContaining("not a link to the video file") });
    expect(link.checkLink("https://drive.google.com/file/d/1/view")).toMatchObject({ ok: false });
  });

  it("refuses what is not a public web address", () => {
    expect(link.checkLink("")).toMatchObject({ ok: false });
    expect(link.checkLink("ftp://example.com/a.mp4")).toMatchObject({ ok: false });
    expect(link.checkLink("http://localhost/a.mp4")).toMatchObject({ ok: false });
    expect(link.checkLink("https://user:pw@example.com/a.mp4")).toMatchObject({ ok: false });
    expect(link.checkLink("https://example.com:8080/a.mp4")).toMatchObject({ ok: false });
    expect(link.checkLink("https://cdn.example.com/talks/a.mp4")).toMatchObject({ ok: true });
  });
});

describe("downloading", () => {
  const big = new Uint8Array(5000).fill(1);

  it("saves the file, names it from the link, and reports progress", async () => {
    const seen: number[] = [];
    const d = dest();
    const out = await link.downloadVideo(new URL("https://cdn.example.com/talks/My%20Talk.mp4"), d, (n) => seen.push(n), deps((async () => res(big, "video/mp4", 200, { "content-length": "5000" })) as unknown as typeof fetch));
    expect(out).toMatchObject({ ext: ".mp4", bytes: 5000, name: "My Talk.mp4" });
    expect(readFileSync(d).length).toBe(5000);
    expect(seen.at(-1)).toBe(5000);
  });

  it("takes the extension from the content type when the address has none", async () => {
    const out = await link.downloadVideo(new URL("https://cdn.example.com/download?id=7"), dest(), undefined, deps((async () => res(big, "video/webm")) as unknown as typeof fetch));
    expect(out).toMatchObject({ ext: ".webm", name: "download.webm" });
  });

  it("refuses a web page, an error answer, an empty file, and a file over the size cap, and leaves nothing behind", async () => {
    const d = dest();
    await expect(link.downloadVideo(new URL("https://example.com/a.mp4"), d, undefined, deps((async () => res("<html></html>", "text/html")) as unknown as typeof fetch))).rejects.toThrow(/web page, not a video file/);
    await expect(link.downloadVideo(new URL("https://example.com/a.mp4"), d, undefined, deps((async () => res("no", "text/plain", 404)) as unknown as typeof fetch))).rejects.toThrow(/HTTP 404/);
    await expect(link.downloadVideo(new URL("https://example.com/a.mp4"), d, undefined, deps((async () => res(new Uint8Array(10), "video/mp4")) as unknown as typeof fetch))).rejects.toThrow(/empty/);
    await expect(link.downloadVideo(new URL("https://example.com/a.mp4"), d, undefined, deps((async () => res(big, "video/mp4", 200, { "content-length": "99999999" })) as unknown as typeof fetch, { maxBytes: 10_000 }))).rejects.toThrow(/larger than/);
    await expect(link.downloadVideo(new URL("https://example.com/a.mp4"), d, undefined, deps((async () => res(big, "video/mp4")) as unknown as typeof fetch, { maxBytes: 2000 }))).rejects.toThrow(/larger than/);
    expect(existsSync(d)).toBe(false);
  });

  it("checks every redirect: it will not follow one to a private address or to YouTube", async () => {
    const calls: string[] = [];
    const redirect = (to: string) => (async (u: URL | string) => { calls.push(String(u)); return new Response(null, { status: 302, headers: { location: to } }); }) as unknown as typeof fetch;
    await expect(link.downloadVideo(new URL("https://example.com/a.mp4"), dest(), undefined, deps(redirect("http://169.254.169.254/latest"), { assertHost: async (u) => { if (/^169\./.test(u.hostname)) throw new Error("private"); } }))).rejects.toThrow();
    await expect(link.downloadVideo(new URL("https://example.com/a.mp4"), dest(), undefined, deps(redirect("https://www.youtube.com/watch?v=1")))).rejects.toThrow(/leads to YouTube/);
    let hops = 0;
    const loop = (async () => { hops++; return new Response(null, { status: 302, headers: { location: `https://example.com/${hops}.mp4` } }); }) as unknown as typeof fetch;
    await expect(link.downloadVideo(new URL("https://example.com/a.mp4"), dest(), undefined, deps(loop))).rejects.toThrow(/redirects/);
    expect(hops).toBe(5);
  });
});

describe.runIf(haveFfmpeg)("from a link into the Media library", () => {
  it("downloads in the background, shows its state and phase, and the video is in Media when it is ready", async () => {
    const d = deps((async () => res(video, "video/mp4", 200, { "content-length": String(video.length) })) as unknown as typeof fetch, { maxBytes: 50_000_000 });
    const s = await up.startLinkDownload("https://cdn.example.com/talk.mp4", Date.now(), d);
    if (!s.ok) throw new Error(s.error);
    expect(up.uploadStatus(s.value.uploadId)).toMatchObject({ ok: true, value: { state: "downloading", phase: expect.stringContaining("Starting") } });
    let st = up.uploadStatus(s.value.uploadId);
    for (let i = 0; i < 200 && st.ok && st.value.state === "downloading"; i++) { await new Promise((r) => setTimeout(r, 50)); st = up.uploadStatus(s.value.uploadId); }
    expect(st).toMatchObject({ ok: true, value: { state: "ready", name: "talk.mp4", mediaId: expect.stringMatching(/^srm/), received: video.length } });
    const item = st.ok ? store.getMedia(st.value.mediaId) : null;
    expect(item).toMatchObject({ name: "talk.mp4", source: "link", link: "https://cdn.example.com/talk.mp4", width: 160, height: 120, hasAudio: true, sizeBytes: video.length });
    if (item) expect(existsSync(path.join(dir, "uploads", item.file))).toBe(true);
    expect(readdirSync(path.join(dir, "uploads")).filter((f) => f.endsWith(".part"))).toEqual([]);
  }, 120_000);

  it("reports a failed download in words, without a half file; Media keeps it as failed, with the reason", async () => {
    const before = store.listMedia().length;
    const s = await up.startLinkDownload("https://cdn.example.com/page", Date.now(), deps((async () => res("<html>", "text/html")) as unknown as typeof fetch));
    if (!s.ok) throw new Error(s.error);
    let st = up.uploadStatus(s.value.uploadId);
    for (let i = 0; i < 100 && st.ok && st.value.state === "downloading"; i++) { await new Promise((r) => setTimeout(r, 30)); st = up.uploadStatus(s.value.uploadId); }
    expect(st).toMatchObject({ ok: true, value: { state: "failed", error: expect.stringContaining("web page") } });
    expect(await up.finishUpload(s.value.uploadId)).toMatchObject({ ok: false, error: expect.stringContaining("web page") });
    expect(up.uploadStatus(s.value.uploadId)).toMatchObject({ ok: false, status: 404 });
    const failed = store.listMedia().filter((m) => m.status === "failed");
    expect(store.listMedia().length).toBe(before + 1);
    expect(failed[0]).toMatchObject({ source: "link", error: expect.stringContaining("web page"), file: "" });
    expect(readdirSync(path.join(dir, "uploads")).filter((f) => f.endsWith(".part"))).toEqual([]);
    store.deleteMedia(failed[0].id);
  }, 60_000);

  it("refuses a file that downloads but is not a video, and removes it", async () => {
    const s = await up.startLinkDownload("https://cdn.example.com/notvideo.mp4", Date.now(), deps((async () => res(new Uint8Array(5000).fill(3), "video/mp4")) as unknown as typeof fetch));
    if (!s.ok) throw new Error(s.error);
    let st = up.uploadStatus(s.value.uploadId);
    for (let i = 0; i < 200 && st.ok && st.value.state === "downloading"; i++) { await new Promise((r) => setTimeout(r, 50)); st = up.uploadStatus(s.value.uploadId); }
    expect(st).toMatchObject({ ok: true, value: { state: "failed", error: expect.stringContaining("playable") } });
    expect(readdirSync(path.join(dir, "uploads")).filter((f) => f.endsWith(".part"))).toEqual([]);
  }, 60_000);
});
