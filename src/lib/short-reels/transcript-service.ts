// Short Video Reels: the fast way to a transcript of a YouTube video - the captions it already has, read by the youtube-transcript.ai service in about a second (no video download, no speech-to-text).
// Needs an API key from https://youtube-transcript.ai/get-api-key (free: 10 requests a day, Google sign-in), set on the server as YOUTUBE_TRANSCRIPT_API_KEY. The page https://youtube-transcript.ai/mcp/oauth is the
// sign-in for chat apps (Claude, ChatGPT, Cursor): a server cannot do that interactive sign-in, so it uses the key instead, the same service. Only the 11-character video id is sent, never the app's own data.
//   GET https://youtube-transcript.ai/transcript/{id}.txt  (Authorization: Bearer <key>)  ->  Markdown: "# Transcript: <title>", "Language: hi · Duration: 3:27 · Words: 481", then paragraphs that start with [m:ss].
// Any failure is reported in words, and the caller then falls back to reading the captions another way (see captions.ts).

import { parseYoutube } from "./youtube";
import { toSrt, CaptionsError, type Captions } from "./captions";

type Env = Record<string, string | undefined>;
const BASE = "https://youtube-transcript.ai/transcript";

export const serviceKey = (env: Env = process.env): string => (env.YOUTUBE_TRANSCRIPT_API_KEY ?? "").trim();

const seconds = (stamp: string): number => stamp.split(":").reduce((t, p) => t * 60 + Number(p), 0);

/** The service's Markdown as caption cues: each paragraph runs until the next one starts (the last, until the end of the video). */
export function readMarkdown(md: string): { language: string; durationSec: number; cues: [number, number, string][] } {
  const language = /Language:\s*([A-Za-z-]+)/.exec(md)?.[1] ?? "auto";
  const dur = /Duration:\s*((?:\d+:)?\d{1,2}:\d{2})/.exec(md)?.[1];
  const found: { at: number; text: string }[] = [];
  const re = /\[((?:\d+:)?\d{1,2}:\d{2})\]\s*([\s\S]*?)(?=\[(?:\d+:)?\d{1,2}:\d{2}\]|$)/g;
  for (let m = re.exec(md); m; m = re.exec(md)) {
    const text = m[2].replace(/\s+/g, " ").trim();
    if (text) found.push({ at: seconds(m[1]), text });
  }
  const total = dur ? seconds(dur) : found.length ? found[found.length - 1].at + 10 : 0;
  const cues = found.map((f, i): [number, number, string] => [f.at, Math.max(0.5, (found[i + 1]?.at ?? total) - f.at), f.text]);
  return { language, durationSec: total, cues };
}

export interface ServiceDeps { fetchFn: typeof fetch; env: Env; timeoutMs: number }
const realDeps = (): ServiceDeps => ({ fetchFn: fetch, env: process.env, timeoutMs: 25_000 });

/** The transcript of a YouTube video from the service, as SRT. Throws CaptionsError in words. */
export async function fetchFromService(url: string, deps: Partial<ServiceDeps> = {}): Promise<Captions> {
  const d = { ...realDeps(), ...deps };
  const key = serviceKey(d.env);
  if (!key) throw new CaptionsError("The transcript service is not set up: add YOUTUBE_TRANSCRIPT_API_KEY on the server.");
  let parsed;
  try { parsed = parseYoutube(new URL(url)); } catch { throw new CaptionsError("That does not look like a YouTube link."); }
  if (!parsed.ok) throw new CaptionsError(parsed.error);
  const lang = (d.env.CAPTIONS_LANGUAGE ?? "").trim();
  let res: Response;
  try {
    res = await d.fetchFn(`${BASE}/${parsed.id}.txt${/^[A-Za-z-]{2,10}$/.test(lang) && lang !== "any" ? `?lang=${lang}` : ""}`, { headers: { Authorization: `Bearer ${key}`, Accept: "text/markdown" }, signal: AbortSignal.timeout(d.timeoutMs), redirect: "error" });
  } catch { throw new CaptionsError("The transcript service did not answer. Try again."); }
  if (res.status === 401) throw new CaptionsError("The transcript service did not accept the API key (YOUTUBE_TRANSCRIPT_API_KEY).");
  if (res.status === 429) throw new CaptionsError("Today's free limit of the transcript service is used up (it resets at 00:00 UTC).");
  if (res.status === 404) throw new CaptionsError("That video has no captions, so there is no transcript to read.");
  if (!res.ok) throw new CaptionsError(`The transcript service could not read that video (error ${res.status}).`);
  const md = (await res.text()).slice(0, 5_000_000);
  const r = readMarkdown(md);
  const s = toSrt(r.cues);
  if (s.lines < 3) throw new CaptionsError("That video's captions are almost empty, so they cannot be used as a transcript.");
  return { videoId: parsed.id, track: { code: r.language, name: r.language, generated: false, translated: false }, tracks: [], srt: s.srt, lines: s.lines, durationSec: Math.round(r.durationSec || s.end) };
}
