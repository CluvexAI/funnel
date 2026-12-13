// Meeting BaaS meeting-bot client (API v2, https://docs.meetingbaas.com/api-v2). The key is read from MEETING_BAAS_API_KEY
// (server env only, never sent to the browser). Same functions as recall.ts; every call takes an injectable fetch so tests never touch the network.

import { assertPublicUrl } from "@/lib/agents/net-guard";
import { RecallError, type BotStatus, type Fetch, type RecallEnv } from "./recall";

const BASE = "https://api.meetingbaas.com/v2";
export const baasConfigured = (env: RecallEnv = process.env): boolean => Boolean(env.MEETING_BAAS_API_KEY?.trim());

async function call(path: string, init: RequestInit, env: RecallEnv, f: Fetch): Promise<unknown> {
  const key = env.MEETING_BAAS_API_KEY?.trim();
  if (!key) throw new RecallError("The meeting service is not set up yet (MEETING_BAAS_API_KEY is missing).");
  let res: Response;
  try {
    res = await f(`${BASE}${path}`, { ...init, headers: { "x-meeting-baas-api-key": key, "Content-Type": "application/json", Accept: "application/json", ...(init.headers ?? {}) }, signal: AbortSignal.timeout(20_000) });
  } catch { throw new RecallError("Could not reach the meeting service. Try again."); }
  const text = await res.text().catch(() => "");
  let json: unknown = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
  if (!res.ok) {
    const j = json as { message?: unknown; error?: unknown; detail?: unknown } | null;
    const detail = [j?.message, j?.error, j?.detail].find((x) => typeof x === "string") as string | undefined;
    throw new RecallError(res.status === 401 || res.status === 403 ? "The meeting service rejected the key." : (detail ?? "").slice(0, 200) || `The meeting service answered ${res.status}.`, res.status);
  }
  return json;
}
const data = (r: unknown): Record<string, unknown> => ((r as { data?: unknown } | null)?.data && typeof (r as { data: unknown }).data === "object" ? (r as { data: Record<string, unknown> }).data : {});

/** Send a labelled bot into the meeting. Returns the bot id. The introduction is posted in the meeting chat when the bot joins. */
export async function joinMeeting(args: { url: string; name: string; intro: string }, env: RecallEnv = process.env, f: Fetch = fetch): Promise<string> {
  const r = await call("/bots", {
    method: "POST",
    body: JSON.stringify({
      meeting_url: args.url,
      bot_name: args.name,
      entry_message: args.intro.slice(0, 4000),
      recording_mode: "audio_only",
      transcription_enabled: true,
      transcription_config: { provider: "gladia" },
    }),
  }, env, f);
  const id = data(r).bot_id;
  if (typeof id !== "string" || !id) throw new RecallError("The meeting service did not return a bot.");
  return id;
}

export async function leaveMeeting(botId: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<void> {
  await call(`/bots/${encodeURIComponent(botId)}/leave`, { method: "POST", body: "{}" }, env, f);
}
export async function postChat(botId: string, message: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<void> {
  await call(`/bots/${encodeURIComponent(botId)}/send-chat-message`, { method: "POST", body: JSON.stringify({ message: message.slice(0, 4000) }) }, env, f);
}

/** The service's status code to the app's states. Unknown codes count as still joining. */
export function mapBaasStatus(code: string): BotStatus["state"] {
  if (["failed", "bot_rejected", "invalid_meeting_url", "meeting_error", "recording_failed", "bot_removed_too_early", "waiting_room_timeout"].includes(code)) return "failed";
  if (["completed", "call_ended", "recording_succeeded", "transcribing", "transcription_failed", "bot_removed", "api_request_stop"].includes(code)) return "ended";
  if (["in_call_recording", "in_call_not_recording", "recording_paused", "recording_resumed"].includes(code)) return "live";
  return "joining";
}
export async function botStatus(botId: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<BotStatus> {
  const d = data(await call(`/bots/${encodeURIComponent(botId)}/status`, { method: "GET" }, env, f));
  const s = d.status;
  const code = typeof s === "string" ? s : typeof (s as { code?: unknown } | null)?.code === "string" ? (s as { code: string }).code : "joining_call";
  return { code, state: mapBaasStatus(code) };
}

/** Who-said-what lines from a transcript file. The shape is not fixed, so accept a list of segments or an object holding one. */
export function parseTranscript(raw: unknown): { speaker: string; text: string }[] {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? (["utterances", "segments", "transcript", "results", "data"].map((k) => (raw as Record<string, unknown>)[k]).find(Array.isArray) as unknown[] | undefined) ?? [] : [];
  const out: { speaker: string; text: string }[] = [];
  for (const seg of list as { speaker?: unknown; speaker_name?: unknown; name?: unknown; text?: unknown; transcript?: unknown; words?: { text?: unknown; word?: unknown }[] }[]) {
    if (!seg || typeof seg !== "object") continue;
    const words = Array.isArray(seg.words) ? seg.words.map((w) => (typeof w.text === "string" ? w.text : typeof w.word === "string" ? w.word : "")).join(" ") : "";
    const text = String(typeof seg.text === "string" ? seg.text : typeof seg.transcript === "string" ? seg.transcript : words).replace(/\s+/g, " ").trim();
    const who = [seg.speaker, seg.speaker_name, seg.name].find((x) => typeof x === "string" && x.trim()) as string | undefined;
    if (text) out.push({ speaker: (who ?? "Speaker").trim().slice(0, 80), text: text.slice(0, 1500) });
  }
  return out;
}

/** The finished transcript: the bot's details point to a file, which is fetched from a public https address. Empty while it is still being made. */
export async function fetchTranscript(botId: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<{ speaker: string; text: string }[]> {
  const d = data(await call(`/bots/${encodeURIComponent(botId)}`, { method: "GET" }, env, f));
  const t = d.transcription;
  const url = typeof t === "string" ? t : typeof (t as { url?: unknown } | null)?.url === "string" ? (t as { url: string }).url : "";
  if (!url) return [];
  try {
    const u = await assertPublicUrl(url);
    if (u.protocol !== "https:") return [];
    // The file link is signed and carries its own access: no key is sent to it.
    const res = await f(u.toString(), { method: "GET", redirect: "error", signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return [];
    return parseTranscript(await res.json().catch(() => null));
  } catch { return []; }
}

/** Does the key work? A cheap list call. */
export async function checkBaas(env: RecallEnv = process.env, f: Fetch = fetch): Promise<{ ok: boolean; message: string }> {
  if (!baasConfigured(env)) return { ok: false, message: "MEETING_BAAS_API_KEY is not set." };
  try { await call("/bots", { method: "GET" }, env, f); return { ok: true, message: "Connected" }; }
  catch (e) { return { ok: false, message: e instanceof Error ? e.message : "Could not check." }; }
}
