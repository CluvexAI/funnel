// AI Meeting: the meeting-bot service behind the app. Meeting BaaS is used when MEETING_BAAS_API_KEY is set, otherwise Recall.
// Both offer the same few actions, so the rest of the app doesn't care which one is in use.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as baas from "./meetingbaas";
import * as recall from "./recall";
import * as room from "./room";
import type { BotStatus, Fetch, RecallEnv } from "./recall";

export type { BotStatus, Fetch, RecallEnv };
export type Provider = "meetingbaas" | "recall";
/** MEETING_WEBHOOK_BASE_URL (for example a tunnel address) is used for meetings only; the other addresses stay for the rest of the app. */
/**
 * The address of the tunnel `npm run tunnel` has running right now, if there is one. A quick tunnel gets a new address every time it starts, so the address in
 * .env.local goes stale; the script writes the live one to a file, and it counts only while the script is still running (so a leftover file is ignored).
 */
export function liveTunnel(): string {
  try {
    const j = JSON.parse(readFileSync(process.env.TUNNEL_FILE_PATH || join(process.cwd(), ".data", "tunnel.json"), "utf8")) as { url?: unknown; pid?: unknown };
    if (typeof j.url !== "string" || !/^https:\/\/[a-z0-9.-]+$/i.test(j.url) || typeof j.pid !== "number") return "";
    process.kill(j.pid, 0); // throws when that process is gone
    return j.url.replace(/\/+$/, "");
  } catch { return ""; }
}
export const webhookBase = (env: RecallEnv): string => ((env === process.env ? liveTunnel() : "") || env.MEETING_WEBHOOK_BASE_URL || env.APP_BASE_URL || env.PUBLIC_BASE_URL || env.CS_PUBLIC_BASE_URL || "").trim().replace(/\/+$/, "");
/**
 * Google Meet, Zoom and Teams show a page from this app through Recall's bot, and the bot opens it from the public internet. If that address does not answer,
 * the bot shows an empty placeholder tile and nothing says why. Check first; returns the reason in plain words, or null when it answers.
 */
export async function addressProblem(url: string, f: Fetch): Promise<string | null> {
  let host = "";
  try { host = new URL(url).host; } catch { return "The public address of this app is not a valid web address."; }
  try {
    const r = await f(url, { method: "GET", signal: AbortSignal.timeout(20_000) }); // a quick tunnel can take 10 seconds to answer the first time
    if (r.ok) return null;
    return `The public address ${host} answered with an error (${r.status}).`;
  } catch {
    return `The public address ${host} cannot be reached.`;
  }
}
export const ADDRESS_FIX = "Google Meet and Zoom load the shared screen from it. Start a new tunnel with `npm run tunnel` (it is picked up by itself), or put the app's current public https address in MEETING_WEBHOOK_BASE_URL.";
const publicHttps = (env: RecallEnv): boolean => webhookBase(env).startsWith("https://");
/**
 * MEETING_BOT_PROVIDER=recall|meetingbaas forces one. Otherwise: when both keys are set and the app has a public https address,
 * Recall is used because only it can send live transcript lines for answers in the meeting chat; else Meeting BaaS if set, else Recall.
 */
export const providerOf = (env: RecallEnv = process.env): Provider => {
  const want = (env.MEETING_BOT_PROVIDER || "").trim().toLowerCase();
  if (want === "recall" && recall.recallConfigured(env)) return "recall";
  if (want === "meetingbaas" && baas.baasConfigured(env)) return "meetingbaas";
  if (baas.baasConfigured(env) && recall.recallConfigured(env) && publicHttps(env)) return "recall";
  return baas.baasConfigured(env) ? "meetingbaas" : "recall";
};
/** Why the AI can or cannot answer in the meeting chat right now. */
export function liveReplyStatus(env: RecallEnv = process.env): { on: boolean; reason: string } {
  if (!botConfigured(env)) return { on: false, reason: "The meeting service is not set up yet." };
  if (providerOf(env) !== "recall") return { on: false, reason: recall.recallConfigured(env) ? "Meeting BaaS is in use, and it cannot send live lines. Set MEETING_BOT_PROVIDER=recall to answer in chat." : "Answering in the meeting chat needs a Recall key (RECALL_API_KEY). Meeting BaaS only takes notes." };
  if (!publicHttps(env)) return { on: false, reason: "Answering in the meeting chat needs APP_BASE_URL to be this app's public https address, so Recall can send the live lines." };
  return { on: true, reason: "" };
}
export const providerName = (env: RecallEnv = process.env): string => (providerOf(env) === "meetingbaas" ? "Meeting BaaS" : "Recall");
export const botConfigured = (env: RecallEnv = process.env): boolean => baas.baasConfigured(env) || recall.recallConfigured(env);
/** Live answers in the meeting chat need a live transcript feed. Only Recall's per-bot feed is wired in. */
export const supportsLiveFeed = (env: RecallEnv = process.env): boolean => providerOf(env) === "recall";

export function joinMeeting(args: { url: string; name: string; intro: string; bigBot?: boolean; webhookUrl?: string; cameraJpeg?: Buffer; faceUrl?: string; language?: string }, env: RecallEnv = process.env, f: Fetch = fetch): Promise<string> {
  return providerOf(env) === "meetingbaas" ? baas.joinMeeting(args, env, f) : recall.joinMeeting(args, env, f);
}
/** Sharing a webpage as the bot's screen is wired in for Recall only (its Output Media). */
export const supportsScreenshare = (env: RecallEnv = process.env): boolean => providerOf(env) === "recall";
export async function startScreenshare(botId: string, url: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<void> {
  if (room.isRoomBot(botId)) return; // the room shows the slide itself (the store sends it)
  if (providerOf(env) !== "recall") throw new recall.RecallError("Sharing slides needs Recall as the meeting service. Set MEETING_BOT_PROVIDER=recall.");
  await recall.startScreenshare(botId, url, env, f);
}
export async function stopScreenshare(botId: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<void> {
  if (room.isRoomBot(botId)) { room.setSlide(room.meetingOfBot(botId), null); return; }
  if (providerOf(env) === "recall") await recall.stopScreenshare(botId, env, f);
}

/** Speaking aloud in the meeting is wired in for Recall only (its output_audio). */
export const supportsSpeech = (env: RecallEnv = process.env): boolean => providerOf(env) === "recall";
export function speakAudio(botId: string, mp3: Buffer, env: RecallEnv = process.env, f: Fetch = fetch): Promise<void> {
  return providerOf(env) === "recall" ? recall.speakAudio(botId, mp3, env, f) : Promise.resolve();
}
/**
 * Takes the bot out of the call. A bot made before the provider was switched belongs to the other service, so the other one is asked too
 * (an id the service does not know is simply refused). Without this, a bot sent by Meeting BaaS stayed in the call after Leave.
 */
export async function leaveMeeting(botId: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<void> {
  if (room.isRoomBot(botId)) { room.close(room.meetingOfBot(botId)); return; }
  const baasFirst = providerOf(env) === "meetingbaas";
  const order: ("baas" | "recall")[] = baasFirst ? ["baas", "recall"] : ["recall", "baas"];
  let last: unknown = null;
  for (const which of order) {
    if (which === "baas" ? !baas.baasConfigured(env) : !recall.recallConfigured(env)) continue;
    try { await (which === "baas" ? baas.leaveMeeting(botId, env, f) : recall.leaveMeeting(botId, env, f)); return; } catch (e) { last = e; }
  }
  if (last) throw last;
}
export function postChat(botId: string, message: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<void> {
  if (room.isRoomBot(botId)) { room.aiChat(room.meetingOfBot(botId), message); return Promise.resolve(); }
  return providerOf(env) === "meetingbaas" ? baas.postChat(botId, message, env, f) : recall.postChat(botId, message, env, f);
}
export function botStatus(botId: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<BotStatus> {
  if (room.isRoomBot(botId)) return Promise.resolve({ code: "room", state: room.roomOpen(room.meetingOfBot(botId)) ? "live" : "ended" });
  return providerOf(env) === "meetingbaas" ? baas.botStatus(botId, env, f) : recall.botStatus(botId, env, f);
}
export function fetchTranscript(botId: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<{ speaker: string; text: string }[]> {
  if (room.isRoomBot(botId)) return Promise.resolve([]); // the room writes its own transcript into the meeting
  return providerOf(env) === "meetingbaas" ? baas.fetchTranscript(botId, env, f) : recall.fetchTranscript(botId, env, f);
}
export function checkBot(env: RecallEnv = process.env, f: Fetch = fetch): Promise<{ ok: boolean; message: string }> {
  return providerOf(env) === "meetingbaas" ? baas.checkBaas(env, f) : recall.checkRecall(env, f);
}
