// Short Video Reels: the chunked upload of the long video: in-order chunks, the size check, and the check that the file is a real video of a usable length (with the real ffmpeg).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "sr-upload-"));
// The temp drive of a test machine may be nearly full: the tests ask for no spare room.
process.env.REELS_DISK_MARGIN_GB = "0"; process.env.REELS_MIN_FREE_GB = "0";
process.env.SHORT_REELS_STORE_PATH = path.join(mkdtempSync(path.join(tmpdir(), "sr-up-store-")), "sr.json");
process.env.FFMPEG_PATH = path.join(process.cwd(), "node_modules", "ffmpeg-static", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
vi.spyOn(process, "cwd").mockReturnValue(dir);

const up = await import("../upload");
const store = await import("../store");
const ffmpeg = process.env.FFMPEG_PATH;
const haveFfmpeg = spawnSync(ffmpeg, ["-version"]).status === 0;
let long: Uint8Array, short: Uint8Array;

beforeAll(() => {
  if (!haveFfmpeg) return;
  mkdirSync(path.join(dir, "src"), { recursive: true });
  const make = (name: string, seconds: number) => {
    const f = path.join(dir, "src", name);
    const r = spawnSync(ffmpeg, ["-y", "-f", "lavfi", "-i", `testsrc=size=160x120:rate=5:duration=${seconds}`, "-f", "lavfi", "-i", `sine=frequency=300:duration=${seconds}`, "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", f]);
    if (r.status !== 0) throw new Error(String(r.stderr));
    return new Uint8Array(readFileSync(f));
  };
  long = make("long.mp4", 75);
  short = make("short.mp4", 20);
}, 120_000);

const send = async (bytes: Uint8Array, name: string, chunk: number) => {
  const s = await up.startUpload({ name, size: bytes.length });
  if (!s.ok) throw new Error(s.error);
  for (let i = 0; i * chunk < bytes.length; i++) {
    const r = await up.addChunk(s.value.uploadId, i, bytes.slice(i * chunk, (i + 1) * chunk));
    if (!r.ok) throw new Error(r.error);
  }
  return s.value.uploadId;
};

describe("starting an upload", () => {
  it("accepts only video files of a real size", async () => {
    expect(await up.startUpload({ name: "notes.pdf", size: 5_000_000 })).toMatchObject({ ok: false });
    expect(await up.startUpload({ name: "a.mp4", size: 10 })).toMatchObject({ ok: false });
    expect(await up.startUpload({ name: "a.mp4", size: 900 * 1024 ** 3 })).toMatchObject({ ok: false, status: 413 });
    const ok = await up.startUpload({ name: "../../evil/talk.MP4", size: 5_000_000 });
    expect(ok).toMatchObject({ ok: true, value: { chunkBytes: 52_428_800 } });
    if (ok.ok) await up.cancelUpload(ok.value.uploadId);
  });
});

describe("chunks", () => {
  it("must come in order, and not be more than the file said", async () => {
    const s = await up.startUpload({ name: "a.mp4", size: 3000 });
    if (!s.ok) throw new Error("x");
    expect(await up.addChunk(s.value.uploadId, 1, new Uint8Array(10))).toMatchObject({ ok: false, status: 409 }); // chunk 0 first
    expect(await up.addChunk(s.value.uploadId, 0, new Uint8Array(0))).toMatchObject({ ok: false });
    expect(await up.addChunk(s.value.uploadId, 0, new Uint8Array(1000))).toMatchObject({ ok: true, value: { received: 1000 } });
    expect(await up.addChunk(s.value.uploadId, 1, new Uint8Array(9000))).toMatchObject({ ok: false, status: 413 });
    expect(await up.addChunk("nope", 0, new Uint8Array(5))).toMatchObject({ ok: false, status: 404 });
    await up.cancelUpload(s.value.uploadId);
  });
});

describe.runIf(haveFfmpeg)("finishing: the video goes into the Media library", () => {
  it("checks the video, names the file, reads its length and size, and adds it to Media", async () => {
    const id = await send(long, "My Talk.mp4", 20_000);
    const out = await up.finishUpload(id);
    expect(out).toMatchObject({ ok: true, value: { name: "My Talk.mp4", width: 160, height: 120, hasAudio: true, source: "upload", sizeBytes: long.length } });
    if (!out.ok) return;
    expect(out.value.durationSec).toBeGreaterThan(74);
    expect(out.value.file).toMatch(/^reel-src-.*\.mp4$/);
    expect(existsSync(path.join(dir, "uploads", out.value.file))).toBe(true);
    expect(readdirSync(path.join(dir, "uploads")).filter((f) => f.endsWith(".part"))).toEqual([]);
    expect(store.listMedia().map((m) => m.id)).toContain(out.value.id);
    expect(up.uploadStatus(id)).toMatchObject({ ok: true, value: { state: "ready", mediaId: out.value.id } });
    expect(await up.finishUpload(id)).toMatchObject({ ok: false, status: 409 }); // once is enough
  }, 120_000);

  it("keeps a short video too: the library takes any video, and a project asks for a minute", async () => {
    const id = await send(short, "short.mp4", 20_000);
    expect(await up.finishUpload(id)).toMatchObject({ ok: true, value: { name: "short.mp4" } });
  }, 120_000);

  it("refuses an incomplete upload and a file that is not a video, and deletes them", async () => {
    const half = await up.startUpload({ name: "half.mp4", size: long.length });
    if (!half.ok) throw new Error("x");
    await up.addChunk(half.value.uploadId, 0, long.slice(0, 5000));
    expect(await up.finishUpload(half.value.uploadId)).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("incomplete") });
    const junk = new Uint8Array(5000).fill(7);
    const j = await send(junk, "junk.mp4", 5000);
    expect(await up.finishUpload(j)).toMatchObject({ ok: false, error: expect.stringContaining("playable") });
    expect(readdirSync(path.join(dir, "uploads")).filter((f) => f.endsWith(".part"))).toEqual([]);
    expect(await up.finishUpload(j)).toMatchObject({ ok: false, status: 404 }); // gone
  }, 120_000);
});

describe("disk space", () => {
  it("reports the disk, and refuses a file the disk could not hold", async () => {
    const d = await up.diskInfo();
    expect(d.freeBytes).toBeGreaterThan(0);
    expect(d.totalBytes).toBeGreaterThanOrEqual(d.freeBytes);
    const huge = await up.startUpload({ name: "a.mp4", size: Math.floor(d.freeBytes * 2) }); // twice what is free
    expect(huge).toMatchObject({ ok: false, error: expect.stringContaining("room for that video") });
  });
});
