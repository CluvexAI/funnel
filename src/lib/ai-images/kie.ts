// Kie AI image and video generation (https://docs.kie.ai, "Market" models). A task is created with a POST, checked with a GET until it succeeds, then its
// result file is downloaded. Kie answers errors with HTTP 200 and a `code` in the body, so `code` is always checked. Returns null on ANY failure so the
// caller can use the next engine; `lastKieError` says why (never containing the key). Server only: the key must never reach the browser.

const BASE = "https://api.kie.ai/api/v1/jobs";
const UPLOAD_URL = "https://kieai.redpandaai.co/api/file-stream-upload";
import { KIE_IMAGE_MODEL, KIE_VIDEO_MODEL, kieImageInput, kieVideoInput, type KieImageAspect, type KieVideoAspect } from "./kie-models";
export { KIE_IMAGE_MODEL, KIE_VIDEO_MODEL };
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_BYTES = 80 * 1024 * 1024;
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

export type KieAspect = KieImageAspect;
export interface KieMedia { bytes: Buffer; mime: string; model: string }

let lastError = "";
export const lastKieError = (): string => lastError;

export const kieConfigured = (env: Record<string, string | undefined> = process.env): boolean => !!env.KIE_API_KEY?.trim();

const reason = (code: number, msg: string): string =>
  code === 401 ? "Kie AI refused the key (401). Check KIE_API_KEY."
  : code === 402 ? "The Kie AI credits are used up (402). Add credits, then try again."
  : code === 422 ? `Kie AI did not accept the request${msg ? `: ${msg.slice(0, 120)}` : ""}.`
  : code === 429 ? "Kie AI says too many requests (429). Wait a moment and try again."
  : code === 455 ? "Kie AI is down for maintenance (455)."
  : `Kie AI returned ${code}${msg ? `: ${msg.slice(0, 120)}` : ""}.`;

type Envelope = { code?: number; msg?: string; data?: Record<string, unknown> | null };

const failTimeout = (e: unknown): string => ((e as { name?: string }).name === "TimeoutError" ? "Kie AI did not answer in time." : "Could not reach Kie AI.");

/** Create a task and return its id, without waiting. Null on any failure; `lastKieError` says why. */
export async function kieCreate(key: string, model: string, input: Record<string, unknown>, fetcher: typeof fetch = fetch): Promise<string | null> {
  lastError = "";
  const k = key.trim();
  if (!k) { lastError = "No Kie AI key is set."; return null; }
  try {
    const start = await fetcher(`${BASE}/createTask`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${k}` }, body: JSON.stringify({ model, input }), signal: AbortSignal.timeout(30_000) });
    const sj = (await start.json().catch(() => ({}))) as Envelope;
    const sc = start.ok ? (sj.code ?? 200) : start.status;
    if (sc !== 200) { lastError = reason(sc, String(sj.msg ?? "")); return null; }
    const id = sj.data?.taskId;
    if (typeof id !== "string" || !/^[\w-]{4,100}$/.test(id)) { lastError = "Kie AI did not return a task id."; return null; }
    return id;
  } catch (e) { lastError = failTimeout(e); return null; }
}

/** One look at a task. `error` is a problem with asking (network, key, credits): the task itself may still be running. `failed` is Kie giving up on the task. */
export type KieCheck = { state: "pending" } | { state: "done"; url: string } | { state: "failed"; error: string } | { state: "error"; error: string };

export async function kieCheck(key: string, taskId: string, fetcher: typeof fetch = fetch): Promise<KieCheck> {
  lastError = "";
  const k = key.trim();
  if (!k) { lastError = "No Kie AI key is set."; return { state: "error", error: lastError }; }
  if (!/^[\w-]{4,100}$/.test(taskId)) { lastError = "Kie AI did not return a task id."; return { state: "failed", error: lastError }; }
  try {
    const res = await fetcher(`${BASE}/recordInfo?taskId=${encodeURIComponent(taskId)}`, { headers: { authorization: `Bearer ${k}` }, signal: AbortSignal.timeout(20_000) });
    const j = (await res.json().catch(() => ({}))) as Envelope;
    const c = res.ok ? (j.code ?? 200) : res.status;
    if (c !== 200) { lastError = reason(c, String(j.msg ?? "")); return { state: "error", error: lastError }; }
    const d = j.data ?? {};
    if (d.state === "fail") { lastError = typeof d.failMsg === "string" && d.failMsg ? `Kie AI could not make it: ${d.failMsg.slice(0, 120)}` : "Kie AI could not make it."; return { state: "failed", error: lastError }; }
    if (d.state !== "success") return { state: "pending" }; // waiting, queuing, generating
    let url: unknown;
    try { url = (JSON.parse(String(d.resultJson ?? "{}")) as { resultUrls?: unknown[] }).resultUrls?.[0]; } catch { url = undefined; }
    // Only ever use an https address that Kie returned for this task.
    if (typeof url !== "string" || !url.startsWith("https://")) { lastError = "Kie AI returned no download address."; return { state: "failed", error: lastError }; }
    return { state: "done", url };
  } catch (e) { lastError = failTimeout(e); return { state: "error", error: lastError }; }
}

/** Create a task, wait for it, and return the first result address (https). Null on any failure; `lastKieError` says why. */
export async function kieTask(key: string, model: string, input: Record<string, unknown>, o: { pollMs: number; totalMs: number }, fetcher: typeof fetch = fetch): Promise<string | null> {
  const deadline = Date.now() + o.totalMs;
  const id = await kieCreate(key, model, input, fetcher);
  if (!id) return null;
  for (;;) {
    if (Date.now() > deadline) { lastError = "Kie AI did not finish in time."; return null; }
    await new Promise((r) => setTimeout(r, o.pollMs));
    const c = await kieCheck(key, id, fetcher);
    if (c.state === "done") return c.url;
    if (c.state !== "pending") return null; // lastError was set by kieCheck
  }
}

/** Download a finished result. Null on failure; `lastKieError` says why. */
export async function kieDownload(url: string, kind: "image" | "video" | "audio", fetcher: typeof fetch = fetch): Promise<KieMedia | null> {
  const maxBytes = kind === "image" ? MAX_IMAGE_BYTES : kind === "audio" ? MAX_AUDIO_BYTES : MAX_VIDEO_BYTES;
  try {
    const file = await fetcher(url, { signal: AbortSignal.timeout(60_000) });
    if (!file.ok) { lastError = `The result could not be downloaded (${file.status}).`; return null; }
    const bytes = Buffer.from(await file.arrayBuffer());
    if (!bytes.length) { lastError = "Kie AI returned an empty file."; return null; }
    if (bytes.length > maxBytes) { lastError = "The result file is too large."; return null; }
    const mime = (file.headers.get("content-type") ?? "").split(";")[0].trim() || (kind === "image" ? "image/png" : kind === "audio" ? "audio/mpeg" : "video/mp4");
    return { bytes, mime, model: "" };
  } catch (e) { lastError = failTimeout(e); return null; }
}

/** Copy a file to Kie so a model can read it from a public address. Free; Kie deletes the file after 24 hours. Null on failure. */
export async function kieUpload(bytes: Buffer, mime: string, name: string, key: string, fetcher: typeof fetch = fetch): Promise<string | null> {
  lastError = "";
  const k = key.trim();
  if (!k) { lastError = "No Kie AI key is set."; return null; }
  try {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(bytes)], { type: mime }), name);
    form.append("uploadPath", "cluvex");
    form.append("fileName", name);
    const res = await fetcher(UPLOAD_URL, { method: "POST", headers: { authorization: `Bearer ${k}` }, body: form, signal: AbortSignal.timeout(120_000) });
    const j = (await res.json().catch(() => ({}))) as { code?: number; msg?: string; data?: { downloadUrl?: unknown } | null };
    const c = res.ok ? (j.code ?? 200) : res.status;
    if (c !== 200) { lastError = reason(c, String(j.msg ?? "")); return null; }
    const url = j.data?.downloadUrl;
    if (typeof url !== "string" || !url.startsWith("https://")) { lastError = "Kie AI did not accept the upload."; return null; }
    return url;
  } catch (e) {
    lastError = (e as { name?: string }).name === "TimeoutError" ? "Kie AI did not answer in time." : "Could not reach Kie AI.";
    return null;
  }
}

async function generate(kind: "image" | "video", key: string, model: string, input: Record<string, unknown>, o: { pollMs: number; totalMs: number }, fetcher: typeof fetch): Promise<KieMedia | null> {
  const url = await kieTask(key, model, input, o, fetcher);
  if (!url) return null;
  const got = await kieDownload(url, kind, fetcher);
  return got ? { ...got, model } : null;
}

/** `model` is the connector's choice; else KIE_IMAGE_MODEL; else the default. If the chosen model fails (not for a bad key or no credits), the default model is tried once. */
export async function kieImage(opts: { prompt: string; key: string; aspect?: KieAspect; model?: string; timeoutMs?: number }, env: Record<string, string | undefined> = process.env, fetcher: typeof fetch = fetch, pollMs = 3000): Promise<KieMedia | null> {
  const model = opts.model?.trim() || env.KIE_IMAGE_MODEL?.trim() || KIE_IMAGE_MODEL;
  const aspect = opts.aspect ?? "1:1";
  const run = (m: string) => generate("image", opts.key, m, kieImageInput(m, opts.prompt, aspect), { pollMs, totalMs: opts.timeoutMs ?? 120_000 }, fetcher);
  const first = await run(model);
  if (first || model === KIE_IMAGE_MODEL || /\((401|402)\)/.test(lastError)) return first;
  const why = lastError;
  const second = await run(KIE_IMAGE_MODEL);
  if (!second) lastError = `${why} The default model failed too: ${lastError}`;
  return second;
}

/** A short brand clip from text: 5 or 10 seconds, 720p. Videos can take several minutes, so the default wait is 8 minutes. */
export async function kieVideo(opts: { prompt: string; key: string; aspect?: KieVideoAspect; seconds?: 5 | 10; model?: string; timeoutMs?: number }, env: Record<string, string | undefined> = process.env, fetcher: typeof fetch = fetch, pollMs = 5000): Promise<KieMedia | null> {
  const model = opts.model?.trim() || env.KIE_VIDEO_MODEL?.trim() || KIE_VIDEO_MODEL;
  return generate("video", opts.key, model, kieVideoInput(model, opts.prompt, opts.aspect ?? "16:9", opts.seconds ?? 5), { pollMs, totalMs: opts.timeoutMs ?? 480_000 }, fetcher);
}
