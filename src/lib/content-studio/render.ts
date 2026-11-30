// Content Studio — renders creative.ts output to real files.
//   renderPng  SVG → PNG with sharp (ships with Next.js)
//   renderMp4  SVG scenes → vertical H.264 MP4 with ffmpeg (slow zoom + fades, silent AAC track)
// ffmpeg is looked up in this order: FFMPEG_PATH, node_modules/ffmpeg-static, then `ffmpeg` on PATH.
// When ffmpeg is missing renderMp4 throws RenderUnavailable and the flyer still ships.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ReelScene } from "./creative";

export class RenderUnavailable extends Error {}

export async function renderPng(svg: string, width: number, height: number): Promise<Buffer> {
  let sharp: typeof import("sharp").default;
  try {
    sharp = (await import("sharp")).default;
  } catch {
    throw new RenderUnavailable("Image engine (sharp) is not installed — run npm install.");
  }
  return sharp(Buffer.from(svg), { density: 96 }).resize(width, height, { fit: "fill" }).png({ compressionLevel: 9 }).toBuffer();
}

export function ffmpegPath(): string {
  const fromEnv = process.env.FFMPEG_PATH?.trim();
  if (fromEnv) return fromEnv;
  const bundled = path.join(process.cwd(), "node_modules", "ffmpeg-static", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
  return existsSync(bundled) ? bundled : "ffmpeg";
}

function run(bin: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    let err = "";
    p.stderr.on("data", (d: Buffer) => {
      err = (err + d.toString()).slice(-1500);
    });
    p.on("error", (e: NodeJS.ErrnoException) =>
      reject(e.code === "ENOENT" ? new RenderUnavailable("ffmpeg not found — run npm install (adds ffmpeg-static) or set FFMPEG_PATH.") : e),
    );
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${err.split("\n").slice(-4).join(" ").trim()}`))));
  });
}

export interface Mp4Result {
  bytes: Buffer;
  width: number;
  height: number;
  durationMs: number;
}

export async function renderMp4(scenes: ReelScene[], width = 1080, height = 1920): Promise<Mp4Result> {
  if (scenes.length === 0) throw new Error("No scenes to render.");
  const dir = await mkdtemp(path.join(tmpdir(), "cs-reel-"));
  try {
    const fps = 24;
    const inputs: string[] = [];
    const chains: string[] = [];
    let total = 0;
    for (let i = 0; i < scenes.length; i++) {
      const file = path.join(dir, `s${i}.png`);
      await writeFile(file, await renderPng(scenes[i].svg, Math.round(width * 1.25), Math.round(height * 1.25)));
      const d = scenes[i].seconds;
      total += d;
      // One still frame per scene: zoompan turns it into d frames (a looped input would multiply them).
      inputs.push("-i", file);
      chains.push(
        `[${i}:v]zoompan=z='min(1+0.0009*on,1.1)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${Math.round(d * fps)}:s=${width}x${height}:fps=${fps},` +
          `fade=t=in:st=0:d=0.25,fade=t=out:st=${(d - 0.25).toFixed(2)}:d=0.25,setsar=1[v${i}]`,
      );
    }
    const concat = `${scenes.map((_, i) => `[v${i}]`).join("")}concat=n=${scenes.length}:v=1:a=0[v]`;
    const out = path.join(dir, "reel.mp4");
    await run(ffmpegPath(), [
      "-y",
      ...inputs,
      "-f", "lavfi", "-t", total.toFixed(2), "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
      "-filter_complex", `${chains.join(";")};${concat}`,
      "-map", "[v]", "-map", `${scenes.length}:a`,
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-b:a", "64k", "-shortest", "-movflags", "+faststart",
      out,
    ]);
    return { bytes: await readFile(out), width, height, durationMs: Math.round(total * 1000) };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
