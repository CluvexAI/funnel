// Content Studio — video editing: spec clamping, the AI plan validator, the built-in planner, and (when ffmpeg is
// available) a real probe → scenes → render round trip on a generated test video.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { ffmpegPath } from "@/lib/content-studio/render";
import { builtinPlans, cleanPlans, frameTimes } from "@/lib/content-studio/video-ai";
import { detectScenes, outputSize, parseProbe, probeVideo, renderEdit, sanitizeSpec } from "@/lib/content-studio/video-edit";

const ffmpegOk = spawnSync(ffmpegPath(), ["-version"], { windowsHide: true }).status === 0;
const dir = mkdtempSync(path.join(tmpdir(), "cs-vid-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("edit spec", () => {
  it("clamps clips to the video and drops tiny or empty ones", () => {
    const s = sanitizeSpec({ clips: [{ start: -5, end: 4 }, { start: 8, end: 8.2 }, { start: 90, end: 500, caption: "  Hello   world " }] }, 100);
    expect(s.clips).toEqual([{ start: 0, end: 4 }, { start: 90, end: 100, caption: "Hello world" }]);
    expect(s.aspect).toBe("9:16");
  });
  it("refuses an edit with nothing to keep", () => {
    expect(() => sanitizeSpec({ clips: [{ start: 3, end: 3 }] }, 60)).toThrow(/at least one/i);
  });
  it("caps the total length", () => {
    const s = sanitizeSpec({ clips: [{ start: 0, end: 150 }, { start: 150, end: 300 }] }, 400);
    expect(s.clips.reduce((n, c) => n + c.end - c.start, 0)).toBeLessThanOrEqual(180);
  });
  it("sizes outputs for each shape", () => {
    expect(outputSize("9:16", { width: 1920, height: 1080 })).toEqual({ w: 1080, h: 1920 });
    expect(outputSize("original", { width: 3840, height: 2160 })).toEqual({ w: 1920, h: 1080 });
  });
  it("reads ffmpeg's probe text", () => {
    const p = parseProbe("  Duration: 00:01:05.50, start: 0.0\n  Stream #0:0: Video: h264 (High), yuv420p, 1920x1080 [SAR 1:1], 30 fps\n  Stream #0:1: Audio: aac, 44100 Hz");
    expect(p).toMatchObject({ width: 1920, height: 1080, hasAudio: true });
    expect(p!.durationSec).toBeCloseTo(65.5);
  });
});

describe("AI editor plans", () => {
  it("keeps valid reels, clamps times and drops junk", () => {
    const plans = cleanPlans({ reels: [{ title: "Tip one", clips: [{ start: 10, end: 20, caption: "Do this first" }, { start: 500, end: 600 }] }, { title: "bad", clips: [] }, "nonsense"] }, 120, 30);
    expect(plans).toHaveLength(1);
    expect(plans[0].clips).toEqual([{ start: 10, end: 20, caption: "Do this first" }]);
  });
  it("holds the model to the target length", () => {
    const plans = cleanPlans({ reels: [{ title: "Long", clips: [{ start: 0, end: 20 }, { start: 30, end: 50 }, { start: 60, end: 80 }] }] }, 200, 30);
    expect(plans[0].clips.length).toBeLessThan(3);
  });
  it("the built-in planner spreads reels across a long video", () => {
    const plans = builtinPlans({ instruction: "", mode: "reels", targetSeconds: 20, count: 3, durationSec: 600, scenes: [30, 80, 150, 260, 330, 420, 500], frames: [] });
    expect(plans).toHaveLength(3);
    expect(plans[0].clips[0].start).toBeLessThan(200);
    expect(plans[2].clips[0].start).toBeGreaterThanOrEqual(400);
    for (const p of plans) expect(p.clips.reduce((n, c) => n + c.end - c.start, 0)).toBeLessThanOrEqual(20.01);
  });
  it("chooses a bounded number of preview frames", () => {
    expect(frameTimes(3600, []).length).toBeLessThanOrEqual(12);
    expect(frameTimes(30, []).length).toBeGreaterThanOrEqual(3);
  });
});

describe.skipIf(!ffmpegOk)("real ffmpeg round trip", () => {
  const src = path.join(dir, "src.mp4");
  it("probes, finds scene cuts and renders a captioned 9:16 edit from two clips", async () => {
    // 12 s test video: 3 coloured blocks (hard cuts at 4 s and 8 s) with a tone.
    const made = spawnSync(
      ffmpegPath(),
      ["-y", "-f", "lavfi", "-i", "color=c=red:s=640x360:d=4:r=25", "-f", "lavfi", "-i", "color=c=blue:s=640x360:d=4:r=25", "-f", "lavfi", "-i", "color=c=green:s=640x360:d=4:r=25", "-f", "lavfi", "-i", "sine=frequency=440:duration=12",
        "-filter_complex", "[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]", "-map", "[v]", "-map", "3:a", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", src],
      { windowsHide: true },
    );
    expect(made.status).toBe(0);
    const probe = await probeVideo(src);
    expect(probe.durationSec).toBeGreaterThan(11);
    expect(probe).toMatchObject({ width: 640, height: 360, hasAudio: true });
    const scenes = await detectScenes(src, probe.durationSec);
    expect(scenes.some((t) => Math.abs(t - 4) < 1)).toBe(true);

    let out;
    try {
      out = await renderEdit(src, { clips: [{ start: 0, end: 3, caption: "First part" }, { start: 8, end: 11 }], aspect: "9:16", fit: "blur" }, probe);
    } catch (e) {
      // Captions need the sharp image engine; without it the same edit must still work caption-free.
      expect(String(e)).toMatch(/sharp/i);
      out = await renderEdit(src, { clips: [{ start: 0, end: 3 }, { start: 8, end: 11 }], aspect: "9:16", fit: "blur" }, probe);
    }
    expect(out.width).toBe(1080);
    expect(out.height).toBe(1920);
    expect(out.durationMs).toBe(6000);
    expect(out.bytes.length).toBeGreaterThan(1000);
  }, 120_000);
});
