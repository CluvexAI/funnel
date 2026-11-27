// Short Video Reels: a YouTube video's captions as the transcript, without downloading the video. Read with ytscrape (installed from https://github.com/CluvexAI/ytscrape:
// python -m pip install -U git+https://github.com/CluvexAI/ytscrape.git), which asks YouTube for the caption tracks the video already has. It still works when YouTube refuses this server the video itself.
// English first (automatic transcripts are for English videos): the creator's own English captions, then YouTube's automatic English ones, then YouTube's English translation of another track; with
// CAPTIONS_LANGUAGE=any, the creator's captions in any language come before YouTube's automatic ones. The result is SRT, so it goes through the same reading and checks as a transcript the person gives.

import { spawn, type ChildProcess } from "node:child_process";
import { killTree, parseYoutube } from "./youtube";
import { pythonOf } from "./whisper";
import { fetchFromService, serviceKey } from "./transcript-service";

type Env = Record<string, string | undefined>;

export const NOT_INSTALLED = "Getting captions needs the ytscrape program on the server (python -m pip install -U git+https://github.com/CluvexAI/ytscrape.git). Or paste or upload a transcript.";
export class CaptionsError extends Error {}

/** Lists the tracks, picks one (see the top of this file), prints them as one JSON line: {tracks, chosen, cues: [[start, duration, text]…]} or {error, kind}. */
export const CAPTIONS_SCRIPT = [
  "import json, sys",
  "def out(o): print('CAPTIONS=' + json.dumps(o, ensure_ascii=False))",
  "try:",
  "    from ytscrape import YouTube",
  "except Exception as e:",
  "    out({'error': str(e)[:200], 'kind': 'missing'}); sys.exit(0)",
  "vid, mode = sys.argv[1], sys.argv[2]",
  "try:",
  "    tracks = list(YouTube().transcripts(vid))",
  "    info = [{'code': t.language_code, 'name': t.language, 'generated': bool(t.is_generated)} for t in tracks]",
  "    en = lambda t: t.language_code.lower().split('-')[0] == 'en'",
  "    order = [t for t in tracks if en(t) and not t.is_generated] + [t for t in tracks if en(t) and t.is_generated]",
  "    if mode == 'any': order = [t for t in tracks if not t.is_generated] + [t for t in tracks if t.is_generated]",
  "    translated = False",
  "    if not order:",
  "        src = next((t for t in tracks if not t.is_generated and t.is_translatable), None) or next((t for t in tracks if t.is_translatable), None)",
  "        if src is not None: order = [src.translate('en')]; translated = True",
  "    if not order:",
  "        out({'error': 'no tracks', 'kind': 'none', 'tracks': info}); sys.exit(0)",
  "    t = order[0]",
  "    cues = [[round(s.start, 3), round(s.duration, 3), s.text] for s in t.fetch()]",
  "    out({'tracks': info, 'chosen': {'code': t.language_code, 'name': t.language, 'generated': bool(t.is_generated), 'translated': translated}, 'cues': cues})",
  "except Exception as e:",
  "    out({'error': (type(e).__name__ + ': ' + str(e))[:300], 'kind': type(e).__name__})",
].join("\n");

export interface Track { code: string; name: string; generated: boolean }
export interface Captions { videoId: string; track: Track & { translated: boolean }; tracks: Track[]; srt: string; lines: number; durationSec: number }

const clock = (s: number): string => {
  const ms = Math.max(0, Math.round(s * 1000));
  const h = Math.floor(ms / 3_600_000), m = Math.floor((ms % 3_600_000) / 60_000), x = Math.floor((ms % 60_000) / 1000), r = ms % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")},${String(r).padStart(3, "0")}`;
};

/** Caption cues as SRT. A cue never runs into the next one (YouTube's automatic captions overlap), and empty or music-only cues are left out. */
export function toSrt(cues: readonly (readonly [number, number, string])[]): { srt: string; lines: number; end: number } {
  const clean = cues
    .map(([start, dur, text]) => ({ start: Number(start), end: Number(start) + Math.max(0.2, Number(dur) || 0), text: String(text ?? "").replace(/\s+/g, " ").trim() }))
    .filter((c) => Number.isFinite(c.start) && c.start >= 0 && c.text && !/^\[(music|applause|laughter|music playing)\]$/i.test(c.text))
    .sort((a, b) => a.start - b.start);
  const parts = clean.map((c, i) => {
    const next = clean[i + 1];
    const end = next && next.start < c.end ? Math.max(c.start + 0.1, next.start) : c.end;
    return `${i + 1}\n${clock(c.start)} --> ${clock(end)}\n${c.text}\n`;
  });
  return { srt: parts.join("\n"), lines: parts.length, end: clean.length ? clean[clean.length - 1].end : 0 };
}

/** What the script printed, in words when it is a failure. */
export function readResult(stdout: string): { ok: true; value: { tracks: Track[]; chosen: Track & { translated: boolean }; cues: [number, number, string][] } } | { ok: false; error: string } {
  const m = /^CAPTIONS=(.*)$/m.exec(stdout);
  if (!m) return { ok: false, error: "The captions could not be read. Try again, or paste a transcript." };
  let j: { error?: string; kind?: string; tracks?: Track[]; chosen?: Track & { translated: boolean }; cues?: [number, number, string][] };
  try { j = JSON.parse(m[1]); } catch { return { ok: false, error: "The captions could not be read. Try again, or paste a transcript." }; }
  if (j.error) {
    const k = j.kind ?? "";
    if (k === "missing") return { ok: false, error: NOT_INSTALLED };
    if (k === "none" || k === "NoTranscriptFound") return { ok: false, error: `That video has no captions${j.tracks?.length ? " in English" : ""}, so there is no transcript to take. Paste or upload a transcript, or get the video and let it be transcribed.` };
    if (k === "TranscriptsDisabled") return { ok: false, error: "Captions are turned off for that video, so there is no transcript to take. Paste or upload a transcript instead." };
    if (k === "VideoUnavailable") return { ok: false, error: "That video is not available." };
    if (k === "AgeRestricted") return { ok: false, error: "That video is age-restricted, so its captions cannot be read here." };
    if (/BotDetected|CaptchaRequired|RateLimited|RequestBlocked|po token/i.test(`${k} ${j.error}`)) return { ok: false, error: "YouTube is refusing this server's caption requests for now. Try again in a few minutes, or paste or upload a transcript." };
    return { ok: false, error: `The captions could not be read (${j.error.slice(0, 140)}). Paste or upload a transcript instead.` };
  }
  if (!j.chosen || !Array.isArray(j.cues)) return { ok: false, error: "The captions could not be read. Try again, or paste a transcript." };
  return { ok: true, value: { tracks: j.tracks ?? [], chosen: j.chosen, cues: j.cues } };
}

export interface CaptionDeps { spawnFn: (cmd: string, args: string[]) => ChildProcess; env: Env; kill: (c: ChildProcess) => void; timeoutMs: number }
const realDeps = (): CaptionDeps => ({ spawnFn: (cmd, args) => spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true, env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" } }), env: process.env, kill: killTree, timeoutMs: 90_000 });

/** The captions of one YouTube video as an SRT transcript. Nothing is downloaded but the captions. Throws CaptionsError in words. */
export async function fetchCaptions(url: string, deps: Partial<CaptionDeps> = {}, service?: Parameters<typeof fetchFromService>[1]): Promise<Captions> {
  // The fast way first, when the server has a key for the transcript service (about a second, any language the video has captions in); if it cannot, the captions are read the other way below.
  let serviceError = "";
  if (serviceKey(service?.env ?? process.env)) {
    try { return await fetchFromService(url, service); } catch (e) { serviceError = e instanceof Error ? e.message : ""; console.error(`[short-reels] transcript service: ${serviceError}`); }
  }
  try { return await fetchCaptionsLocally(url, deps); } catch (e) {
    if (serviceError && e instanceof CaptionsError && e.message === NOT_INSTALLED) throw new CaptionsError(serviceError);
    throw e;
  }
}

async function fetchCaptionsLocally(url: string, deps: Partial<CaptionDeps> = {}): Promise<Captions> {
  const d = { ...realDeps(), ...deps };
  let parsed;
  try { parsed = parseYoutube(new URL(url)); } catch { throw new CaptionsError("That does not look like a YouTube link."); }
  if (!parsed.ok) throw new CaptionsError(parsed.error);
  const mode = (d.env.CAPTIONS_LANGUAGE ?? "").trim().toLowerCase() === "any" ? "any" : "en";
  const child = d.spawnFn(pythonOf(d.env), ["-I", "-c", CAPTIONS_SCRIPT, parsed.id, mode]);
  let out = "";
  const timer = setTimeout(() => d.kill(child), d.timeoutMs);
  child.stdout?.on("data", (b: Buffer) => { if (out.length < 20_000_000) out += b.toString(); });
  const code = await new Promise<number>((resolve, reject) => { child.on("error", reject); child.on("close", (c) => resolve(c ?? 1)); })
    .catch((e: NodeJS.ErrnoException) => { throw new CaptionsError(e?.code === "ENOENT" ? NOT_INSTALLED : "The captions could not be read."); })
    .finally(() => clearTimeout(timer));
  const r = readResult(out);
  if (!r.ok) throw new CaptionsError(code !== 0 && !out ? "The captions could not be read (YouTube took too long). Try again." : r.error);
  const s = toSrt(r.value.cues);
  if (s.lines < 3) throw new CaptionsError("That video's captions are almost empty, so they cannot be used as a transcript.");
  return { videoId: parsed.id, track: r.value.chosen, tracks: r.value.tracks, srt: s.srt, lines: s.lines, durationSec: Math.round(s.end) };
}
