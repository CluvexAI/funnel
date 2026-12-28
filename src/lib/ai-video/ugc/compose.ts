// UGC finishing (server only): the scene clips are made one format (join.ts), the talk clips get burned-in captions and the "AI-generated creator" tag, the end card is
// drawn here (a video model cannot spell, so the call to action text is always ours), and everything is joined into one 9:16 MP4 plus an .srt of the captions.
// The timing of a caption is the words of the line spread evenly over the measured clip; no speech-to-text in this version, so it is close, not exact.

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { captionPng, mustRun, probeVideo } from "@/lib/content-studio/video-edit";
import { SIZES, segmentArgs } from "../quick/join";
import type { UgcKind } from "./templates";

export interface CaptionChunk { text: string; start: number; end: number }

/** The line cut into chunks of a few words, each shown for its share of the clip (by letters, so long words stay longer). `offset` moves the times. */
export function captionChunks(line: string, durationSec: number, perChunk = 4, offset = 0): CaptionChunk[] {
  const words = line.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (!words.length || durationSec <= 0) return [];
  const groups: string[][] = [];
  for (let i = 0; i < words.length; i += perChunk) groups.push(words.slice(i, i + perChunk));
  // avoid a last chunk of one short word
  if (groups.length > 1 && groups[groups.length - 1].length === 1) { const last = groups.pop()!; groups[groups.length - 1].push(...last); }
  const weights = groups.map((g) => g.join(" ").length + 4);
  const total = weights.reduce((a, b) => a + b, 0);
  const lead = Math.min(0.25, durationSec * 0.05); // speech rarely starts on the first frame
  const span = Math.max(0.1, durationSec - lead - Math.min(0.2, durationSec * 0.04));
  let t = lead;
  return groups.map((g, i) => { const d = (weights[i] / total) * span; const c = { text: g.join(" "), start: offset + t, end: offset + t + d }; t += d; return c; });
}

export const srtTime = (sec: number): string => {
  const ms = Math.max(0, Math.round(sec * 1000));
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(Math.floor(ms / 3_600_000))}:${p(Math.floor(ms / 60_000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};
export const srtOf = (chunks: CaptionChunk[]): string => chunks.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join("\n");

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const FONT = "'Segoe UI','Helvetica Neue',Arial,'DejaVu Sans',sans-serif";
const png = (svg: string, w: number, h: number) => sharp(Buffer.from(svg)).resize(w, h).png().toBuffer();

/** A caption picture, full frame and transparent. `bold` is the dark box (captionPng); `clean` is white text with a dark outline and no box. */
export async function chunkPng(text: string, w: number, h: number, style: "bold" | "clean"): Promise<Buffer> {
  if (style === "bold") return captionPng(text, w, h);
  const fs = Math.round(w * 0.06), y = Math.round(h * 0.7);
  const words = text.split(" "); const lines: string[] = []; let cur = "";
  for (const wd of words) { if ((cur + " " + wd).trim().length > 22 && cur) { lines.push(cur); cur = wd; } else cur = (cur + " " + wd).trim(); }
  if (cur) lines.push(cur);
  const body = lines.slice(0, 3).map((l, i) => `<text x="${w / 2}" y="${y + i * fs * 1.2}" text-anchor="middle" font-size="${fs}" font-weight="800" font-family="${FONT}" fill="#fff" stroke="#000" stroke-width="${Math.round(fs * 0.16)}" paint-order="stroke" stroke-linejoin="round">${esc(l)}</text>`).join("");
  return png(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`, w, h);
}

/** The label that says the creator is AI-generated: small, top left, inside the safe area. */
export function tagPng(w: number, h: number, text = "AI-generated creator"): Promise<Buffer> {
  const fs = Math.round(w * 0.034), padX = Math.round(fs * 0.7), bw = Math.round(text.length * fs * 0.56 + padX * 2), bh = Math.round(fs * 1.9);
  const x = Math.round(w * 0.05), y = Math.round(h * 0.06);
  return png(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="${Math.round(bh / 2)}" fill="#000" fill-opacity="0.55"/><text x="${x + padX}" y="${y + Math.round(bh * 0.66)}" font-size="${fs}" font-weight="700" font-family="${FONT}" fill="#fff">${esc(text)}</text></svg>`, w, h);
}

/** The end card: the brand colour, the call to action in large white text in the middle. */
export function endCardPng(text: string, w: number, h: number): Promise<Buffer> {
  const fs = Math.round(w * 0.1);
  const words = text.split(" "); const lines: string[] = []; let cur = "";
  for (const wd of words) { if ((cur + " " + wd).trim().length > 14 && cur) { lines.push(cur); cur = wd; } else cur = (cur + " " + wd).trim(); }
  if (cur) lines.push(cur);
  const y0 = h / 2 - ((lines.length - 1) * fs * 1.15) / 2;
  const body = lines.slice(0, 4).map((l, i) => `<text x="${w / 2}" y="${y0 + i * fs * 1.15}" text-anchor="middle" font-size="${fs}" font-weight="900" font-family="${FONT}" fill="#fff">${esc(l)}</text>`).join("");
  return png(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`, w, h);
}

const ENC = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-r", "30"];
const AUD = ["-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2"];

/** ffmpeg arguments that lay the picture files over a clip, each on only between its start and end (seconds). Pure, so the filter is unit-tested. */
export function overlayArgs(file: string, out: string, overlays: { png: string; start?: number; end?: number }[], durationSec: number): string[] {
  const args = ["-y", "-i", file];
  overlays.forEach((o) => args.push("-loop", "1", "-t", durationSec.toFixed(2), "-i", o.png));
  const parts: string[] = [];
  overlays.forEach((o, k) => {
    const from = k === 0 ? "[0:v]" : `[v${k}]`;
    const en = o.start === undefined ? "" : `:enable='between(t,${o.start.toFixed(2)},${(o.end ?? durationSec).toFixed(2)})'`;
    parts.push(`${from}[${k + 1}:v]overlay=0:0:format=auto${en}[v${k + 1}]`);
  });
  parts.push(`[v${overlays.length}]format=yuv420p[v]`);
  return [...args, "-filter_complex", parts.join(";"), "-map", "[v]", "-map", "0:a", ...ENC, "-c:a", "copy", "-t", durationSec.toFixed(2), "-movflags", "+faststart", out];
}

export function endCardArgs(color: string, card: string, out: string, seconds: number, w: number, h: number): string[] {
  return ["-y", "-f", "lavfi", "-i", `color=c=${color}:s=${w}x${h}:d=${seconds}:r=30`, "-loop", "1", "-t", String(seconds), "-i", card, "-f", "lavfi", "-t", String(seconds), "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
    "-filter_complex", "[0:v][1:v]overlay=0:0:format=auto,fade=t=in:st=0:d=0.3,format=yuv420p[v]", "-map", "[v]", "-map", "2:a", ...ENC, ...AUD, "-t", String(seconds), "-movflags", "+faststart", out];
}

export interface ComposeScene { kind: UgcKind; /** a local path; none for the end card */ file?: string; line?: string }
export interface ComposeInput { scenes: ComposeScene[]; captions: "bold" | "clean" | "none"; brandColor: string; ctaText: string; aiTag: boolean }
export interface Composed { bytes: Buffer; srt: string; durationSec: number }

export async function composeUgc(input: ComposeInput): Promise<Composed> {
  const [W, H] = SIZES["9:16"];
  const dir = await mkdtemp(path.join(tmpdir(), "av-ugc-"));
  try {
    const segs: string[] = [];
    const cues: CaptionChunk[] = [];
    let t = 0;
    for (let i = 0; i < input.scenes.length; i++) {
      const s = input.scenes[i];
      if (s.kind === "cta") {
        await writeFile(path.join(dir, `card${i}.png`), await endCardPng(input.ctaText, W, H));
        await mustRun(endCardArgs(input.brandColor.replace("#", "0x"), `card${i}.png`, `seg${i}.mp4`, 2, W, H), dir);
        segs.push(`seg${i}.mp4`); t += 2;
        continue;
      }
      if (!s.file) throw new Error("A scene's clip is missing, so the video could not be joined.");
      const probe = await probeVideo(s.file);
      await mustRun(segmentArgs(s.file, `n${i}.mp4`, "9:16", probe.hasAudio, probe.durationSec), dir);
      const overlays: { png: string; start?: number; end?: number }[] = [];
      if (s.kind === "talk" && input.aiTag) { await writeFile(path.join(dir, `tag${i}.png`), await tagPng(W, H)); overlays.push({ png: `tag${i}.png` }); }
      if (s.kind === "talk" && s.line) {
        const chunks = captionChunks(s.line, probe.durationSec, 4, t);
        chunks.forEach((c) => cues.push(c));
        if (input.captions !== "none") {
          for (let k = 0; k < chunks.length; k++) {
            await writeFile(path.join(dir, `cap${i}_${k}.png`), await chunkPng(chunks[k].text, W, H, input.captions));
            overlays.push({ png: `cap${i}_${k}.png`, start: chunks[k].start - t, end: chunks[k].end - t });
          }
        }
      }
      if (overlays.length) { await mustRun(overlayArgs(`n${i}.mp4`, `seg${i}.mp4`, overlays, probe.durationSec), dir); segs.push(`seg${i}.mp4`); }
      else segs.push(`n${i}.mp4`);
      t += probe.durationSec;
    }
    await writeFile(path.join(dir, "list.txt"), segs.map((x) => `file '${x}'`).join("\n"));
    await mustRun(["-y", "-f", "concat", "-safe", "0", "-i", "list.txt", "-c", "copy", "-movflags", "+faststart", "out.mp4"], dir);
    return { bytes: await readFile(path.join(/*turbopackIgnore: true*/ dir, "out.mp4")), srt: srtOf(cues), durationSec: Math.round(t * 10) / 10 };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
