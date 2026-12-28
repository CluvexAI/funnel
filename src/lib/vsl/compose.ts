// VSL, Agent 2: puts the video together with ffmpeg. For each scene a picture of the report (or the service card) moves slowly while the presenter's voice
// speaks, with the presenter's round picture, the "AI presenter" label and captions on top. The scenes, then an end card with the call to action, are joined
// into one MP4 with an .srt of the captions. Server only.

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { capture, mustRun } from "@/lib/content-studio/video-edit";
import { captionChunks, endCardArgs, endCardPng, overlayArgs, srtOf, type CaptionChunk } from "@/lib/ai-video/ugc/compose";
import { joinClips } from "@/lib/ai-video/quick/join";
import { H, W, captionBarPng } from "./cards";

export interface SceneInput {
  id: string;
  text: string;
  /** The picture shown, full frame. */
  picture: Buffer;
  /** The spoken lines of the scene as MP3 files' bytes, in order. */
  audio: Buffer[];
}
export interface ComposeJob { scenes: SceneInput[]; presenterPng: Buffer; ctaText: string; brandColor: string }
export interface Composed { bytes: Buffer; srt: string; durationSec: number }

const ENC = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-r", "30"];
const AUD = ["-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2"];
/** Silence left after the last word of a scene, in seconds. */
const TAIL = 0.45;
/** Words of a caption shown at one time. */
const WORDS_PER_CAPTION = 9;

/** Seconds of an audio file, read from ffmpeg's own report. */
export async function audioSeconds(file: string): Promise<number> {
  const r = await capture(["-hide_banner", "-i", file]);
  const d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(r.stderr);
  if (!d) throw new Error("A recorded line could not be read.");
  return Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]);
}

/** ffmpeg arguments for the moving picture of one scene: a slow drift across a slightly enlarged copy, over the scene's audio. Pure, so the filter is tested. */
export function motionArgs(picture: string, audio: string, out: string, seconds: number, index = 0): string[] {
  const d = seconds.toFixed(2);
  const dir = index % 2 === 0 ? "t" : `(${d}-t)`; // alternate the direction so neighbouring scenes do not all drift the same way
  const vf = `[0:v]scale=${Math.round(W * 1.06)}:${Math.round(H * 1.06)},crop=${W}:${H}:x='(in_w-out_w)*${dir}/${d}':y='(in_h-out_h)*${dir}/(${d}*2)',setsar=1,format=yuv420p[v];[1:a]apad=pad_dur=${TAIL}[a]`;
  return ["-y", "-loop", "1", "-framerate", "30", "-i", picture, "-i", audio, "-filter_complex", vf, "-map", "[v]", "-map", "[a]", ...ENC, ...AUD, "-t", d, "-movflags", "+faststart", out];
}

export const concatAudioArgs = (list: string, out: string): string[] => ["-y", "-f", "concat", "-safe", "0", "-i", list, "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2", out];

export type Progress = (done: number, total: number) => void;

export async function composeVideo(job: ComposeJob, onProgress?: Progress): Promise<Composed> {
  if (!job.scenes.length) throw new Error("There are no scenes to put together.");
  const dir = await mkdtemp(path.join(tmpdir(), "vsl-video-"));
  try {
    await writeFile(path.join(dir, "presenter.png"), job.presenterPng);
    const files: string[] = [];
    const cues: CaptionChunk[] = [];
    let t = 0;
    const total = job.scenes.length + 1;
    for (let i = 0; i < job.scenes.length; i++) {
      const s = job.scenes[i];
      await writeFile(path.join(dir, `pic${i}.png`), s.picture);
      // all the spoken lines of the scene as one audio file
      const parts: string[] = [];
      for (let k = 0; k < s.audio.length; k++) { await writeFile(path.join(dir, `a${i}_${k}.mp3`), s.audio[k]); parts.push(`file 'a${i}_${k}.mp3'`); }
      await writeFile(path.join(dir, `list${i}.txt`), parts.join("\n"));
      await mustRun(concatAudioArgs(`list${i}.txt`, `voice${i}.m4a`), dir);
      const spoken = await audioSeconds(path.join(dir, `voice${i}.m4a`));
      const len = spoken + TAIL;
      await mustRun(motionArgs(`pic${i}.png`, `voice${i}.m4a`, `base${i}.mp4`, len, i), dir);
      const chunks = captionChunks(s.text, spoken, WORDS_PER_CAPTION, t);
      cues.push(...chunks);
      const overlays: { png: string; start?: number; end?: number }[] = [{ png: "presenter.png" }];
      for (let k = 0; k < chunks.length; k++) {
        await writeFile(path.join(dir, `cap${i}_${k}.png`), await captionBarPng(chunks[k].text, W, H));
        overlays.push({ png: `cap${i}_${k}.png`, start: chunks[k].start - t, end: chunks[k].end - t });
      }
      await mustRun(overlayArgs(`base${i}.mp4`, `scene${i}.mp4`, overlays, len), dir);
      files.push(path.join(dir, `scene${i}.mp4`));
      t += len;
      onProgress?.(i + 1, total);
    }
    await writeFile(path.join(dir, "card.png"), await endCardPng(job.ctaText, W, H));
    await mustRun(endCardArgs(job.brandColor.replace("#", "0x"), "card.png", "end.mp4", 3, W, H), dir);
    files.push(path.join(dir, "end.mp4"));
    t += 3;
    const joined = await joinClips(files, "16:9");
    onProgress?.(total, total);
    return { bytes: joined.bytes, srt: srtOf(cues), durationSec: Math.round(joined.durationSec * 10) / 10 };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
