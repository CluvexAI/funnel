// Short Video Reels: the built-in renderer on a real (generated) video, with the real ffmpeg: a 9:16 file of the right length with captions burned in, dead air cut out and the zoom applied.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "sr-render-"));
// The bundled ffmpeg is found from the real working directory, so it is named before the folder of the test is made the working directory.
process.env.FFMPEG_PATH = path.join(process.cwd(), "node_modules", "ffmpeg-static", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
vi.spyOn(process, "cwd").mockReturnValue(dir);

const { ffmpegPath } = await import("@/lib/content-studio/render");
const { ffmpegProvider, filterGraph, toAss, assTime } = await import("../render");
const { buildSpec } = await import("../spec");
const { probeVideo } = await import("@/lib/content-studio/video-edit");

const ffmpeg = ffmpegPath();
const haveFfmpeg = spawnSync(ffmpeg, ["-version"]).status === 0;

/** 24 words, 0.5 s each from 2.0 s, with a 3-second pause in the middle. */
const words = Array.from({ length: 40 }, (_, i) => {
  const base = 2 + i * 0.5 + (i >= 20 ? 3 : 0);
  return { w: i % 8 === 7 ? `word${i}.` : i === 25 ? "90%" : `word${i}`, start: base, end: base + 0.4 };
});

beforeAll(() => {
  if (!haveFfmpeg) return;
  const up = path.join(dir, "uploads");
  spawnSync(process.execPath, ["-e", `require('fs').mkdirSync(${JSON.stringify(up)},{recursive:true})`]);
  const r = spawnSync(ffmpeg, ["-y", "-f", "lavfi", "-i", "testsrc=size=640x360:rate=15:duration=24", "-f", "lavfi", "-i", "sine=frequency=440:duration=24", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", path.join(up, "source.mp4")]);
  if (r.status !== 0) throw new Error(String(r.stderr));
}, 120_000);

describe("the subtitle file", () => {
  it("shows the whole phrase with only the spoken word highlighted, and the top-text bar", () => {
    const spec = buildSpec({ source: "source.mp4", start: 2, end: 22, words, copy: { topText: "Why most launches fail in week one for sure now", hookText: "" } });
    const out = toAss(spec);
    expect(out).toContain("Style: Top");
    expect(out).toMatch(/Dialogue: 2,0:00:00\.00,0:00:04\.00,Top,.*WHY MOST LAUNCHES FAIL IN WEEK ONE/);
    expect(out).not.toContain("FOR SURE NOW"); // the top text is at most 8 words
    const caps = out.split("\n").filter((l) => l.includes(",Cap,"));
    expect(caps.length).toBe(spec.captions.chunks.flatMap((c) => c.words).length); // one event per word
    expect(caps[0]).toContain("{\\c&H00A6B4FF&}"); // the highlight colour, in the order a subtitle file wants it
    expect(assTime(61.234)).toBe("0:01:01.23");
  });
});

describe("caption styles and shapes", () => {
  const spec = (over: object = {}) => buildSpec({ source: "source.mp4", start: 2, end: 22, words, copy: { topText: "Why launches fail", hookText: "" }, ...over });
  it("draws the chosen look: its colours, a block around the spoken word for a stamp style, and nothing for None", () => {
    const gold = toAss(spec({ captionStyle: "retro-gold" }));
    expect(gold).toContain("{\\c&H0015CCFA&}"); // #FACC15 in the order a subtitle file wants it
    const stamp = toAss(spec({ captionStyle: "stamp-red" }));
    expect(stamp).toMatch(/\{\\c&H00FFFFFF&\\3c&H002626DC&\\bord12\}/); // white word on a red block
    const none = toAss(spec({ captionStyle: "none" }));
    expect(none.split("\n").filter((l) => l.includes(",Cap,") && l.startsWith("Dialogue"))).toHaveLength(0);
    expect(none).toContain(",Top,"); // the top text is still drawn
  });
  it("makes the canvas and the margins for the shape: tall, wide or square", () => {
    expect(spec().canvas).toMatchObject({ w: 1080, h: 1920 });
    expect(spec({ format: "16:9" }).canvas).toMatchObject({ w: 1920, h: 1080 });
    expect(spec({ format: "1:1" }).canvas).toMatchObject({ w: 1080, h: 1080 });
    expect(toAss(spec({ format: "16:9" }))).toContain("PlayResX: 1920");
    expect(toAss(spec({ format: "16:9" }))).toMatch(/Style: Cap,Arial,56,.*,90,1$/m); // wide: the captions sit near the bottom
    expect(toAss(spec())).toMatch(/Style: Cap,Arial,78,.*,430,1$/m); // tall: clear of the app interface
  });
});

describe.runIf(haveFfmpeg)("the renderer", () => {
  it("renders a wide and a square reel with a stamp style, at the size asked for", async () => {
    for (const [format, size] of [["16:9", { w: 1920, h: 1080 }], ["1:1", { w: 1080, h: 1080 }]] as const) {
      const sp = buildSpec({ source: "source.mp4", start: 2, end: 12, words, copy: { topText: "Why launches fail", hookText: "" }, format, captionStyle: "stamp-red", zoom: false });
      const out = await ffmpegProvider.render(sp, `reel-${format.replace(":", "x")}.mp4`);
      const p = await probeVideo(path.join(dir, "uploads", out.file));
      expect({ w: p.width, h: p.height }).toEqual(size);
    }
  }, 180_000);

  it("cuts a 9:16 reel of the right length with captions, dead air removed and a zoom", async () => {
    const spec = buildSpec({ source: "source.mp4", start: 2, end: 22, words, copy: { topText: "Why launches fail", hookText: "" } });
    expect(spec.cuts.length).toBe(1); // the 3-second pause
    expect(spec.reframe.zoomBeats.length).toBeGreaterThan(0);
    const out = await ffmpegProvider.render(spec, "reel-test.mp4");
    const file = path.join(dir, "uploads", out.file);
    expect(existsSync(file)).toBe(true);
    const p = await probeVideo(file);
    expect({ w: p.width, h: p.height }).toEqual({ w: 1080, h: 1920 });
    expect(Math.abs(p.durationSec - spec.length)).toBeLessThan(0.6);
    expect(p.hasAudio).toBe(true);
    expect(readFileSync(file).length).toBeGreaterThan(20_000);
  }, 120_000);

  it("keeps the whole picture over a blurred copy when asked, and works on a video with no sound", async () => {
    const up = path.join(dir, "uploads");
    spawnSync(ffmpeg, ["-y", "-f", "lavfi", "-i", "testsrc=size=640x360:rate=15:duration=12", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", path.join(up, "silent.mp4")]);
    const w2 = Array.from({ length: 20 }, (_, i) => ({ w: `w${i}`, start: 1 + i * 0.5, end: 1.4 + i * 0.5 }));
    const spec = buildSpec({ source: "silent.mp4", start: 1, end: 11, words: w2, copy: { topText: "Quiet one", hookText: "" }, mode: "blur-fit", zoom: false });
    const out = await ffmpegProvider.render(spec, "reel-silent.mp4");
    const p = await probeVideo(path.join(up, out.file));
    expect({ w: p.width, h: p.height }).toEqual({ w: 1080, h: 1920 });
    expect(p.hasAudio).toBe(true); // a silent track is added so every platform accepts it
  }, 120_000);

  it("makes a cover with the title over a frame, tall and wide, and picks a frame", async () => {
    const t = await ffmpegProvider.bestFrame("source.mp4", 2, 20);
    expect(t).toBeGreaterThanOrEqual(2);
    const a = await ffmpegProvider.thumbnail({ source: "source.mp4", at: t, title: "Why launches fail", saveAs: "thumb-test.jpg" });
    const b = await ffmpegProvider.thumbnail({ source: "source.mp4", at: t, title: "Why launches fail", wide: true, saveAs: "thumb-wide-test.jpg" });
    const sharp = (await import("sharp")).default;
    expect(await sharp(path.join(dir, "uploads", a.file)).metadata()).toMatchObject({ width: 1080, height: 1920 });
    expect(await sharp(path.join(dir, "uploads", b.file)).metadata()).toMatchObject({ width: 1280, height: 720 });
  }, 120_000);
});

describe("the filter graph", () => {
  it("names the cuts and the zoom in the filters, and normalises the sound", () => {
    const spec = buildSpec({ source: "source.mp4", start: 2, end: 22, words, copy: { topText: "x y z", hookText: "" } });
    const g = filterGraph(spec, true).filter;
    expect(g).toContain("select='not(between(t,");
    expect(g).toContain("eval=frame");
    expect(g).toContain("subtitles=reel.ass");
    expect(g).toContain("loudnorm");
    expect(filterGraph(spec, false).map).toEqual(["-map", "[v]"]);
  });
});
