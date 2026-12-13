// AI Meeting: a lip-synced reply. The persona's own saved video is re-lipped to what it is saying, using Kie AI's video-to-video lip-sync model
// when KIE_API_KEY is set, else MuAPI's sync-lipsync model.
// Steps (server only, one background job per reply): speak the line in the persona's ElevenLabs voice (cloned or ready-made) -> upload the
// video and the audio to MuAPI storage -> POST /sync-lipsync -> poll /predictions/{id}/result -> the finished clip's https address.
// Takes roughly 30-120 seconds, and each call uses MuAPI credits. The browser voice cannot be used: it makes no audio file.
// Jobs live in memory. A job id is random and unguessable, and every read also checks the persona id, which the route checks against the workspace.

import { randomUUID } from "node:crypto";
import type { Persona } from "./types";
import { kieConfigured, kieTask, kieUpload, lastKieError } from "@/lib/ai-images/kie";
import { readyVoices, speakLine } from "./voice-clone";

const BASE = "https://api.muapi.ai/api/v1";
type F = typeof fetch;

export const muapiKey = (): string => (process.env.MUAPI_API_KEY ?? "").trim();
export const kieKey = (): string => (process.env.KIE_API_KEY ?? "").trim();
/** Kie AI first (the key is set), else MuAPI, else none. */
export const lipsyncEngine = (): "kie" | "muapi" | null => (kieConfigured() ? "kie" : muapiKey() ? "muapi" : null);
export const lipsyncConfigured = (): boolean => lipsyncEngine() !== null;
export const KIE_LIPSYNC_MODEL = "volcengine/video-to-video-lip-sync";
export const MAX_LIPSYNC_VIDEO_BYTES = 50 * 1024 * 1024; // MuAPI's upload limit for video
const MAX_WAIT_MS = 4 * 60_000;

export type LipsyncJob = { personaId: string; status: "working" | "done" | "failed"; step: string; url?: string; error?: string; startedAt: number };
const jobs = new Map<string, LipsyncJob>();
const uploaded = new Map<string, string>(); // persona id + video version -> MuAPI address, so the video is uploaded once

const prune = () => { const cutoff = Date.now() - 60 * 60_000; for (const [k, j] of jobs) if (j.startedAt < cutoff) jobs.delete(k); };

/** The ElevenLabs voice this persona speaks with, or "" when it speaks with the browser's voice (no audio file, so no lip-sync). */
export async function elevenVoiceFor(p: Pick<Persona, "voiceId" | "voiceChoice">, f: F = fetch): Promise<string> {
  const choice = p.voiceChoice;
  if (choice?.mode === "browser") return "";
  if (choice?.mode === "library") {
    const list = await readyVoices(undefined, f); // only ready-made voices: never another persona's clone
    if (!list.ok) return choice.id ?? ""; // the list could not be read just now: keep the chosen voice, never drop to another one mid-meeting
    return list.voices.some((v) => v.id === choice.id) ? choice.id ?? "" : "";
  }
  return p.voiceId ?? "";
}

/** A plain-words error from a failed MuAPI answer. MuAPI answers 403 with INSUFFICIENT_CREDITS when the account balance is empty. */
async function refused(res: Response): Promise<Error> {
  const j = (await res.clone().json().catch(() => ({}))) as { detail?: { error?: { code?: string } } };
  return new Error(j.detail?.error?.code === "INSUFFICIENT_CREDITS" ? "The MuAPI account has no credits. Add credits at muapi.ai to make lip-synced replies." : reason(res.status));
}

const reason = (status: number): string =>
  status === 401 || status === 403 ? "MuAPI refused the key. Check MUAPI_API_KEY."
  : status === 402 ? "MuAPI has no credits left for lip-sync."
  : status === 429 ? "MuAPI says too many requests."
  : `MuAPI returned ${status}.`;

async function upload(bytes: Buffer, mime: string, name: string, key: string, f: F): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(bytes)], { type: mime }), name);
  const res = await f(`${BASE}/upload_file`, { method: "POST", headers: { "x-api-key": key }, body: form, signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw await refused(res);
  const j = (await res.json().catch(() => ({}))) as { url?: unknown };
  if (typeof j.url !== "string" || !j.url.startsWith("https://")) throw new Error("MuAPI did not accept the upload.");
  return j.url;
}

/** The Kie AI path: speak the line, copy the video and the audio to Kie, run the lip-sync model, wait for the clip. */
async function runKie(id: string, p: { id: string; name: string }, voiceId: string, text: string, video: { bytes: Buffer; mime: string; at: number }, key: string, f: F): Promise<void> {
  const job = jobs.get(id);
  if (!job) return;
  const step = (s: string) => { job.step = s; };
  try {
    step("Making the voice");
    const speech = await speakLine(voiceId, text, undefined, f);
    if (!speech.ok) throw new Error(speech.error);
    step("Uploading");
    const vkey = `kie:${p.id}:${video.at}`;
    let videoUrl = uploaded.get(vkey);
    if (!videoUrl) {
      const up = await kieUpload(video.bytes, video.mime, `face.${video.mime.includes("quicktime") ? "mov" : video.mime.includes("webm") ? "webm" : "mp4"}`, key, f);
      if (!up) throw new Error(lastKieError() || "Kie AI did not accept the video.");
      videoUrl = up; uploaded.set(vkey, videoUrl);
    }
    const audioUrl = await kieUpload(Buffer.from(speech.bytes), "audio/mpeg", "line.mp3", key, f);
    if (!audioUrl) throw new Error(lastKieError() || "Kie AI did not accept the audio.");
    step("Matching the lips");
    // "lite" is the fast mode for one person facing the camera, which is what a persona video is. The video loops if the line is longer than it.
    const out = await kieTask(key, KIE_LIPSYNC_MODEL, { mode: "lite", video_url: videoUrl, audio_url: audioUrl, align_audio: true }, { pollMs: 3000, totalMs: MAX_WAIT_MS }, f);
    if (!out) { uploaded.delete(vkey); throw new Error(lastKieError() || "Kie AI could not make the clip. Try a clearer face video."); }
    job.url = out; job.status = "done"; step("Ready");
  } catch (e) {
    job.status = "failed";
    job.error = e instanceof Error ? e.message.slice(0, 200) : "Lip-sync failed.";
  }
}

async function run(id: string, p: { id: string; name: string }, voiceId: string, text: string, video: { bytes: Buffer; mime: string; at: number }, key: string, f: F): Promise<void> {
  const job = jobs.get(id);
  if (!job) return;
  const step = (s: string) => { job.step = s; };
  try {
    step("Making the voice");
    const speech = await speakLine(voiceId, text, undefined, f);
    if (!speech.ok) throw new Error(speech.error);
    step("Uploading");
    const vkey = `${p.id}:${video.at}`;
    let videoUrl = uploaded.get(vkey);
    if (!videoUrl) { videoUrl = await upload(video.bytes, video.mime, `face.${video.mime.includes("quicktime") ? "mov" : video.mime.includes("webm") ? "webm" : "mp4"}`, key, f); uploaded.set(vkey, videoUrl); }
    const audioUrl = await upload(Buffer.from(speech.bytes), "audio/mpeg", "line.mp3", key, f);
    step("Matching the lips");
    const sub = await f(`${BASE}/sync-lipsync`, { method: "POST", headers: { "x-api-key": key, "Content-Type": "application/json" }, body: JSON.stringify({ video_url: videoUrl, audio_url: audioUrl }), signal: AbortSignal.timeout(60_000) });
    if (!sub.ok) { if (sub.status === 400 || sub.status === 404 || sub.status === 422) uploaded.delete(vkey); throw await refused(sub); }
    const subJson = (await sub.json().catch(() => ({}))) as { request_id?: unknown };
    const rid = typeof subJson.request_id === "string" ? subJson.request_id : "";
    if (!/^[\w-]{4,80}$/.test(rid)) throw new Error("MuAPI did not start the job.");
    const t0 = Date.now();
    while (Date.now() - t0 < MAX_WAIT_MS) {
      await new Promise((r) => setTimeout(r, 3000));
      const res = await f(`${BASE}/predictions/${encodeURIComponent(rid)}/result`, { headers: { "x-api-key": key }, signal: AbortSignal.timeout(30_000) });
      if (!res.ok) { if (res.status >= 500) continue; throw await refused(res); }
      const r = (await res.json().catch(() => ({}))) as { status?: unknown; outputs?: unknown; error?: unknown };
      if (r.status === "completed") {
        const out = Array.isArray(r.outputs) ? r.outputs.find((x): x is string => typeof x === "string" && x.startsWith("https://")) : undefined;
        if (!out) throw new Error("MuAPI finished but sent no video.");
        job.url = out; job.status = "done"; step("Ready");
        return;
      }
      if (r.status === "failed" || r.status === "cancelled") throw new Error(typeof r.error === "string" && r.error ? `MuAPI could not make the clip: ${r.error.slice(0, 120)}` : "MuAPI could not make the clip. Try a clearer face video.");
    }
    throw new Error("The lip-synced clip took too long. Try a shorter line.");
  } catch (e) {
    job.status = "failed";
    job.error = e instanceof Error && e.name === "TimeoutError" ? "MuAPI took too long to answer." : e instanceof Error ? e.message.slice(0, 200) : "Lip-sync failed.";
  }
}

/** Starts a job and returns its id. The caller has already checked consent, the voice and the video. At most one job per persona at a time. */
export function startLipsync(p: { id: string; name: string }, voiceId: string, text: string, video: { bytes: Buffer; mime: string; at: number }, f: F = fetch): { ok: true; jobId: string } | { ok: false; error: string; status: number } {
  const engine = lipsyncEngine();
  const key = engine === "kie" ? kieKey() : muapiKey();
  if (!engine) return { ok: false, error: "Lip-sync is not set up: KIE_API_KEY (or MUAPI_API_KEY) is missing on the server.", status: 503 };
  prune();
  for (const j of jobs.values()) if (j.personaId === p.id && j.status === "working") return { ok: false, error: "A lip-synced reply is still being made for this persona.", status: 409 };
  const id = randomUUID();
  jobs.set(id, { personaId: p.id, status: "working", step: "Starting", startedAt: Date.now() });
  void (engine === "kie" ? runKie : run)(id, p, voiceId, text.trim().slice(0, 600), video, key, f);
  return { ok: true, jobId: id };
}

export function lipsyncJob(jobId: string, personaId: string): LipsyncJob | null {
  const j = jobs.get(jobId);
  return j && j.personaId === personaId ? j : null;
}
