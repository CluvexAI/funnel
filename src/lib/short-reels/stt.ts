// Short Video Reels: your own speech-to-text service, called through the TranscriptProvider adapter. The service only has to meet the contract in the plan (section 5):
//   POST {STT_BASE_URL}/v1/transcriptions { audio_url, language, word_timestamps: true } -> { job_id, status }
//   GET  {STT_BASE_URL}/v1/transcriptions/{job_id} -> { status: queued|processing|done|failed, language, duration, words: [{w,start,end,conf}], segments: [...] }
// Settings live in the server's environment, never in the browser: STT_BASE_URL, STT_API_KEY (optional), STT_MAX_AUDIO_SECONDS (when the service has a limit, the audio is sent in chunks with a 2 second
// overlap and stitched back together), STT_LANGUAGE (default "auto"). The service must be able to reach the audio_url: it is on this app's address (APP_ORIGIN).

import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ffmpegPath } from "@/lib/content-studio/render";
import { removeUpload, saveUploadBytes, uploadDir } from "@/lib/uploads/storage";
import { DEFAULTS } from "./shared";
import { normaliseStt, stitchChunks, type SttResult } from "./transcript";
import { whisperOff, whisperProvider, whisperReady } from "./whisper";

export interface TranscribeArgs { file: string; duration: number; language?: string; /** The most accurate (and slowest) model: for Hindi, Hinglish and noisy sound. */ best?: boolean; /** Only the lines of text with their times (no time for every word): much faster, and all that a written transcript needs. */ lines?: boolean; onProgress?: (fraction: number) => void }
export interface TranscriptProvider { name: string; transcribe(args: TranscribeArgs): Promise<SttResult> }

export const sttConfigured = (env: NodeJS.ProcessEnv = process.env): boolean => !!(env.STT_BASE_URL ?? "").trim();

/** Whether a video can be transcribed automatically: your speech-to-text service, else Whisper on this server. */
export const sttReady = async (): Promise<boolean> => sttConfigured() || whisperReady();

/** The engine that transcribes: your service (STT_BASE_URL) when set, else Whisper on this server (it says so in words when it is not installed). */
export const transcriptProvider = (): TranscriptProvider | null => (sttConfigured() ? httpTranscriptProvider() : whisperOff() ? null : whisperProvider());

/** The pieces a long audio is cut into: each at most `limit` seconds, each (after the first) starting `overlap` seconds early so no word is lost at a seam. */
export function chunkPlan(duration: number, limit: number | null, overlap = DEFAULTS.chunkOverlap): { offset: number; length: number }[] {
  if (!limit || duration <= limit) return [{ offset: 0, length: duration }];
  const out: { offset: number; length: number }[] = [];
  const step = limit - overlap;
  for (let o = 0; o < duration; o += step) {
    out.push({ offset: o, length: Math.min(limit, duration - o) });
    if (o + limit >= duration) break;
  }
  return out;
}

export class SttError extends Error {}

/** Mono 16 kHz WAV of one stretch of the video, saved to the uploads folder under `saveAs`. */
async function extractAudio(file: string, offset: number, length: number, saveAs: string): Promise<void> {
  const dir = await mkdtemp(path.join(tmpdir(), "reel-stt-"));
  try {
    const out = path.join(dir, "a.wav");
    await new Promise<void>((resolve, reject) => {
      const p = spawn(ffmpegPath(), ["-y", "-hide_banner", "-ss", offset.toFixed(2), "-t", length.toFixed(2), "-i", file, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", out], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
      let err = "";
      p.stderr.on("data", (d: Buffer) => { err = (err + d.toString()).slice(-800); });
      p.on("error", reject);
      p.on("close", (code) => (code === 0 ? resolve() : reject(new SttError(`Could not read the sound of the video (${err.split("\n").filter(Boolean).slice(-1)[0] ?? "ffmpeg failed"}).`))));
    });
    await saveUploadBytes(saveAs, await readFile(path.join(/*turbopackIgnore: true*/ dir, "a.wav")), "audio/wav");
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export interface HttpDeps {
  fetcher: typeof fetch;
  extract: (file: string, offset: number, length: number, saveAs: string) => Promise<void>;
  remove: (name: string) => Promise<void>;
  sleep: (ms: number) => Promise<void>;
  env: NodeJS.ProcessEnv;
}
const realHttp = (): HttpDeps => ({ fetcher: fetch, extract: extractAudio, remove: removeUpload, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), env: process.env });

const origin = (env: NodeJS.ProcessEnv) => (env.APP_ORIGIN || "http://localhost:3000").replace(/\/$/, "");

/** One call to the service with retries on a network error or a 5xx answer (3 tries, growing waits). */
async function call(d: HttpDeps, url: string, init: RequestInit): Promise<unknown> {
  let last = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await d.fetcher(url, { ...init, signal: AbortSignal.timeout(60_000) });
      if (res.status >= 500) { last = `the service answered HTTP ${res.status}`; await d.sleep(1000 * 2 ** attempt); continue; }
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) throw new SttError(`The speech-to-text service refused the request (HTTP ${res.status}${typeof body.error === "string" ? `: ${body.error.slice(0, 120)}` : ""}).`);
      return body;
    } catch (e) {
      if (e instanceof SttError) throw e;
      last = e instanceof Error ? e.message : "network error";
      await d.sleep(1000 * 2 ** attempt);
    }
  }
  throw new SttError(`The speech-to-text service could not be reached (${last}).`);
}

export function httpTranscriptProvider(deps: Partial<HttpDeps> = {}): TranscriptProvider {
  const d = { ...realHttp(), ...deps };
  return {
    name: "stt",
    async transcribe({ file, duration, language, onProgress }) {
      const base = (d.env.STT_BASE_URL ?? "").trim().replace(/\/$/, "");
      if (!base) throw new SttError("No speech-to-text service is set up (STT_BASE_URL).");
      const headers: Record<string, string> = { "Content-Type": "application/json", ...(d.env.STT_API_KEY ? { Authorization: `Bearer ${d.env.STT_API_KEY}` } : {}) };
      const limit = Number(d.env.STT_MAX_AUDIO_SECONDS) > 30 ? Number(d.env.STT_MAX_AUDIO_SECONDS) : null;
      const plan = chunkPlan(duration, limit);
      const stamp = Date.now().toString(36);
      const names = plan.map((_, i) => `stt-${stamp}-${i}.wav`);
      try {
        const results: { offset: number; result: SttResult }[] = [];
        // Chunks go out in parallel (three at a time); each is one async job that is polled until it is done.
        let next = 0, done = 0;
        const worker = async () => {
          while (next < plan.length) {
            const i = next++;
            await d.extract(file, plan[i].offset, plan[i].length, names[i]);
            const started = (await call(d, `${base}/v1/transcriptions`, { method: "POST", headers, body: JSON.stringify({ audio_url: `${origin(d.env)}/api/uploads/${names[i]}`, language: language ?? d.env.STT_LANGUAGE ?? "auto", word_timestamps: true }) })) as { job_id?: string };
            if (!started.job_id) throw new SttError("The speech-to-text service did not return a job id.");
            for (let tries = 0; ; tries++) {
              const r = (await call(d, `${base}/v1/transcriptions/${encodeURIComponent(started.job_id)}`, { method: "GET", headers })) as Record<string, unknown>;
              if (r.status === "done") {
                const n = normaliseStt(r, plan[i].length);
                if (!n.ok) throw new SttError(n.error);
                results.push({ offset: plan[i].offset, result: n.value });
                break;
              }
              if (r.status === "failed") throw new SttError(`The speech-to-text service failed: ${typeof r.error === "string" ? r.error.slice(0, 160) : "no reason given"}.`);
              if (tries > 2400) throw new SttError("The speech-to-text service took too long.");
              await d.sleep(3000);
            }
            onProgress?.(++done / plan.length);
          }
        };
        await Promise.all(Array.from({ length: Math.min(3, plan.length) }, worker));
        return plan.length === 1 ? { ...results[0].result, duration: results[0].result.duration || duration } : stitchChunks(results);
      } finally {
        await Promise.all(names.map((n) => d.remove(n).catch(() => undefined)));
      }
    },
  };
}

/** Where the source video of a project lives on this server. */
export const sourcePathOf = (name: string): string => path.join(uploadDir(), path.basename(name));
