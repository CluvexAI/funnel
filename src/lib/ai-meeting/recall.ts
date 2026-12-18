// Recall.ai meeting-bot client. The key is read from RECALL_API_KEY (server env only, never sent to the browser).
// Region: RECALL_REGION (default us-east-1). All calls take an injectable fetch so tests never touch the network.

import { createHmac, timingSafeEqual } from "node:crypto";

export type Fetch = typeof fetch;
export type RecallEnv = Record<string, string | undefined>;

const REGIONS = ["us-east-1", "us-west-2", "eu-central-1", "ap-northeast-1"];
export const recallConfigured = (env: RecallEnv = process.env): boolean => Boolean(env.RECALL_API_KEY?.trim());
/** A Recall key only works in the region where its account was made. The region that answered for a key is remembered, so a wrong RECALL_REGION costs one extra try, once. */
const FOUND = new Map<string, string>();
const regionOf = (env: RecallEnv): string => {
  const r = (env.RECALL_REGION || "us-east-1").trim();
  return REGIONS.includes(r) ? r : "us-east-1";
};
const baseOf = (region: string): string => `https://${region}.recall.ai/api/v1`;
export function recallBase(env: RecallEnv = process.env): string {
  return baseOf(FOUND.get(env.RECALL_API_KEY?.trim() ?? "") ?? regionOf(env));
}

export class RecallError extends Error { constructor(message: string, readonly status = 0) { super(message); } }

async function call(path: string, init: RequestInit, env: RecallEnv, f: Fetch): Promise<unknown> {
  const key = env.RECALL_API_KEY?.trim();
  if (!key) throw new RecallError("The meeting service is not set up yet (RECALL_API_KEY is missing).");
  const send = async (region: string): Promise<Response> => {
    try {
      return await f(`${baseOf(region)}${path}`, { ...init, headers: { Authorization: `Token ${key}`, "Content-Type": "application/json", Accept: "application/json", ...(init.headers ?? {}) }, signal: AbortSignal.timeout(20_000) });
    } catch { throw new RecallError("Could not reach the meeting service. Try again."); }
  };
  const first = FOUND.get(key) ?? regionOf(env);
  let res = await send(first);
  // 401 means "not this region's key": nothing was created, so it is safe to ask the other regions.
  if (res.status === 401 && !FOUND.has(key)) {
    for (const region of REGIONS.filter((r) => r !== first)) {
      const again = await send(region);
      if (again.status !== 401) { res = again; FOUND.set(key, region); break; }
    }
  } else if (res.ok && !FOUND.has(key)) FOUND.set(key, first);
  const text = await res.text().catch(() => "");
  let json: unknown = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
  if (!res.ok) {
    const detail = json && typeof json === "object" && "detail" in json ? String((json as { detail: unknown }).detail) : "";
    throw new RecallError(res.status === 401 || res.status === 403 ? "The meeting service rejected the key." : detail.slice(0, 200) || `The meeting service answered ${res.status}.`, res.status);
  }
  return json;
}

/** A silent MP3 (3 frames, MPEG-1 Layer III, 128 kbps, 44.1 kHz). Recall only allows its output_audio endpoint on a bot created with an automatic_audio_output, so every bot gets this silent one. */
const SILENT_MP3_B64 = Buffer.concat(Array.from({ length: 3 }, () => Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(413)]))).toString("base64");

/** Width and height of a JPEG, or null when it cannot be read. */
export function jpegSize(b: Buffer): { w: number; h: number } | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { i += 2; continue; }
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}
/** Recall wants the camera picture as a 16:9 JPEG. Anything else is left out, so the bot keeps Recall's default tile instead of a stretched face. */
export const cameraOk = (b: Buffer): boolean => { const s = jpegSize(b); return Boolean(s && s.h > 0 && Math.abs(s.w / s.h - 16 / 9) < 0.06 && b.length < 5 * 1024 * 1024); };

/** Speak a short MP3 clip into the meeting through the bot (Recall output_audio). */
export async function speakAudio(botId: string, mp3: Buffer, env: RecallEnv = process.env, f: Fetch = fetch): Promise<void> {
  await call(`/bot/${encodeURIComponent(botId)}/output_audio/`, { method: "POST", body: JSON.stringify({ kind: "mp3", b64_data: mp3.toString("base64") }) }, env, f);
}

/**
 * Checks that a webhook request really comes from Recall (the workspace verification secret, "whsec_…"). Recall signs `id.timestamp.body` with
 * HMAC-SHA256 and sends it in the webhook-* (or svix-*) headers. A request older than five minutes is refused, so a captured one cannot be replayed.
 */
export function verifyRecallRequest(secret: string, headers: { get(name: string): string | null }, body: string, now = Date.now(), toleranceSec = 300): boolean {
  if (!secret.startsWith("whsec_")) return false;
  const id = headers.get("webhook-id") ?? headers.get("svix-id");
  const ts = headers.get("webhook-timestamp") ?? headers.get("svix-timestamp");
  const sigs = headers.get("webhook-signature") ?? headers.get("svix-signature");
  if (!id || !ts || !sigs) return false;
  const sent = Number(ts);
  if (!Number.isFinite(sent) || Math.abs(now / 1000 - sent) > toleranceSec) return false;
  const expected = createHmac("sha256", Buffer.from(secret.slice(6), "base64")).update(`${id}.${ts}.${body}`).digest();
  return sigs.split(" ").some((part) => {
    const [version, sig] = part.split(",");
    if (version !== "v1" || !sig) return false;
    const got = Buffer.from(sig, "base64");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

/**
 * The live transcription service for a persona's language. Recall's own streaming has a fast mode ("prioritize_low_latency", answers in 1-3 seconds)
 * but only for English; its default mode and every other language are chunked after the fact, which delivered lines minutes late.
 * For Hindi and Hinglish a Deepgram real-time model is used when RECALL_TRANSCRIPT_PROVIDER=deepgram_streaming (the Deepgram key is added once in
 * the Recall dashboard); otherwise the slow default is kept and the page says so.
 */
export function transcriptProvider(language: string | undefined, env: RecallEnv = process.env): Record<string, unknown> {
  const l = (language || "English").trim().toLowerCase();
  if (l === "english") return { recallai_streaming: { mode: "prioritize_low_latency", language_code: "en" } };
  if (env.RECALL_TRANSCRIPT_PROVIDER?.trim() === "deepgram_streaming" && (l === "hindi" || l === "hinglish")) {
    return { deepgram_streaming: { model: "nova-3", language: l === "hindi" ? "hi" : "multi" } };
  }
  return { recallai_streaming: {} };
}
/** Is live transcription fast for this language with the current setup? */
export const fastTranscript = (language: string | undefined, env: RecallEnv = process.env): boolean => !("recallai_streaming" in transcriptProvider(language, env) && Object.keys((transcriptProvider(language, env).recallai_streaming as object)).length === 0);

/** Show a webpage you host as the bot's screen share (Recall Output Media). The page is shown at 1280x720 and follows what the page does. */
export async function startScreenshare(botId: string, url: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<void> {
  await call(`/bot/${encodeURIComponent(botId)}/output_media/`, { method: "POST", body: JSON.stringify({ screenshare: { kind: "webpage", config: { url } } }) }, env, f);
}
/** Stop the screen share; the camera is left alone. */
export async function stopScreenshare(botId: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<void> {
  await call(`/bot/${encodeURIComponent(botId)}/output_media/`, { method: "DELETE", body: JSON.stringify({ screenshare: true }) }, env, f);
}

/** Send a labelled bot into the meeting. Returns the bot id. A bot that will share slides gets no still camera picture: Recall says automatic_video_output cannot be combined with a webpage camera or screenshare. */
export async function joinMeeting(args: { url: string; name: string; intro: string; /** A bigger bot (Recall's web_4_core) that can render a shared webpage smoothly: used when a deck will be shared. */ bigBot?: boolean; /** https address that receives live transcript lines. Without it the transcript is fetched after the call. */ webhookUrl?: string; /** 16:9 JPEG shown as the bot's camera. */ cameraJpeg?: Buffer; /** https address of the animated-face page. The bot's camera is that page (Recall Output Media); it also plays the AI's voice. Needs the bigger bot, and replaces the still camera picture. */ faceUrl?: string; /** The persona's language (English, Hindi, …). Picks the live transcription service. */ language?: string }, env: RecallEnv = process.env, f: Fetch = fetch): Promise<string> {
  const bigBot = Boolean(args.bigBot || args.faceUrl);
  const realtime = args.webhookUrl ? { realtime_endpoints: [{ type: "webhook", url: args.webhookUrl, events: ["transcript.data", ...PARTICIPANT_EVENTS] }] } : {};
  const r = await call("/bot/", {
    method: "POST",
    body: JSON.stringify({
      meeting_url: args.url,
      bot_name: args.name,
      ...(bigBot ? { variant: { zoom: "web_4_core", google_meet: "web_4_core", microsoft_teams: "web_4_core", webex: "web_4_core" } } : {}),
      // Recall's defaults send the bot home 2 seconds after everyone has left, so one dropped connection ended the meeting. Give people time to come back.
      automatic_leave: { waiting_room_timeout: 1800, noone_joined_timeout: 1800, everyone_left_timeout: { timeout: 600 } },
      chat: { on_bot_join: { send_to: "everyone", message: args.intro } },
      automatic_audio_output: { in_call_recording: { data: { kind: "mp3", b64_data: SILENT_MP3_B64 } } },
      ...(args.faceUrl ? { output_media: { camera: { kind: "webpage", config: { url: args.faceUrl } } } } : {}),
      ...(args.cameraJpeg && !bigBot && cameraOk(args.cameraJpeg) ? { automatic_video_output: { in_call_recording: { kind: "jpeg", b64_data: args.cameraJpeg.toString("base64") } } } : {}),
      recording_config: { transcript: { provider: transcriptProvider(args.language, env) }, ...realtime },
    }),
  }, env, f) as { id?: unknown } | null;
  if (!r || typeof r.id !== "string") throw new RecallError("The meeting service did not return a bot.");
  return r.id;
}

export async function leaveMeeting(botId: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<void> {
  await call(`/bot/${encodeURIComponent(botId)}/leave_call/`, { method: "POST", body: "{}" }, env, f);
}
export async function postChat(botId: string, message: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<void> {
  await call(`/bot/${encodeURIComponent(botId)}/send_chat_message/`, { method: "POST", body: JSON.stringify({ message: message.slice(0, 1500), to: "everyone" }) }, env, f);
}

export interface BotStatus { code: string; state: "joining" | "live" | "ended" | "failed" }
/** The bot's latest status, mapped to the app's states. */
export async function botStatus(botId: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<BotStatus> {
  const r = await call(`/bot/${encodeURIComponent(botId)}/`, { method: "GET" }, env, f) as { status_changes?: { code?: string }[] } | null;
  const code = r?.status_changes?.at(-1)?.code ?? "joining_call";
  return { code, state: mapStatus(code) };
}
export function mapStatus(code: string): BotStatus["state"] {
  if (code === "fatal") return "failed";
  if (code === "call_ended" || code === "done" || code === "media_expired") return "ended";
  if (code === "in_call_recording" || code === "in_call_not_recording") return "live";
  return "joining";
}

/** Who-said-what lines, when the transcript is ready. Empty while it is still being made. */
export async function fetchTranscript(botId: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<{ speaker: string; text: string }[]> {
  const r = await call(`/bot/${encodeURIComponent(botId)}/transcript/`, { method: "GET" }, env, f);
  if (!Array.isArray(r)) return [];
  const out: { speaker: string; text: string }[] = [];
  for (const seg of r as { speaker?: unknown; words?: { text?: unknown }[] }[]) {
    const text = (seg.words ?? []).map((w) => (typeof w.text === "string" ? w.text : "")).join(" ").trim();
    if (text) out.push({ speaker: typeof seg.speaker === "string" ? seg.speaker : "Speaker", text });
  }
  return out;
}

/** Who comes and goes, and who shares a screen. Joins and leaves are what let the app count people who only listen. */
export const PARTICIPANT_EVENTS = ["participant_events.join", "participant_events.leave", "participant_events.screenshare_on", "participant_events.screenshare_off"] as const;
export type ParticipantKind = "join" | "leave" | "screenshare_on" | "screenshare_off";
/** A participant event from the meeting service, or null when the shape is not recognised. */
export function parseParticipantEvent(body: unknown): { botId: string; kind: ParticipantKind; name: string; at: number } | null {
  const b = body as { event?: unknown; data?: { data?: { participant?: { name?: unknown }; timestamp?: { absolute?: unknown } }; bot?: { id?: unknown } } } | null;
  if (!b || typeof b.event !== "string") return null;
  const kind = b.event.replace(/^participant_events\./, "");
  if (kind !== "join" && kind !== "leave" && kind !== "screenshare_on" && kind !== "screenshare_off") return null;
  const botId = b.data?.bot?.id;
  const name = b.data?.data?.participant?.name;
  if (typeof botId !== "string" || typeof name !== "string" || !name.trim()) return null;
  const t = typeof b.data?.data?.timestamp?.absolute === "string" ? Date.parse(b.data.data.timestamp.absolute) : NaN;
  return { botId, kind, name: name.trim().slice(0, 80), at: Number.isFinite(t) ? t : Date.now() };
}

/** One live transcript event from the meeting service: who spoke and what, plus the bot it belongs to. Null when the shape is not recognised. */
export function parseTranscriptEvent(body: unknown): { botId: string; speaker: string; text: string } | null {
  const b = body as { event?: unknown; data?: { data?: { words?: { text?: unknown }[]; participant?: { name?: unknown } }; bot?: { id?: unknown } } } | null;
  if (!b || (b.event !== undefined && b.event !== "transcript.data")) return null;
  const inner = b.data?.data;
  const botId = b.data?.bot?.id;
  if (!inner || typeof botId !== "string") return null;
  const text = (inner.words ?? []).map((w) => (typeof w.text === "string" ? w.text : "")).join(" ").replace(/\s+/g, " ").trim();
  const name = inner.participant?.name;
  if (!text) return null;
  return { botId, speaker: typeof name === "string" && name.trim() ? name.trim().slice(0, 80) : "Speaker", text: text.slice(0, 1500) };
}

/** Does the key work? A cheap list call. */
export async function checkRecall(env: RecallEnv = process.env, f: Fetch = fetch): Promise<{ ok: boolean; message: string }> {
  if (!recallConfigured(env)) return { ok: false, message: "RECALL_API_KEY is not set." };
  try { await call("/bot/?page_size=1", { method: "GET" }, env, f); return { ok: true, message: "Connected" }; }
  catch (e) { return { ok: false, message: e instanceof Error ? e.message : "Could not check." }; }
}
