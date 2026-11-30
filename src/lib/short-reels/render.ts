// Short Video Reels: the RenderProvider. The built-in provider runs on ffmpeg (ffmpeg-static or FFMPEG_PATH) on this server: it cuts the clip, fills a 9:16 frame, removes dead air, adds the top-text bar,
// word-highlight captions and graphics (as one subtitle file, so nothing is drawn in a browser), punches in on the zoom beats and evens out the loudness. A cloud render API (Shotstack, Creatomate, JSON2Video)
// can replace it behind the same interface: only a ReelEditSpec goes in, only a finished file comes out.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { wrap } from "@/lib/content-studio/creative";
import { ffmpegPath, renderPng, RenderUnavailable } from "@/lib/content-studio/render";
import { saveUploadBytes, uploadDir } from "@/lib/uploads/storage";
import { captionStyleOf, type CaptionStyle } from "./shared";
import type { ReelEditSpec } from "./spec";

export interface RenderedReel { file: string; width: number; height: number; durationSec: number; bytes: number }
export interface RenderProvider {
  name: string;
  render(spec: ReelEditSpec, saveAs: string, onProgress?: (fraction: number) => void): Promise<RenderedReel>;
  /** A cover image: a frame of the source with the title over it. */
  thumbnail(args: { source: string; at: number; title: string; wide?: boolean; saveAs: string }): Promise<{ file: string }>;
  /** The best of a few frames of the reel (the one with the most contrast), as a time in the source. */
  bestFrame(source: string, from: number, to: number, skip?: number[]): Promise<number>;
}

// ─── The subtitle file (captions, top-text bar, graphics) ───────────────────

const hex = (c: string): string => { const m = /^#?([0-9a-f]{6})$/i.exec(c.trim()); const v = m ? m[1] : "FFB4A6"; return `&H00${v.slice(4, 6)}${v.slice(2, 4)}${v.slice(0, 2)}&`.toUpperCase(); };
const ass = (s: string): string => s.replace(/[{}\\]/g, "").replace(/\s+/g, " ").trim();
export function assTime(t: number): string {
  const cs = Math.max(0, Math.round(t * 100));
  return `${Math.floor(cs / 360000)}:${String(Math.floor((cs % 360000) / 6000)).padStart(2, "0")}:${String(Math.floor((cs % 6000) / 100)).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`;
}

/**
 * The captions as a subtitle (ASS) file: one event per spoken word, showing the whole phrase with only the word being said in the highlight colour, and the top-text bar and graphics as their own events.
 * Positions keep clear of the app interfaces on Instagram and YouTube: nothing in the top 11% or the bottom 22% of the frame except the top-text bar just below the top margin.
 */
/** Sizes and margins for the shape of the reel: tall frames keep clear of the app interface at the top and bottom; wide and square frames put the captions near the bottom. */
export function layoutFor(w: number, h: number): { cap: number; capV: number; top: number; topV: number; stat: number; low: number; lowV: number; side: number } {
  if (h > w) return { cap: 78, capV: 430, top: 62, topV: 230, stat: 150, low: 54, lowV: 330, side: 70 };
  if (h === w) return { cap: 70, capV: 150, top: 56, topV: 90, stat: 130, low: 50, lowV: 260, side: 80 };
  return { cap: 56, capV: 90, top: 48, topV: 60, stat: 110, low: 44, lowV: 200, side: 120 };
}
const assHex = (c: string): string => hex(c).replace(/&$/, "");

export function toAss(spec: ReelEditSpec): string {
  const w = spec.canvas.w, h = spec.canvas.h;
  const L = layoutFor(w, h);
  const look: CaptionStyle = captionStyleOf(spec.captions.look);
  const hl = hex(look.highlight ? look.highlight : spec.captions.highlight);
  const lines: string[] = [
    "[Script Info]", "ScriptType: v4.00+", `PlayResX: ${w}`, `PlayResY: ${h}`, "WrapStyle: 0", "ScaledBorderAndShadow: yes", "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Cap,Arial,${L.cap},${assHex(look.text)},${assHex(look.text)},${assHex(look.outline)},${look.shadow ? `&H64${assHex(look.shadow).slice(4)}` : "&H00000000"},-1,0,0,0,100,100,0,0,1,${look.outlineW},${look.shadow ? 4 : 2},2,${L.side},${L.side},${L.capV},1`,
    `Style: Top,Arial,${L.top},&H00FFFFFF,&H00FFFFFF,&H00000000,&HC8000000,-1,0,0,0,100,100,0,0,3,18,0,8,${L.side},${L.side},${L.topV},1`,
    `Style: Stat,Arial,${L.stat},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,9,3,5,${L.side},${L.side},0,1`,
    `Style: Low,Arial,${L.low},&H00FFFFFF,&H00FFFFFF,&H00000000,&HB4000000,-1,0,0,0,100,100,0,0,3,14,0,2,${L.side},${L.side},${L.lowV},1`,
    "", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];
  const ev = (a: number, b: number, style: string, text: string, layer = 0) => lines.push(`Dialogue: ${layer},${assTime(a)},${assTime(b)},${style},,0,0,0,,${text}`);
  if (spec.toptext.text && spec.toptext.to > spec.toptext.from) ev(spec.toptext.from, spec.toptext.to, "Top", `{\\fad(120,160)}${ass(spec.toptext.text)}`, 2);
  // "None": the words are not drawn at all (the top text and graphics still are).
  for (const chunk of look.id === "none" ? [] : spec.captions.chunks) {
    const words = chunk.words;
    words.forEach((cur, i) => {
      const start = cur.start;
      const end = i < words.length - 1 ? words[i + 1].start : Math.max(cur.end, cur.start + 0.2);
      // The word being said: in the highlight colour, and with a thick coloured block around it for a "stamp" style. {\\r} puts the style back.
      const on = (word: string) => `{\\c${hl}${look.stamp ? `\\3c${hex(look.stamp)}\\bord${look.outlineW + 6}` : ""}}${ass(word)}{\\r}`;
      const text = words.map((x, j) => (j === i ? on(x.w) : ass(x.w))).join(" ");
      ev(start, Math.max(end, start + 0.05), "Cap", text);
    });
  }
  for (const g of spec.graphics) ev(g.at, g.at + g.dur, g.type === "stat-callout" ? "Stat" : "Low", `{\\fad(150,200)${g.type === "stat-callout" ? `\\c${hl}` : ""}}${ass(g.text)}`, 1);
  return lines.join("\n") + "\n";
}

// ─── The ffmpeg command ─────────────────────────────────────────────────────

/** The video and audio filter graphs. Exported for tests. */
export function filterGraph(spec: ReelEditSpec, hasAudio: boolean): { filter: string; map: string[] } {
  const W = spec.canvas.w, H = spec.canvas.h;
  const rel = spec.cuts.map((c) => [Math.max(0, c.remove[0] - spec.trim.start), c.remove[1] - spec.trim.start] as const);
  const gone = rel.map(([a, b]) => `between(t,${a.toFixed(3)},${b.toFixed(3)})`).join("+");
  const v: string[] = [];
  let tail = "0:v";
  if (rel.length) { v.push(`[${tail}]select='not(${gone})',setpts=N/FRAME_RATE/TB[sv]`); tail = "sv"; }
  if (spec.reframe.mode === "blur-fit") {
    v.push(`[${tail}]split[a][c];[a]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=30:5[bg];[c]scale=${W}:${H}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1,fps=${spec.canvas.fps}[fit]`);
    tail = "fit";
  } else {
    const zoom = spec.reframe.zoomBeats.map((b) => `0.12*between(t,${b.at.toFixed(2)},${(b.at + b.dur).toFixed(2)})`).join("+");
    const cover = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=${spec.canvas.fps}`;
    v.push(zoom ? `[${tail}]${cover},scale=w='trunc(${W}*(1+${zoom})/2)*2':h=-2:eval=frame,crop=${W}:${H}[fit]` : `[${tail}]${cover}[fit]`);
    tail = "fit";
  }
  v.push(`[${tail}]subtitles=reel.ass,format=yuv420p[v]`);
  const a: string[] = [];
  if (hasAudio) {
    a.push(`[0:a]${rel.length ? `aselect='not(${gone})',asetpts=N/SR/TB,` : ""}aresample=44100,aformat=channel_layouts=stereo${spec.audio.normalize ? ",loudnorm=I=-16:TP=-1.5:LRA=11" : ""}[aud]`);
  }
  return { filter: [...v, ...a].join(";"), map: ["-map", "[v]", ...(hasAudio ? ["-map", "[aud]"] : [])] };
}

function runFfmpeg(args: string[], cwd: string, onProgress?: (seconds: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath(), args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true, cwd });
    let err = "";
    p.stderr.on("data", (d: Buffer) => {
      const s = d.toString();
      err = (err + s).slice(-4000);
      const m = [...s.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)].pop();
      if (m && onProgress) onProgress(Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]));
    });
    p.on("error", (e: NodeJS.ErrnoException) => reject(e.code === "ENOENT" ? new RenderUnavailable("ffmpeg not found: run npm install (adds ffmpeg-static) or set FFMPEG_PATH.") : e));
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${err.split("\n").filter(Boolean).slice(-3).join(" ").trim().slice(0, 300)}`))));
  });
}

/** Does the file have an audio track? (from ffmpeg's own header, no ffprobe needed) */
export async function hasAudioTrack(file: string): Promise<boolean> {
  return new Promise((resolve) => {
    const p = spawn(ffmpegPath(), ["-hide_banner", "-i", file], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    let err = "";
    p.stderr.on("data", (d: Buffer) => { err += d.toString(); });
    p.on("close", () => resolve(/Stream #\d+:\d+.*Audio:/.test(err)));
    p.on("error", () => resolve(false));
  });
}

const sourcePath = (name: string): string => path.join(uploadDir(), path.basename(name));

export const ffmpegProvider: RenderProvider = {
  name: "ffmpeg",

  async render(spec, saveAs, onProgress) {
    const file = sourcePath(spec.source);
    if (!existsSync(file)) throw new Error("The source video could not be found on the server.");
    const dir = await mkdtemp(path.join(tmpdir(), "reel-"));
    try {
      await writeFile(path.join(dir, "reel.ass"), toAss(spec), "utf8");
      const audio = await hasAudioTrack(file);
      const { filter, map } = filterGraph(spec, audio);
      const len = spec.trim.end - spec.trim.start;
      const out = "out.mp4";
      await runFfmpeg([
        "-y", "-hide_banner", "-ss", spec.trim.start.toFixed(3), "-t", len.toFixed(3), "-i", file,
        ...(audio ? [] : ["-f", "lavfi", "-t", spec.length.toFixed(3), "-i", "anullsrc=channel_layout=stereo:sample_rate=44100"]),
        "-filter_complex", filter, ...(audio ? map : [...map, "-map", "1:a"]),
        "-c:v", "libx264", "-preset", process.env.REELS_FFMPEG_PRESET || "superfast", "-crf", "22", "-pix_fmt", "yuv420p", "-r", String(spec.canvas.fps), "-threads", "0",
        "-c:a", "aac", "-b:a", "160k", "-ar", "44100", "-t", spec.length.toFixed(3), "-movflags", "+faststart", out,
      ], dir, (s) => onProgress?.(Math.min(1, s / Math.max(spec.length, 1))));
      const bytes = await readFile(path.join(/*turbopackIgnore: true*/ dir, out));
      await saveUploadBytes(saveAs, bytes, "video/mp4");
      return { file: saveAs, width: spec.canvas.w, height: spec.canvas.h, durationSec: spec.length, bytes: bytes.length };
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  },

  async bestFrame(source, from, to, skip = []) {
    const file = sourcePath(source);
    const sharp = (await import("sharp")).default;
    const dir = await mkdtemp(path.join(tmpdir(), "reel-thumb-"));
    try {
      const n = 6;
      let best = from, bestScore = -1;
      for (let i = 0; i < n; i++) {
        const t = from + ((to - from) * (i + 0.5)) / n;
        if (skip.some((s) => Math.abs(s - t) < 0.3)) continue;
        const f = path.join(dir, `f${i}.jpg`);
        await runFfmpeg(["-y", "-hide_banner", "-ss", t.toFixed(2), "-i", file, "-frames:v", "1", "-vf", "scale=320:-2", "-q:v", "5", f], dir).catch(() => undefined);
        if (!existsSync(f)) continue;
        // Contrast (spread of brightness) and sharpness stand in for "a clear, expressive frame": no face detection is done here.
        const st = await sharp(f).greyscale().stats();
        const score = st.channels[0].stdev + (st.sharpness ?? 0);
        if (score > bestScore) { bestScore = score; best = t; }
      }
      return Math.round(best * 100) / 100;
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  },

  async thumbnail({ source, at, title, wide, saveAs }) {
    const file = sourcePath(source);
    const sharp = (await import("sharp")).default;
    const dir = await mkdtemp(path.join(tmpdir(), "reel-thumb-"));
    try {
      const W = wide ? 1280 : 1080, H = wide ? 720 : 1920;
      const frame = path.join(dir, "frame.jpg");
      await runFfmpeg(["-y", "-hide_banner", "-ss", at.toFixed(2), "-i", file, "-frames:v", "1", "-q:v", "2", frame], dir);
      const fs = Math.round(W * (wide ? 0.07 : 0.1));
      const lines = wrap(title.toUpperCase(), fs, Math.round(W * 0.82), 3);
      const lh = Math.round(fs * 1.2);
      const y0 = Math.round(H * (wide ? 0.58 : 0.62));
      const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.78"/></linearGradient></defs><rect x="0" y="${Math.round(H * 0.45)}" width="${W}" height="${Math.round(H * 0.55)}" fill="url(#g)"/>${lines.map((l, i) => `<text x="${Math.round(W * 0.09)}" y="${y0 + i * lh}" font-size="${fs}" font-weight="900" fill="#ffffff" stroke="#000" stroke-width="${Math.round(fs * 0.08)}" paint-order="stroke" font-family="Arial, Helvetica, sans-serif">${esc(l)}</text>`).join("")}</svg>`;
      const overlay = await renderPng(svg, W, H);
      const jpg = await sharp(frame).resize(W, H, { fit: "cover" }).composite([{ input: overlay }]).jpeg({ quality: 88 }).toBuffer();
      await saveUploadBytes(saveAs, jpg, "image/jpeg");
      return { file: saveAs };
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  },
};

/** The render provider in use. A cloud provider would be chosen here from the settings; the built-in one needs nothing but ffmpeg. */
export const renderProvider = (): RenderProvider => ffmpegProvider;
