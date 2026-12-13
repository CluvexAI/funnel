// Quick Studio > Long video: joins the scene clips into one MP4 with ffmpeg (ffmpeg-static or FFMPEG_PATH). Clips from different models differ in size, frame
// rate and whether they have sound, so each is made the same first (one size, 30 fps, stereo audio, silence when it has none), then they are joined without
// being encoded again. Server only.

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mustRun, probeVideo } from "@/lib/content-studio/video-edit";

export const SIZES: Record<"16:9" | "9:16" | "1:1", [number, number]> = { "16:9": [1280, 720], "9:16": [720, 1280], "1:1": [720, 720] };

/** The ffmpeg arguments that make one clip the common format. `seconds` bounds the silence added to a clip with no sound. */
export function segmentArgs(file: string, out: string, aspect: keyof typeof SIZES, hasAudio: boolean, seconds: number): string[] {
  const [W, H] = SIZES[aspect];
  const args = ["-y", "-i", file];
  if (!hasAudio) args.push("-f", "lavfi", "-t", seconds.toFixed(2), "-i", "anullsrc=channel_layout=stereo:sample_rate=44100");
  args.push(
    "-filter_complex", `[0:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=30,format=yuv420p[v]${hasAudio ? ";[0:a]aresample=44100,aformat=channel_layouts=stereo[a]" : ""}`,
    "-map", "[v]", "-map", hasAudio ? "[a]" : "1:a",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-r", "30",
    "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2", "-t", seconds.toFixed(2), "-movflags", "+faststart", out,
  );
  return args;
}

export interface Joined { bytes: Buffer; durationSec: number }

/** Joins the clip files (local paths, in order). Throws with a plain reason when a clip cannot be read or ffmpeg fails. */
export async function joinClips(files: string[], aspect: keyof typeof SIZES, onProgress?: (done: number, total: number) => void): Promise<Joined> {
  if (!files.length) throw new Error("There are no clips to join.");
  const dir = await mkdtemp(path.join(tmpdir(), "av-long-"));
  try {
    const segs: string[] = [];
    let total = 0;
    for (let i = 0; i < files.length; i++) {
      const probe = await probeVideo(files[i]);
      const seg = `seg${i}.mp4`;
      await mustRun(segmentArgs(files[i], seg, aspect, probe.hasAudio, probe.durationSec), dir);
      total += probe.durationSec;
      segs.push(seg);
      onProgress?.(i + 1, files.length);
    }
    let out = segs[0];
    if (segs.length > 1) {
      await writeFile(path.join(dir, "list.txt"), segs.map((s) => `file '${s}'`).join("\n"));
      out = "out.mp4";
      await mustRun(["-y", "-f", "concat", "-safe", "0", "-i", "list.txt", "-c", "copy", "-movflags", "+faststart", out], dir);
    }
    return { bytes: await readFile(path.join(/*turbopackIgnore: true*/ dir, out)), durationSec: Math.round(total * 10) / 10 };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
