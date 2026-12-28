// AI Meeting: turns a persona's voice sample into a cloned voice with ElevenLabs "Instant Voice Cloning" (POST /v1/voices/add), and removes it again.
// Server only; the key comes from the connector library (agentKey). Errors are plain words and never contain the key. Needs an ElevenLabs plan with voice cloning (Starter or above).
// Voice Studio (open source, runs on your own server, AGPL-3.0: https://github.com/debpalash/VoiceStudio) is the second choice. It speaks the same ElevenLabs
// calls under /elevenlabs, so it is used when ElevenLabs has no key or refuses. Set VOICESTUDIO_URL (and VOICESTUDIO_API_KEY if it has one). A voice made there is
// stored as "vs-<id>", so speaking and deleting always go back to the service that made it.

import { agentKey } from "@/lib/agents/keys";

const BASE = "https://api.elevenlabs.io/v1";
type F = typeof fetch;

export const cloneKey = (): string => agentKey("elevenlabs", "ELEVENLABS_API_KEY").key;

type Env = Record<string, string | undefined>;
const STUDIO_PREFIX = "vs-";
const ID = /^[\w-]{6,64}$/;
/** The Voice Studio ElevenLabs-compatible base, or null when it is not set up. Only http(s) addresses. */
export function studioBase(env: Env = process.env): string | null {
  const raw = env.VOICESTUDIO_URL?.trim();
  if (!raw) return null;
  try { const u = new URL(raw); if (u.protocol !== "http:" && u.protocol !== "https:") return null; return `${u.origin}${u.pathname.replace(/\/+$/, "")}/elevenlabs/v1`; } catch { return null; }
}
const studioKey = (env: Env = process.env): string => env.VOICESTUDIO_API_KEY?.trim() ?? "";
export const studioConfigured = (env: Env = process.env): boolean => studioBase(env) !== null;
const studioHeaders = (env: Env = process.env): Record<string, string> => (studioKey(env) ? { "xi-api-key": studioKey(env) } : {});
export const cloneConfigured = (): boolean => cloneKey().length > 0 || studioConfigured();
export const isStudioVoice = (voiceId: string): boolean => voiceId.startsWith(STUDIO_PREFIX);

const studioReason = (status: number, message: string): string =>
  status === 401 || status === 403 ? "Voice Studio did not accept the key. Check VOICESTUDIO_API_KEY."
  : status === 422 ? `Voice Studio did not accept the sample${message ? `: ${message.slice(0, 140)}` : ""}. Try a longer, cleaner recording.`
  : `Voice Studio returned ${status}${message ? `: ${message.slice(0, 140)}` : ""}.`;
const studioDown = (e: unknown): string => (e instanceof Error && e.name === "TimeoutError" ? "Voice Studio took too long to answer." : "Voice Studio is not running or can not be reached from this server.");

const reason = (status: number, message: string): string =>
  status === 401 ? `ElevenLabs refused the request (401)${message ? `: ${message.slice(0, 140)}` : ""}. Check the ElevenLabs key in the Shared connector library, and that its plan allows voice cloning (Starter or above).`
  : status === 402 || status === 403 ? `This ElevenLabs plan cannot clone voices${message ? ` (${message.slice(0, 140)})` : ""}. Voice cloning needs the Starter plan or above.`
  : status === 422 ? `ElevenLabs did not accept the sample${message ? `: ${message.slice(0, 140)}` : ""}. Try a longer, cleaner recording.`
  : status === 429 ? "ElevenLabs says too many requests or the credits are used up (429)."
  : `ElevenLabs returned ${status}.`;

type Cloned = { ok: true; voiceId: string } | { ok: false; error: string };

async function studioClone(name: string, bytes: Buffer, mime: string, ext: string, env: Env, f: F): Promise<Cloned> {
  const base = studioBase(env);
  if (!base) return { ok: false, error: "Voice Studio is not set up. Set VOICESTUDIO_URL on the server." };
  try {
    const form = new FormData();
    form.append("name", `Cluvex ${name}`.slice(0, 80));
    form.append("description", "Created by Cluvex AI Meeting with the person's recorded consent.");
    form.append("files", new Blob([new Uint8Array(bytes)], { type: mime }), `sample.${ext}`);
    const res = await f(`${base}/voices/add`, { method: "POST", headers: studioHeaders(env), body: form, signal: AbortSignal.timeout(300_000) }); // cloning on your own computer can be slow
    const j = (await res.json().catch(() => ({}))) as { voice_id?: unknown; detail?: { message?: string } | string };
    if (!res.ok) return { ok: false, error: studioReason(res.status, typeof j.detail === "object" ? j.detail?.message ?? "" : typeof j.detail === "string" ? j.detail : "") };
    const id = typeof j.voice_id === "string" ? `${STUDIO_PREFIX}${j.voice_id}` : "";
    return ID.test(id) ? { ok: true, voiceId: id } : { ok: false, error: "Voice Studio did not return a usable voice id." };
  } catch (e) { return { ok: false, error: studioDown(e) }; }
}

/** Clones with ElevenLabs; when it has no key or refuses, tries Voice Studio. Both reasons are shown when both fail. */
export async function cloneVoice(name: string, bytes: Buffer, mime: string, ext: string, key = cloneKey(), f: F = fetch, env: Env = process.env): Promise<Cloned> {
  const first = await elevenClone(name, bytes, mime, ext, key, f);
  if (first.ok || !studioConfigured(env)) return first;
  const second = await studioClone(name, bytes, mime, ext, env, f);
  if (second.ok) return second;
  return { ok: false, error: key ? `${first.error} Then Voice Studio: ${second.error}` : second.error };
}

async function elevenClone(name: string, bytes: Buffer, mime: string, ext: string, key: string, f: F): Promise<Cloned> {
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
export async function deleteVoice(voiceId: string, key = cloneKey(), f: F = fetch, env: Env = process.env): Promise<boolean> {
  if (isStudioVoice(voiceId)) {
    const base = studioBase(env);
    if (!base || !ID.test(voiceId)) return false;
    try { return (await f(`${base}/voices/${encodeURIComponent(voiceId.slice(STUDIO_PREFIX.length))}`, { method: "DELETE", headers: studioHeaders(env), signal: AbortSignal.timeout(20_000) })).ok; } catch { return false; }
  }
  if (!key || !/^[\w-]{6,64}$/.test(voiceId)) return false;
  try { return (await f(`${BASE}/voices/${encodeURIComponent(voiceId)}`, { method: "DELETE", headers: { "xi-api-key": key }, signal: AbortSignal.timeout(20_000) })).ok; } catch { return false; }
}

/** Speaks a line in a persona's cloned voice. Returns MP3 bytes, or a plain-words error. Never throws; the key never appears in the error. */
export async function speakLine(voiceId: string, text: string, key = cloneKey(), f: F = fetch, env: Env = process.env): Promise<{ ok: true; bytes: ArrayBuffer } | { ok: false; error: string }> {
  if (!ID.test(voiceId)) return { ok: false, error: "This persona has no cloned voice." };
  const line = text.trim().slice(0, 1200);
  if (!line) return { ok: false, error: "Nothing to say." };
  if (isStudioVoice(voiceId)) {
    const base = studioBase(env);
    if (!base) return { ok: false, error: "Voice Studio is not set up. Set VOICESTUDIO_URL on the server." };
    try {
      const res = await f(`${base}/text-to-speech/${encodeURIComponent(voiceId.slice(STUDIO_PREFIX.length))}?output_format=mp3_44100_64`, {
        method: "POST", headers: { ...studioHeaders(env), "Content-Type": "application/json", Accept: "audio/mpeg" }, body: JSON.stringify({ text: line }), signal: AbortSignal.timeout(300_000), // on your own computer the first line also loads the speech engine, which can take minutes
      });
      if (!res.ok) return { ok: false, error: studioReason(res.status, "") };
      return { ok: true, bytes: await res.arrayBuffer() };
    } catch (e) { return { ok: false, error: studioDown(e) }; }
  }
  if (!key) return { ok: false, error: "No ElevenLabs key is set." };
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
export async function transcribeClip(bytes: Buffer, mime: string, key = cloneKey(), f: F = fetch, env: Env = process.env): Promise<{ ok: true; text: string } | { ok: false; error: string; status: number }> {
  const first = await elevenTranscribe(bytes, mime, key, f);
  if (first.ok || !studioConfigured(env)) return first;
  const base = studioBase(env)!;
  try {
    const form = new FormData();
    form.append("model_id", "scribe_v1");
    form.append("file", new Blob([new Uint8Array(bytes)], { type: mime }), `clip.${mime.includes("mp4") ? "mp4" : mime.includes("ogg") ? "ogg" : "webm"}`);
    const res = await f(`${base}/speech-to-text`, { method: "POST", headers: studioHeaders(env), body: form, signal: AbortSignal.timeout(60_000) });
    const j = (await res.json().catch(() => ({}))) as { text?: unknown };
    if (!res.ok) return { ok: false, error: studioReason(res.status, ""), status: 502 };
    return { ok: true, text: typeof j.text === "string" ? j.text.trim().slice(0, 500) : "" };
  } catch (e) { return { ok: false, error: studioDown(e), status: 502 }; }
}

async function elevenTranscribe(bytes: Buffer, mime: string, key: string, f: F): Promise<{ ok: true; text: string } | { ok: false; error: string; status: number }> {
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

/**
 * The voices Voice Studio offers through its ElevenLabs-compatible list: its own default voice plus the voice profiles saved in the app.
 * Ids carry the "vs-" prefix so speaking and deleting go back to Voice Studio. Never throws.
 */
export async function studioVoices(env: Env = process.env, f: F = fetch): Promise<{ ok: true; voices: { id: string; name: string; cloned: boolean }[] } | { ok: false; error: string }> {
  const base = studioBase(env);
  if (!base) return { ok: false, error: "Voice Studio is not set up. Set VOICESTUDIO_URL on the server." };
  try {
    const res = await f(`${base}/voices`, { headers: studioHeaders(env), signal: AbortSignal.timeout(20_000) });
    // While it starts (loading its speech engine) Voice Studio answers 503 with a "starting" message: say so instead of "not running".
    if (res.status === 503) return { ok: false, error: "Voice Studio is still starting. Wait a minute and try again." };
    if (!res.ok) return { ok: false, error: studioReason(res.status, "") };
    const j = (await res.json().catch(() => ({}))) as { voices?: { voice_id?: unknown; name?: unknown; category?: unknown }[] };
    const voices = (j.voices ?? [])
      .filter((v) => typeof v.voice_id === "string" && ID.test(`${STUDIO_PREFIX}${v.voice_id}`))
      .map((v) => ({ id: `${STUDIO_PREFIX}${String(v.voice_id)}`, name: String(v.name ?? "Voice").slice(0, 60), cloned: v.category === "cloned" }));
    return { ok: true, voices };
  } catch (e) { return { ok: false, error: studioDown(e) }; }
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
