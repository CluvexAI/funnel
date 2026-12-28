// Puts a real (tiny) video together with the ffmpeg of this machine: two scenes with a made-up voice, then checks the file is a playable video
// of about the right length with sound. No network, no browser.

import { mkdtemp, rm, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { capture, probeVideo } from "@/lib/content-studio/video-edit";
import { ffmpegPath } from "@/lib/content-studio/render";
import { composeVideo } from "../compose";
import { presenterPng, serviceCardPng } from "../cards";

const haveFfmpeg = ffmpegPath() === "ffmpeg" ? true : existsSync(ffmpegPath());

async function tone(seconds: number): Promise<Buffer> {
  const dir = await mkdtemp(path.join(tmpdir(), "vsl-tone-"));
  try {
    const out = path.join(dir, "t.mp3");
    const r = await capture(["-y", "-f", "lavfi", "-t", String(seconds), "-i", "sine=frequency=440:sample_rate=44100", "-c:a", "libmp3lame", out]);
    if (r.code !== 0) throw new Error(r.stderr.slice(-300));
    return await readFile(out);
  } finally { await rm(dir, { recursive: true, force: true }); }
}

describe.skipIf(!haveFfmpeg)("composeVideo (real ffmpeg)", () => {
  it("makes one playable video with sound from two scenes and an end card, with captions in step", async () => {
    const shot = await sharp({ create: { width: 1280, height: 720, channels: 3, background: "#fdf3df" } }).png().toBuffer();
    const card = await serviceCardPng({ name: "Local Growth Plan", promise: "We run your Google profile.", howItWorks: "We update your profile every week.", benefits: ["Fresh photos", "More reviews"], price: "from ₹4,999 a month" });
    const bubble = await presenterPng("Mira (AI)", null);
    const progress: number[] = [];
    const out = await composeVideo(
      { scenes: [{ id: "a", text: "This is the first problem the audit found for you.", picture: shot, audio: [await tone(1.2)] }, { id: "b", text: "Here is how we fix it for you.", picture: card, audio: [await tone(0.8), await tone(0.8)] }], presenterPng: bubble, ctaText: "Get started", brandColor: "#6366F1" },
      (done) => progress.push(done),
    );
    const dir = await mkdtemp(path.join(tmpdir(), "vsl-out-"));
    try {
      const f = path.join(dir, "o.mp4");
      await (await import("node:fs/promises")).writeFile(f, out.bytes);
      const p = await probeVideo(f);
      expect(p.hasAudio).toBe(true);
      expect(p.width).toBe(1280);
      expect(p.height).toBe(720);
      // 1.2 + 1.6 seconds of speech, a little silence after each scene, and a 3 second end card
      expect(p.durationSec).toBeGreaterThan(5.5);
      expect(p.durationSec).toBeLessThan(9.5);
      expect(Math.abs(out.durationSec - p.durationSec)).toBeLessThan(0.6);
    } finally { await rm(dir, { recursive: true, force: true }); }
    expect(out.srt).toContain("-->");
    expect(out.srt).toContain("first problem");
    expect(progress.at(-1)).toBe(3);
  }, 120_000);

  it("refuses to make a video with nothing in it", async () => {
    await expect(composeVideo({ scenes: [], presenterPng: Buffer.from(""), ctaText: "x", brandColor: "#000000" })).rejects.toThrow(/no scenes/i);
  });
});
