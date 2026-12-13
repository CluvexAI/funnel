// Gemini image generation (Google AI), shared by the tools that need a picture: Client Portals product and cover images, ads.
// Returns null on ANY failure (no key, quota, refusal, bad answer) so the caller can fall back to the next engine or to designed art.
// `lastGeminiImageError` says why the last call failed, for the admin, without ever containing the key. Server only.

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";
/** The newest image model that is not a preview; the admin can name another with GEMINI_IMAGE_MODEL. */
export const GEMINI_IMAGE_MODEL = "gemini-3.1-flash-image";
export const GEMINI_IMAGE_FALLBACK_MODEL = "gemini-2.5-flash-image";

export type GeminiAspect = "1:1" | "16:9" | "4:3" | "3:4" | "9:16";
export interface GeminiImage { bytes: Buffer; mime: "image/png" | "image/jpeg" | "image/webp"; model: string }

let lastError = "";
export const lastGeminiImageError = (): string => lastError;

const reason = (status: number, message: string): string =>
  status === 429 ? "Google says the image quota is used up or not enabled for this key (429). Turn on billing for the Google AI project, then try again."
  : status === 401 || status === 403 ? `Google refused the key (${status}). Check the Gemini key in the Shared connector library.`
  : status === 404 ? "Google does not know that image model (404)."
  : `Google returned ${status}${message ? `: ${message.slice(0, 120)}` : ""}.`;

async function once(model: string, key: string, prompt: string, aspect: GeminiAspect, timeoutMs: number, fetcher: typeof fetch): Promise<GeminiImage | null> {
  const res = await fetcher(`${BASE}/${model}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: aspect } } }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const m = ((await res.json().catch(() => ({}))) as { error?: { message?: string } }).error?.message ?? "";
    lastError = reason(res.status, m);
    return null;
  }
  const j = (await res.json().catch(() => ({}))) as { candidates?: { content?: { parts?: { inlineData?: { mimeType?: string; data?: string } }[] }; finishReason?: string }[]; promptFeedback?: { blockReason?: string } };
  const part = j.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  const data = part?.inlineData?.data;
  if (!data) { lastError = j.promptFeedback?.blockReason ? `Google declined the picture (${j.promptFeedback.blockReason}).` : "Google returned no picture."; return null; }
  const mime = part?.inlineData?.mimeType === "image/jpeg" ? "image/jpeg" : part?.inlineData?.mimeType === "image/webp" ? "image/webp" : "image/png";
  const bytes = Buffer.from(data, "base64");
  if (!bytes.length) { lastError = "Google returned an empty picture."; return null; }
  return { bytes, mime, model };
}

/** One picture for the prompt. Tries the main model, then the older one when the main one is unknown to the key. The prompt is the caller's: keep text and logos out of it. */
export async function geminiImage(opts: { prompt: string; key: string; aspect?: GeminiAspect; timeoutMs?: number }, env: Record<string, string | undefined> = process.env, fetcher: typeof fetch = fetch): Promise<GeminiImage | null> {
  lastError = "";
  const key = opts.key.trim();
  if (!key) { lastError = "No Gemini key is set."; return null; }
  const main = env.GEMINI_IMAGE_MODEL?.trim() || GEMINI_IMAGE_MODEL;
  const models = main === GEMINI_IMAGE_FALLBACK_MODEL ? [main] : [main, GEMINI_IMAGE_FALLBACK_MODEL];
  for (let i = 0; i < models.length; i++) {
    try {
      const out = await once(models[i], key, opts.prompt, opts.aspect ?? "1:1", opts.timeoutMs ?? 60_000, fetcher);
      if (out) return out;
      // Only an unknown model is worth trying the older one for; a quota or key problem would fail the same way.
      if (!/\(404\)/.test(lastError)) return null;
    } catch (e) {
      lastError = (e as { name?: string }).name === "TimeoutError" ? "Google did not answer in time." : "Could not reach Google.";
      return null;
    }
  }
  return null;
}
