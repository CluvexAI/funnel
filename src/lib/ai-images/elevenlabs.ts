// ElevenLabs image and video generation ("flows"), for Client Portal pictures and brand clips. A generation is started with a POST, checked with a GET until
// it is completed, then its signed result URL is downloaded. Returns null on ANY failure so the caller can use the next engine; `lastElevenError` says why
// (never containing the key). The paid plan matters: the Starter plan answers 402, the images and videos need Pro or above. Server only.

const BASE = "https://api.elevenlabs.io/v1/flows";
export const ELEVEN_IMAGE_MODEL = "gemini-3.1-flash-image";
export const ELEVEN_VIDEO_MODEL = "veo-3.1-fast-generate-001";
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_BYTES = 80 * 1024 * 1024;

export type ElevenAspect = "1:1" | "16:9" | "9:16" | "4:3" | "3:4";
export interface ElevenMedia { bytes: Buffer; mime: string; model: string }

let lastError = "";
export const lastElevenError = (): string => lastError;

const reason = (status: number, code: string, message: string): string =>
  status === 402 ? "ElevenLabs needs a Pro plan or above for images and videos. Upgrade the plan for this key, then try again."
  : status === 401 ? "ElevenLabs refused the key (401). Check the ElevenLabs key in the Shared connector library."
  : status === 403 ? "This ElevenLabs key may not create images or videos (403). Give it the right permissions."
  : status === 422 ? `ElevenLabs did not accept the request${message ? `: ${message.slice(0, 120)}` : ""}.`
  : status === 429 ? "ElevenLabs says too many requests or the credits are used up (429)."
  : `ElevenLabs returned ${status}${code ? ` (${code})` : ""}.`;

const FAILED: Record<string, string> = {
  moderated: "ElevenLabs declined the prompt (moderation).", timeout: "ElevenLabs took too long to make it.", model_error: "The model could not make it.",
  invalid_parameters: "ElevenLabs did not accept the settings.", charging_failed: "ElevenLabs could not charge the credits.",
};

async function generate(kind: "image" | "video", key: string, body: Record<string, unknown>, o: { pollMs: number; totalMs: number; maxBytes: number }, fetcher: typeof fetch): Promise<ElevenMedia | null> {
  lastError = "";
  const k = key.trim();
  if (!k) { lastError = "No ElevenLabs key is set."; return null; }
  const model = String(body.model_id);
  const deadline = Date.now() + o.totalMs;
  try {
    const start = await fetcher(`${BASE}/${kind}`, { method: "POST", headers: { "content-type": "application/json", "xi-api-key": k }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
    if (!start.ok) {
      const d = ((await start.json().catch(() => ({}))) as { detail?: { code?: string; message?: string } | string }).detail;
      lastError = reason(start.status, typeof d === "object" ? d?.code ?? "" : "", typeof d === "object" ? d?.message ?? "" : typeof d === "string" ? d : "");
      return null;
    }
    const id = ((await start.json().catch(() => ({}))) as { id?: unknown }).id;
    if (typeof id !== "string" || !/^[\w-]{4,80}$/.test(id)) { lastError = "ElevenLabs did not return a generation id."; return null; }
    for (;;) {
      if (Date.now() > deadline) { lastError = "ElevenLabs did not finish in time."; return null; }
      await new Promise((r) => setTimeout(r, o.pollMs));
      const res = await fetcher(`${BASE}/${kind}/${encodeURIComponent(id)}`, { headers: { "xi-api-key": k }, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) { lastError = reason(res.status, "", ""); return null; }
      const j = (await res.json().catch(() => ({}))) as { status?: string; content_url?: string; content_mime_type?: string; failure_reason?: string; error_message?: string };
      if (j.status === "failed") { lastError = FAILED[j.failure_reason ?? ""] ?? j.error_message?.slice(0, 120) ?? "ElevenLabs could not make it."; return null; }
      if (j.status !== "completed") continue;
      // Only ever download from an https address that ElevenLabs returned for this generation.
      if (typeof j.content_url !== "string" || !j.content_url.startsWith("https://")) { lastError = "ElevenLabs returned no download address."; return null; }
      const file = await fetcher(j.content_url, { signal: AbortSignal.timeout(60_000) });
      if (!file.ok) { lastError = `The result could not be downloaded (${file.status}).`; return null; }
      const bytes = Buffer.from(await file.arrayBuffer());
      if (!bytes.length) { lastError = "ElevenLabs returned an empty file."; return null; }
      if (bytes.length > o.maxBytes) { lastError = "The result file is too large."; return null; }
      const mime = j.content_mime_type || file.headers.get("content-type") || (kind === "image" ? "image/png" : "video/mp4");
      return { bytes, mime, model };
    }
  } catch (e) {
    lastError = (e as { name?: string }).name === "TimeoutError" ? "ElevenLabs did not answer in time." : "Could not reach ElevenLabs.";
    return null;
  }
}

export async function elevenImage(opts: { prompt: string; key: string; aspect?: ElevenAspect; resolution?: "512" | "1K" | "2K"; timeoutMs?: number }, env: Record<string, string | undefined> = process.env, fetcher: typeof fetch = fetch, pollMs = 1500): Promise<ElevenMedia | null> {
  const model = env.ELEVENLABS_IMAGE_MODEL?.trim() || ELEVEN_IMAGE_MODEL;
  return generate("image", opts.key, { model_id: model, prompt: opts.prompt, aspect_ratio: opts.aspect ?? "1:1", resolution: opts.resolution ?? "1K" }, { pollMs, totalMs: opts.timeoutMs ?? 90_000, maxBytes: MAX_IMAGE_BYTES }, fetcher);
}

/** A short brand clip. Silent by default (a shop hero plays muted); 4, 6 or 8 seconds for the Veo models. */
export async function elevenVideo(opts: { prompt: string; key: string; aspect?: "16:9" | "9:16"; seconds?: 4 | 6 | 8; timeoutMs?: number }, env: Record<string, string | undefined> = process.env, fetcher: typeof fetch = fetch, pollMs = 5000): Promise<ElevenMedia | null> {
  const model = env.ELEVENLABS_VIDEO_MODEL?.trim() || ELEVEN_VIDEO_MODEL;
  return generate("video", opts.key, { model_id: model, prompt: opts.prompt, aspect_ratio: opts.aspect ?? "16:9", duration_secs: opts.seconds ?? 6, resolution: "720p", generate_audio: false }, { pollMs, totalMs: opts.timeoutMs ?? 240_000, maxBytes: MAX_VIDEO_BYTES }, fetcher);
}
