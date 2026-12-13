// AI Meeting: turns a persona's voice sample into a cloned voice with ElevenLabs "Instant Voice Cloning" (POST /v1/voices/add), and removes it again.
// Server only; the key comes from the connector library (agentKey). Errors are plain words and never contain the key. Needs an ElevenLabs plan with voice cloning (Starter or above).

import { agentKey } from "@/lib/agents/keys";

const BASE = "https://api.elevenlabs.io/v1";
type F = typeof fetch;

export const cloneKey = (): string => agentKey("elevenlabs", "ELEVENLABS_API_KEY").key;
export const cloneConfigured = (): boolean => cloneKey().length > 0;

const reason = (status: number, message: string): string =>
  status === 401 ? "ElevenLabs refused the key (401). Check the ElevenLabs key in the Shared connector library."
  : status === 402 || status === 403 ? "This ElevenLabs plan cannot clone voices. Voice cloning needs the Starter plan or above."
  : status === 422 ? `ElevenLabs did not accept the sample${message ? `: ${message.slice(0, 140)}` : ""}. Try a longer, cleaner recording.`
  : status === 429 ? "ElevenLabs says too many requests or the credits are used up (429)."
  : `ElevenLabs returned ${status}.`;

export async function cloneVoice(name: string, bytes: Buffer, mime: string, ext: string, key = cloneKey(), f: F = fetch): Promise<{ ok: true; voiceId: string } | { ok: false; error: string }> {
  if (!key) return { ok: false, error: "No ElevenLabs key is set. Add one in the Shared connector library." };
  try {
    const form = new FormData();
    form.append("name", `Cluvex ${name}`.slice(0, 80));
    form.append("description", "Created by Cluvex AI Meeting with the person's recorded consent.");
    form.append("remove_background_noise", "true");
    form.append("files", new Blob([new Uint8Array(bytes)], { type: mime }), `sample.${ext}`);
    const res = await f(`${BASE}/voices/add`, { method: "POST", headers: { "xi-api-key": key }, body: form, signal: AbortSignal.timeout(120_000) });
    const j = (await res.json().catch(() => ({}))) as { voice_id?: unknown; detail?: { message?: string } | string };
    if (!res.ok) return { ok: false, error: reason(res.status, typeof j.detail === "object" ? j.detail?.message ?? "" : typeof j.detail === "string" ? j.detail : "") };
    return typeof j.voice_id === "string" && /^[\w-]{6,64}$/.test(j.voice_id) ? { ok: true, voiceId: j.voice_id } : { ok: false, error: "ElevenLabs did not return a voice id." };
  } catch (e) {
    return { ok: false, error: e instanceof Error && e.name === "TimeoutError" ? "ElevenLabs took too long to answer." : "Could not reach ElevenLabs." };
  }
}

/** Best effort: the voice is removed from ElevenLabs when consent is withdrawn or the persona is deleted. Never throws. */
export async function deleteVoice(voiceId: string, key = cloneKey(), f: F = fetch): Promise<boolean> {
  if (!key || !/^[\w-]{6,64}$/.test(voiceId)) return false;
  try { return (await f(`${BASE}/voices/${encodeURIComponent(voiceId)}`, { method: "DELETE", headers: { "xi-api-key": key }, signal: AbortSignal.timeout(20_000) })).ok; } catch { return false; }
}

/** Speaks a line in a persona's cloned voice. Returns MP3 bytes, or a plain-words error. Never throws; the key never appears in the error. */
export async function speakLine(voiceId: string, text: string, key = cloneKey(), f: F = fetch): Promise<{ ok: true; bytes: ArrayBuffer } | { ok: false; error: string }> {
  if (!key) return { ok: false, error: "No ElevenLabs key is set." };
  if (!/^[\w-]{6,64}$/.test(voiceId)) return { ok: false, error: "This persona has no cloned voice." };
  const line = text.trim().slice(0, 1200);
  if (!line) return { ok: false, error: "Nothing to say." };
  try {
    const res = await f(`${BASE}/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_64`, {
      method: "POST",
      headers: { "xi-api-key": key, "Content-Type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({ text: line, model_id: "eleven_flash_v2_5" }), // flash: about a third of the delay of multilingual_v2, same Indian languages
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) return { ok: false, error: reason(res.status, "") };
    return { ok: true, bytes: await res.arrayBuffer() };
  } catch (e) {
    return { ok: false, error: e instanceof Error && e.name === "TimeoutError" ? "ElevenLabs took too long to answer." : "Could not reach ElevenLabs." };
  }
}

/** Speech to text for browsers with no built-in recognition (Firefox): ElevenLabs Scribe, language detected by itself. Never throws. */
export async function transcribeClip(bytes: Buffer, mime: string, key = cloneKey(), f: F = fetch): Promise<{ ok: true; text: string } | { ok: false; error: string; status: number }> {
  if (!key) return { ok: false, error: "Speech recognition in this browser needs an ElevenLabs key. Add one in the Shared connector library, or type instead.", status: 503 };
  try {
    const form = new FormData();
    form.append("model_id", "scribe_v1");
    form.append("file", new Blob([new Uint8Array(bytes)], { type: mime }), `clip.${mime.includes("mp4") ? "mp4" : mime.includes("ogg") ? "ogg" : "webm"}`);
    const res = await f(`${BASE}/speech-to-text`, { method: "POST", headers: { "xi-api-key": key }, body: form, signal: AbortSignal.timeout(30_000) });
    const j = (await res.json().catch(() => ({}))) as { text?: unknown };
    if (!res.ok) return { ok: false, error: reason(res.status, ""), status: 502 };
    return { ok: true, text: typeof j.text === "string" ? j.text.trim().slice(0, 500) : "" };
  } catch (e) {
    return { ok: false, error: e instanceof Error && e.name === "TimeoutError" ? "ElevenLabs took too long to answer." : "Could not reach ElevenLabs.", status: 502 };
  }
}

export interface ReadyVoice { id: string; name: string; description: string; previewUrl: string }
let readyCache: { at: number; key: string; voices: ReadyVoice[] } | null = null;

/** ElevenLabs' ready-made voices only. Cloned voices are left out on purpose: they belong to other personas (and other accounts) and need their owner's consent. */
export async function readyVoices(key = cloneKey(), f: F = fetch): Promise<{ ok: true; voices: ReadyVoice[] } | { ok: false; error: string }> {
  if (!key) return { ok: false, error: "No ElevenLabs key is set." };
  if (readyCache && readyCache.key === key && Date.now() - readyCache.at < 10 * 60_000) return { ok: true, voices: readyCache.voices };
  try {
    const res = await f(`${BASE}/voices?page_size=100`, { headers: { "xi-api-key": key }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return { ok: false, error: reason(res.status, "") };
    const j = (await res.json().catch(() => ({}))) as { voices?: { voice_id?: unknown; name?: unknown; category?: unknown; description?: unknown; preview_url?: unknown; labels?: Record<string, unknown> }[] };
    const voices = (j.voices ?? [])
      .filter((v) => v.category === "premade" && typeof v.voice_id === "string" && /^[\w-]{6,64}$/.test(v.voice_id))
      .map((v) => ({
        id: String(v.voice_id), name: String(v.name ?? "Voice").slice(0, 60),
        description: [v.labels?.gender, v.labels?.accent, v.labels?.descriptive ?? v.labels?.description].filter((x) => typeof x === "string" && x).join(", ").slice(0, 80),
        previewUrl: typeof v.preview_url === "string" && v.preview_url.startsWith("https://") ? v.preview_url : "",
      }));
    readyCache = { at: Date.now(), key, voices };
    return { ok: true, voices };
  } catch { return { ok: false, error: "Could not reach ElevenLabs." }; }
}
