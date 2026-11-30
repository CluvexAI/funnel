// Short Video Reels: "Create transcript" - the words of a video in Media, written out on request (before any project or agent run). The speech-to-text engine of this server does it (your service, or Whisper),
// in the background of the server; the screen follows its progress and gets the transcript back as SRT, which goes into the Transcript box and is used when the agent runs.

import { randomBytes } from "node:crypto";
import { currentWorkspace } from "@/lib/workspace-context";
import { getMedia } from "./store";
import { fetchFromService, serviceKey, type ServiceDeps } from "./transcript-service";
import { sourcePathOf, transcriptProvider, type TranscriptProvider } from "./stt";
import { cleanWords, segmentsFromWords } from "./transcript";
import type { Segment } from "./shared";

export interface TranscribeJob { id: string; ws: string; mediaId: string; state: "running" | "done" | "failed"; fraction: number; error: string; srt: string; text: string; language: string; lines: number; createdAt: number }
const g = globalThis as unknown as { __srTranscribe?: Map<string, TranscribeJob> };
const jobs = (): Map<string, TranscribeJob> => (g.__srTranscribe ??= new Map());
const wsKey = (): string => currentWorkspace() ?? "agency";

const stamp = (s: number): string => { const ms = Math.round(s * 1000), h = Math.floor(ms / 3_600_000), m = Math.floor((ms % 3_600_000) / 60_000), x = Math.floor((ms % 60_000) / 1000); return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")},${String(ms % 1000).padStart(3, "0")}`; };
/** The lines as an SRT file (numbered, with start --> end times): the format the Transcript box reads back. */
export const toSrt = (segments: readonly Segment[]): string => segments.map((s, i) => `${i + 1}\n${stamp(s.start)} --> ${stamp(Math.max(s.end, s.start + 0.2))}\n${s.text}`).join("\n\n") + "\n";

export type JobResult<T> = { ok: true; value: T } | { ok: false; error: string; status: 400 | 404 | 409 };

export function startTranscribe(mediaId: string, provider: TranscriptProvider | null = transcriptProvider(), now = Date.now(), best = false, service?: Partial<ServiceDeps>): JobResult<{ jobId: string }> {
  const m = getMedia(mediaId);
  if (!m) return { ok: false, error: "That video is not in Media.", status: 404 };
  if (m.status !== "ready") return { ok: false, error: "That video is not ready yet.", status: 409 };
  // A video that came from YouTube already has its captions there: with a key for the transcript service they are read in about a second, instead of transcribing the sound (which is slow on a CPU). "Best accuracy" always listens to the sound.
  const viaService = !best && m.source === "youtube" && !!m.link && !!serviceKey(service?.env ?? process.env);
  if (!provider && !viaService) return { ok: false, error: "Speech-to-text is not installed on this server. Install Whisper (an admin can), or paste or upload a transcript instead.", status: 400 };
  for (const [id, j] of jobs()) if (now - j.createdAt > 6 * 3600_000) jobs().delete(id);
  const mine = [...jobs().values()].filter((j) => j.ws === wsKey() && j.state === "running");
  if (mine.some((j) => j.mediaId === mediaId)) return { ok: true, value: { jobId: mine.find((j) => j.mediaId === mediaId)!.id } }; // already on it
  if (mine.length >= 2) return { ok: false, error: "Two transcripts are already being made. Wait for one to finish.", status: 409 };
  const job: TranscribeJob = { id: randomBytes(9).toString("base64url"), ws: wsKey(), mediaId, state: "running", fraction: 0, error: "", srt: "", text: "", language: "", lines: 0, createdAt: now };
  jobs().set(job.id, job);
  const listen = (p: TranscriptProvider) => p.transcribe({ file: sourcePathOf(m.file), duration: m.durationSec, best, lines: true, onProgress: (f) => { job.fraction = Math.max(job.fraction, Math.min(1, f)); } })
    .then((res) => {
      const words = cleanWords(res.words, m.durationSec).words;
      const segments = res.segments.length ? res.segments : segmentsFromWords(words);
      if (!segments.length || !words.length) { job.state = "failed"; job.error = "No speech was found in this video."; return; }
      job.srt = toSrt(segments); job.text = segments.map((s) => s.text).join("\n"); job.language = res.language; job.lines = segments.length; job.fraction = 1; job.state = "done";
    })
    .catch((e: Error) => { job.state = "failed"; job.error = e.message || "The transcription failed."; });
  const run = async () => {
    if (viaService) {
      try {
        const c = await fetchFromService(m.link, service);
        job.srt = c.srt; job.text = c.srt.split(/\n{2,}/).map((b) => b.split("\n").slice(2).join(" ")).join("\n"); job.language = c.track.code; job.lines = c.lines; job.fraction = 1; job.state = "done";
        return;
      } catch (e) { console.error(`[short-reels] transcript service: ${e instanceof Error ? e.message : e}`); if (!provider) { job.state = "failed"; job.error = e instanceof Error ? e.message : "The transcript could not be read."; return; } }
    }
    await listen(provider!);
  };
  void run();
  return { ok: true, value: { jobId: job.id } };
}

export function transcribeStatus(jobId: string): JobResult<Omit<TranscribeJob, "ws" | "createdAt">> {
  const j = jobs().get(jobId);
  if (!j || j.ws !== wsKey()) return { ok: false, error: "That transcript job was not found.", status: 404 };
  const { ws: _ws, createdAt: _c, ...rest } = j;
  void _ws; void _c;
  return { ok: true, value: rest };
}
