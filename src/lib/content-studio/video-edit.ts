// Content Studio — video editing engine (server only). Everything runs on ffmpeg (ffmpeg-static or FFMPEG_PATH):
// probe a video, find its scene cuts, grab preview frames, and render an edit (trim, join clips, crop to
// 9:16 / 1:1 / 4:5, burn in captions). The AI editor (video-ai.ts) only DECIDES the edit; this file does the work,
// so a plan from Claude can never do more than the spec below allows.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ensureLocalUpload, uploadDir } from "@/lib/uploads/storage";
import { wrap } from "./creative";
import { ffmpegPath, renderPng, RenderUnavailable } from "./render";

export interface EditClip {
  /** Seconds into the SOURCE video. */
  start: number;
  end: number;
  /** Optional caption burned in over the whole clip. */
  caption?: string;
}

export type Aspect = "9:16" | "1:1" | "4:5" | "original";

export interface EditSpec {
  clips: EditClip[];
  aspect: Aspect;
  /** crop = fill the frame; blur = keep the whole picture over a blurred copy of itself. */
  fit: "crop" | "blur";
  mute?: boolean;
}

export interface ProbeResult {
  durationSec: number;
  width: number;
  height: number;
  hasAudio: boolean;
}

export const MAX_OUTPUT_SECONDS = 180;
export const MIN_CLIP_SECONDS = 0.5;

export function capture(args: string[], cwd?: string): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath(), args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true, cwd });
    let err = "";
    p.stderr.on("data", (d: Buffer) => {
      err += d.toString();
      if (err.length > 3_000_000) err = err.slice(-1_500_000);
    });
    p.on("error", (e: NodeJS.ErrnoException) =>
      reject(e.code === "ENOENT" ? new RenderUnavailable("ffmpeg not found — run npm install (adds ffmpeg-static) or set FFMPEG_PATH.") : e),
    );
    p.on("close", (code) => resolve({ code: code ?? 1, stderr: err }));
  });
}

export async function mustRun(args: string[], cwd?: string): Promise<void> {
  const r = await capture(args, cwd);
  if (r.code !== 0) throw new Error(`ffmpeg exited ${r.code}: ${r.stderr.split("\n").slice(-4).join(" ").trim().slice(0, 300)}`);
}

/** Local path of an uploaded file (pulls it from storage when needed). Throws when it can't be found. */
export async function localFileOf(storageUrl: string): Promise<string> {
  const name = storageUrl.split("/").pop() ?? "";
  if (!(await ensureLocalUpload(storageUrl))) throw new Error("The video file could not be found on the server.");
  return path.join(uploadDir(), name);
}

export function parseProbe(stderr: string): ProbeResult | null {
  const d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
  const s = /Video:.*?,\s*(\d{2,5})x(\d{2,5})[\s,[]/.exec(stderr);
  if (!d || !s) return null;
  return {
    durationSec: Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]),
    width: Number(s[1]),
    height: Number(s[2]),
    hasAudio: /Stream #\d+:\d+.*Audio:/.test(stderr),
  };
}

export async function probeVideo(file: string): Promise<ProbeResult> {
  const r = await capture(["-hide_banner", "-i", file]);
  const p = parseProbe(r.stderr);
  if (!p) throw new Error("This file does not look like a playable video.");
  return p;
}

/** Times (seconds) where the picture cuts to a new shot. Samples 3 fps at low resolution so long videos stay quick. */
export async function detectScenes(file: string, durationSec: number): Promise<number[]> {
  const limit = Math.min(durationSec, 3600);
  const r = await capture(["-hide_banner", "-t", String(limit), "-i", file, "-an", "-vf", "fps=3,scale=320:-2,select='gt(scene,0.3)',showinfo", "-f", "null", "-"]);
  const times = [...r.stderr.matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1])).filter((t) => t > 0.5 && t < durationSec - 0.5);
  const out: number[] = [];
  for (const t of times) if (out.length === 0 || t - out[out.length - 1] >= 1.5) out.push(Math.round(t * 10) / 10);
  return out.slice(0, 400);
}

/** Small JPEG preview frames (base64) at the given times, for the AI editor to look at. */
export async function grabFrames(file: string, times: number[]): Promise<{ t: number; b64: string }[]> {
  const dir = await mkdtemp(path.join(tmpdir(), "cs-frames-"));
  try {
    const out: { t: number; b64: string }[] = [];
    for (let i = 0; i < times.length; i++) {
      const f = path.join(dir, `f${i}.jpg`);
      const r = await capture(["-y", "-ss", times[i].toFixed(2), "-i", file, "-frames:v", "1", "-vf", "scale=512:-2", "-q:v", "6", f]);
      if (r.code === 0 && existsSync(f)) out.push({ t: times[i], b64: (await readFile(f)).toString("base64") });
    }
    return out;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Clamps a spec to the real video: valid ranges, no tiny or overlapping-nonsense clips, bounded total length. */
export function sanitizeSpec(spec: Partial<EditSpec>, durationSec: number): EditSpec {
  const aspects: Aspect[] = ["9:16", "1:1", "4:5", "original"];
  const clips: EditClip[] = [];
  let total = 0;
  for (const c of Array.isArray(spec.clips) ? spec.clips : []) {
    const start = Math.max(0, Math.min(Number(c?.start) || 0, durationSec));
    let end = Math.min(Number(c?.end) || 0, durationSec);
    if (end - start < MIN_CLIP_SECONDS) continue;
    if (total + (end - start) > MAX_OUTPUT_SECONDS) end = start + (MAX_OUTPUT_SECONDS - total);
    if (end - start < MIN_CLIP_SECONDS) break;
    const caption = typeof c.caption === "string" ? c.caption.replace(/\s+/g, " ").trim().slice(0, 140) : "";
    clips.push({ start: Math.round(start * 100) / 100, end: Math.round(end * 100) / 100, ...(caption ? { caption } : {}) });
    total += end - start;
  }
  if (clips.length === 0) throw new Error("Pick at least one part of the video to keep (about half a second or longer).");
  return { clips, aspect: aspects.includes(spec.aspect as Aspect) ? (spec.aspect as Aspect) : "9:16", fit: spec.fit === "blur" ? "blur" : "crop", mute: Boolean(spec.mute) };
}

export function outputSize(aspect: Aspect, src: { width: number; height: number }): { w: number; h: number } {
  if (aspect === "9:16") return { w: 1080, h: 1920 };
  if (aspect === "1:1") return { w: 1080, h: 1080 };
  if (aspect === "4:5") return { w: 1080, h: 1350 };
  const k = Math.min(1, 1920 / Math.max(src.width, src.height));
  const even = (n: number) => Math.max(2, Math.round((n * k) / 2) * 2);
  return { w: even(src.width), h: even(src.height) };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A transparent full-frame PNG with the caption in a rounded dark box in the lower third. */
export async function captionPng(text: string, w: number, h: number): Promise<Buffer> {
  const fs = Math.round(w * 0.052);
  const lines = wrap(text, fs, Math.round(w * 0.8), 3);
  const lh = Math.round(fs * 1.25);
  const boxH = lines.length * lh + fs;
  const y0 = Math.round(h * (h > w ? 0.72 : 0.78));
  const boxW = Math.round(w * 0.88);
  const body = lines.map((l, i) => `<text x="${w / 2}" y="${y0 + fs + i * lh - Math.round(fs * 0.2)}" text-anchor="middle" font-size="${fs}" font-weight="800" fill="#ffffff" font-family="'Segoe UI','Helvetica Neue',Arial,'DejaVu Sans',sans-serif">${esc(l)}</text>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect x="${(w - boxW) / 2}" y="${y0 - Math.round(fs * 0.2)}" width="${boxW}" height="${boxH}" rx="${Math.round(fs * 0.4)}" fill="#000000" fill-opacity="0.58"/>${body}</svg>`;
  return renderPng(svg, w, h);
}

export interface EditResult {
  bytes: Buffer;
  width: number;
  height: number;
  durationMs: number;
}

/** Renders the edit to one MP4. `onProgress(done, total)` is called as each clip finishes. */
export async function renderEdit(file: string, specIn: Partial<EditSpec>, probe: ProbeResult, onProgress?: (done: number, total: number) => void): Promise<EditResult> {
  const spec = sanitizeSpec(specIn, probe.durationSec);
  const { w: W, h: H } = outputSize(spec.aspect, probe);
  const dir = await mkdtemp(path.join(tmpdir(), "cs-edit-"));
  try {
    const segs: string[] = [];
    let total = 0;
    for (let i = 0; i < spec.clips.length; i++) {
      const c = spec.clips[i];
      const len = c.end - c.start;
      total += len;
      const seg = `seg${i}.mp4`;
      const args = ["-y", "-ss", c.start.toFixed(2), "-t", len.toFixed(2), "-i", file];
      let next = 1;
      let capIdx = -1;
      if (c.caption) {
        await writeFile(path.join(dir, `cap${i}.png`), await captionPng(c.caption, W, H));
        args.push("-loop", "1", "-t", len.toFixed(2), "-i", `cap${i}.png`);
        capIdx = next++;
      }
      const useSource = probe.hasAudio && !spec.mute;
      let audioIdx = 0;
      if (!useSource) {
        args.push("-f", "lavfi", "-t", len.toFixed(2), "-i", "anullsrc=channel_layout=stereo:sample_rate=44100");
        audioIdx = next++;
      }
      const base =
        spec.fit === "blur" && spec.aspect !== "original"
          ? `[0:v]split[a][c];[a]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=30:5[bg];[c]scale=${W}:${H}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1,fps=30[b]`
          : `[0:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=30[b]`;
      const video = capIdx >= 0 ? `${base};[b][${capIdx}:v]overlay=0:0:format=auto,format=yuv420p[v]` : `${base};[b]format=yuv420p[v]`;
      const audio = useSource ? ";[0:a]aresample=44100,aformat=channel_layouts=stereo[aud]" : "";
      args.push(
        "-filter_complex", `${video}${audio}`,
        "-map", "[v]", "-map", useSource ? "[aud]" : `${audioIdx}:a`,
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-r", "30",
        "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2", "-t", len.toFixed(2), "-movflags", "+faststart", seg,
      );
      await mustRun(args, dir);
      segs.push(seg);
      onProgress?.(i + 1, spec.clips.length);
    }
    let out = segs[0];
    if (segs.length > 1) {
      await writeFile(path.join(dir, "list.txt"), segs.map((s) => `file '${s}'`).join("\n"));
      out = "out.mp4";
      await mustRun(["-y", "-f", "concat", "-safe", "0", "-i", "list.txt", "-c", "copy", "-movflags", "+faststart", out], dir);
    }
    return { bytes: await readFile(path.join(/*turbopackIgnore: true*/ dir, out)), width: W, height: H, durationMs: Math.round(total * 1000) };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
