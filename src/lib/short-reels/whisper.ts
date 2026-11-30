// Short Video Reels: speech-to-text on this server with OpenAI Whisper (installed from https://github.com/CluvexAI/whisper: python -m pip install -U git+https://github.com/CluvexAI/whisper.git).
// Used automatically when no speech-to-text service is set up (STT_BASE_URL). The sound of the video is read with ffmpeg as 16 kHz mono, then `python -m whisper` transcribes it with word timestamps
// (needed for cuts and captions). Settings, all optional, in the server's environment:
//   WHISPER_PYTHON  the Python that has whisper installed (default: python on Windows, python3 elsewhere)
//   WHISPER_MODEL   tiny | base | small | medium | large | turbo (default: base, quick enough on a CPU; small or turbo are more accurate but much slower without a GPU)
//   WHISPER_MODEL_OTHER  the model for a video that is not in English (default: small when WHISPER_MODEL is tiny or base: the smallest models write Hindi and the like badly; medium or large-v3 are better, but slow on a CPU)
//   WHISPER_MODEL_BEST  the model used when "Best accuracy" is chosen (default: medium for a video that is not in English, small for English; large-v3 is better still, but needs a lot of memory and time)
//   WHISPER_LANGUAGE  auto (default: the spoken language is detected, so a video in Hindi or any other language is transcribed in that language), a code such as hi or en to fix the language,
//                     or en to accept English videos only (a video in another language is then refused in words before the long run)
//   WHISPER_THREADS   CPU threads (default: every thread the CPU has)
//   WHISPER_BEAM_SIZE 1 (default: one pass, about twice as fast on a CPU) to 5 (the whisper command's own default: a little more accurate, much slower)
//   WHISPER_ENGINE  faster (default when the faster-whisper package is installed: about 3 to 5 times quicker on a CPU, same models) or openai (always the original Whisper)
//   WHISPER=off     never use the local Whisper

import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import path from "node:path";
import { ffmpegPath } from "@/lib/content-studio/render";
import { killTree } from "./youtube";
import { normaliseStt, wordsFromSegments, type SttResult } from "./transcript";
import type { TranscriptProvider } from "./stt";

type Env = Record<string, string | undefined>;

export const MODELS = ["tiny", "tiny.en", "base", "base.en", "small", "small.en", "medium", "medium.en", "large", "large-v1", "large-v2", "large-v3", "large-v3-turbo", "turbo"] as const;
export const NOT_INSTALLED = "Speech-to-text is not installed on this server. Install Whisper (python -m pip install -U git+https://github.com/CluvexAI/whisper.git), or paste or upload a transcript of the video (SRT or VTT) and run again.";

export class WhisperError extends Error {}
/** An answer that is final (not English, no speech): the other engine would say the same, so it is not tried. */
export class WhisperRefusal extends WhisperError {}

export const whisperOff = (env: Env = process.env): boolean => (env.WHISPER ?? "").trim().toLowerCase() === "off";
export const pythonOf = (env: Env = process.env): string => (env.WHISPER_PYTHON ?? "").trim() || (process.platform === "win32" ? "python" : "python3");
export const modelOf = (env: Env = process.env): string => { const m = (env.WHISPER_MODEL ?? "").trim().toLowerCase(); return (MODELS as readonly string[]).includes(m) ? m : "base"; };
/** The language Whisper is told to write: the one the server fixes (WHISPER_LANGUAGE), or null when the spoken language is to be detected (the default). */
export const languageOf = (env: Env, asked?: string): string | null => {
  const l = (asked && asked !== "auto" ? asked : env.WHISPER_LANGUAGE ?? "").trim().toLowerCase();
  if (l === "auto" || l === "") return null;
  return /^[a-z]{2,3}$/.test(l) ? l : "en";
};

/**
 * Which language is spoken, from three 30-second stretches of the sound (a tenth, four tenths and seven tenths of the way in, so a music intro does not decide): prints {"code","name","p"} for the
 * most likely language, the chances averaged over the three. Quick: one pass of the model's encoder per stretch.
 */
export const DETECT_SCRIPT = [
  "import json, sys, whisper",
  "from whisper.tokenizer import LANGUAGES",
  "audio = whisper.load_audio(sys.argv[1]); model = whisper.load_model(sys.argv[2], device='cpu')",
  "n = len(audio); total = {}",
  "for f in (0.1, 0.4, 0.7):",
  "    start = int(max(0, min(n - 480000, n * f)))",
  "    mel = whisper.log_mel_spectrogram(whisper.pad_or_trim(audio[start:start + 480000]), model.dims.n_mels).to(model.device)",
  "    _, probs = model.detect_language(mel)",
  "    for k, v in probs.items(): total[k] = total.get(k, 0) + v / 3",
  "code = max(total, key=total.get)",
  "print('LANG=' + json.dumps({'code': code, 'name': LANGUAGES.get(code, code).title(), 'p': round(total[code], 3)}))",
].join("\n");

/** What the language check printed: the most likely language and how sure it is. */
export function detectedOf(stdout: string): { code: string; name: string; p: number } | null {
  const m = /^LANG=(\{.*\})\s*$/m.exec(stdout);
  if (!m) return null;
  try { const j = JSON.parse(m[1]) as { code?: unknown; name?: unknown; p?: unknown }; return typeof j.code === "string" && typeof j.p === "number" ? { code: j.code, name: typeof j.name === "string" ? j.name : j.code, p: j.p } : null; } catch { return null; }
}

/** The model for a video that is not in English: the English-only variants cannot do it, and the two smallest models write Hindi and the like badly, so they are replaced by "small" (WHISPER_MODEL_OTHER decides, when set). */
export const modelForOther = (env: Env = process.env): string => {
  const o = (env.WHISPER_MODEL_OTHER ?? "").trim().toLowerCase();
  if ((MODELS as readonly string[]).includes(o)) return o;
  const m = modelOf(env).replace(/\.en$/, "");
  // On machines with 4 or fewer CPU threads (e.g. dual-core), never auto-upgrade to 'small'
  // as it is 5x slower (244M params) and causes severe bottlenecks. Keep 'base' or 'tiny'.
  const numThreads = cpus().length || 1;
  if (numThreads <= 4) return m;
  return m === "tiny" || m === "base" ? "small" : m;
};

/** The model when "Best accuracy" is chosen: WHISPER_MODEL_BEST, else medium for a language other than English (small for English), never smaller than the model the server already uses. */
export const modelForBest = (env: Env = process.env, english = false): string => {
  const b = (env.WHISPER_MODEL_BEST ?? "").trim().toLowerCase();
  if ((MODELS as readonly string[]).includes(b)) return b;
  const order = ["tiny", "base", "small", "medium", "large", "large-v1", "large-v2", "large-v3", "large-v3-turbo", "turbo"];
  const want = english ? "small" : "medium";
  const have = (english ? modelOf(env) : modelForOther(env)).replace(/\.en$/, "");
  return order.indexOf(have) > order.indexOf(want) ? have : want;
};

export const notEnglish = (name: string): string => `This video is in ${name}. Automatic transcripts on this server are for English videos only, so nothing was transcribed. Paste or upload a transcript of the video (SRT or VTT) and run again.`;

/** The arguments for one run of `python -m whisper` on `audio`, writing <name>.json to `outDir`. */
export function whisperArgs(audio: string, outDir: string, env: Env = process.env, language?: string, model: string = modelOf(env), wordTimes = true): string[] {
  const beam = Number(env.WHISPER_BEAM_SIZE);
  const b = Number.isInteger(beam) && beam >= 1 && beam <= 5 ? beam : 1;
  const args = ["-m", "whisper", audio, "--model", model, "--output_format", "json", "--output_dir", outDir, "--word_timestamps", wordTimes ? "True" : "False", "--fp16", "False", "--verbose", "True", "--task", "transcribe", "--beam_size", String(b), "--best_of", String(b)];
  const lang = languageOf(env, language);
  if (lang) args.push("--language", lang);
  const threads = Number(env.WHISPER_THREADS);
  args.push("--threads", String(Number.isInteger(threads) && threads > 0 && threads <= 128 ? threads : Math.max(1, Math.min(64, cpus().length || 1))));
  return args;
}

/** "[01:02.500 --> 01:05.000]" or "[1:01:02.500 --> …]" in Whisper's verbose output: how far it has got, in seconds. */
export function progressOf(line: string): number | null {
  const m = /^\[(?:(\d+):)?(\d{1,2}):(\d{2}(?:\.\d+)?) --> (?:(\d+):)?(\d{1,2}):(\d{2}(?:\.\d+)?)\]/.exec(line.trim());
  return m ? Number(m[4] ?? 0) * 3600 + Number(m[5]) * 60 + Number(m[6]) : null;
}

/** Whisper's JSON (segments, each with words {word, start, end, probability}) in the shape the pipeline uses. */
export function fromWhisperJson(raw: unknown, duration: number): SttResult {
  const r = (raw ?? {}) as { language?: unknown; segments?: unknown };
  const segments = Array.isArray(r.segments) ? (r.segments as Record<string, unknown>[]) : [];
  const words = segments.flatMap((s) => (Array.isArray(s.words) ? (s.words as Record<string, unknown>[]) : []).map((w) => ({ w: typeof w.word === "string" ? w.word.trim() : "", start: w.start, end: w.end, conf: w.probability })).filter((w) => w.w));
  const n = normaliseStt({ language: r.language, duration, words, segments: segments.map((s) => ({ start: s.start, end: s.end, text: s.text })) }, duration);
  if (!n.ok) throw new WhisperError(/word-level/.test(n.error) ? "Whisper heard no speech in this video." : n.error.replace("The speech-to-text service", "Whisper"));
  return n.value;
}

/** Whisper's JSON without word times (the fast run): the lines as they are, and words spread evenly inside each line. */
export function fromWhisperLines(raw: unknown, duration: number): SttResult {
  const r = (raw ?? {}) as { language?: unknown; segments?: unknown };
  const segs = (Array.isArray(r.segments) ? (r.segments as Record<string, unknown>[]) : [])
    .map((s) => ({ start: Number(s.start), end: Number(s.end), text: typeof s.text === "string" ? s.text.replace(/\s+/g, " ").trim() : "" }))
    .filter((s) => s.text && Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start);
  if (!segs.length) throw new WhisperError("Whisper heard no speech in this video.");
  return { language: typeof r.language === "string" ? r.language : "auto", duration, segments: segs, words: wordsFromSegments(segs) };
}

export interface WhisperDeps { spawnFn: (cmd: string, args: string[], env: NodeJS.ProcessEnv) => ChildProcess; env: Env; ffmpeg: () => string; kill: (c: ChildProcess) => void }
const realDeps = (): WhisperDeps => ({ spawnFn: (cmd, args, env) => spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true, env }), env: process.env, ffmpeg: ffmpegPath, kill: killTree });

/** Whisper reads audio by calling `ffmpeg`, so the folder of this app's ffmpeg goes first on its PATH; output is UTF-8 whatever the console's code page. */
const childEnv = (d: WhisperDeps): NodeJS.ProcessEnv => {
  const dir = path.dirname(d.ffmpeg());
  const key = Object.keys(process.env).find((k) => k.toLowerCase() === "path") ?? "PATH";
  return { ...process.env, [key]: dir && dir !== "." ? `${dir}${path.delimiter}${process.env[key] ?? ""}` : process.env[key], PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1", PYTHONUNBUFFERED: "1", HF_HUB_DISABLE_SYMLINKS_WARNING: "1" };
};

function run(d: WhisperDeps, cmd: string, args: string[], limitMs: number, onLine?: (line: string) => void): Promise<{ code: number; err: string }> {
  return new Promise((resolve, reject) => {
    const child = d.spawnFn(cmd, args, childEnv(d));
    let err = "", buf = "";
    const timer = setTimeout(() => { err += "\nTIMEOUT"; d.kill(child); }, limitMs);
    child.stdout?.on("data", (b: Buffer) => { buf += b.toString(); const lines = buf.split(/\r?\n/); buf = lines.pop() ?? ""; for (const l of lines) onLine?.(l); });
    child.stderr?.on("data", (b: Buffer) => { err = (err + b.toString()).slice(-4000); });
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (c, signal) => { clearTimeout(timer); resolve({ code: c ?? 1, err: signal ? `${err}\nKILLED` : err }); });
  });
}

let cached: { at: number; ok: boolean } | null = null;
let cachedFast: { at: number; ok: boolean } | null = null;
/** Whether the quicker faster-whisper package is installed (checked at most once a minute). */
export async function fasterReady(deps: Partial<WhisperDeps> = {}, now = Date.now()): Promise<boolean> {
  const d = { ...realDeps(), ...deps };
  if ((d.env.WHISPER_ENGINE ?? "").trim().toLowerCase() === "openai") return false;
  if (cachedFast && now - cachedFast.at < 60_000 && !deps.spawnFn) return cachedFast.ok;
  const ok = await run(d, pythonOf(d.env), ["-c", "import faster_whisper"], 60_000).then((r) => r.code === 0, () => false);
  if (!deps.spawnFn) cachedFast = { at: now, ok };
  return ok;
}
/** Whether Whisper can run here (checked at most once a minute, so installing it is noticed without a restart): the original Whisper, or faster-whisper. */
export async function whisperReady(deps: Partial<WhisperDeps> = {}, now = Date.now()): Promise<boolean> {
  const d = { ...realDeps(), ...deps };
  if (whisperOff(d.env)) return false;
  if (cached && now - cached.at < 60_000 && !deps.spawnFn) return cached.ok;
  const ok = (await run(d, pythonOf(d.env), ["-c", "import whisper"], 60_000).then((r) => r.code === 0, () => false)) || (await fasterReady(d, now));
  if (!deps.spawnFn) cached = { at: now, ok };
  return ok;
}

/**
 * The quick engine: faster-whisper runs the same models about 3 to 5 times faster on a CPU (8-bit numbers, and the silences are skipped). It finds the language itself from the first seconds; when the video is not in
 * English it switches to the stronger model for that language. Prints the progress in Whisper's own format, and writes the same JSON. Exit code 3: the video is not in English, and English was asked for.
 */
export const FASTER_SCRIPT = [
  "import json, sys, wave",
  "import numpy as np",
  "from faster_whisper import WhisperModel",
  "a = json.load(open(sys.argv[1], encoding='utf-8'))",
  "load = lambda n: WhisperModel(n, device='cpu', compute_type='int8', cpu_threads=a['threads'])",
  "def clock(t):",
  "    h, r = divmod(t, 3600); m, s = divmod(r, 60)",
  "    return ('%d:%02d:%06.3f' % (h, m, s)) if h >= 1 else ('%02d:%06.3f' % (m, s))",
  "m = load(a['model'])",
  "# The sound is already a 16 kHz mono WAV (made by ffmpeg): it is read here, so faster-whisper's own decoder (PyAV, whose newest versions break it) is not needed.",
  "w = wave.open(a['audio'], 'rb'); audio = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0; w.close()",
  "# One pass, no retries at other temperatures; aggressive VAD skips pauses > 500ms for ~2x faster CPU transcription.",
  "kw = dict(beam_size=a['beam'], vad_filter=True, vad_parameters=dict(min_silence_duration_ms=500), word_timestamps=a['words'], condition_on_previous_text=False, temperature=0.0)",
  "segs, info = m.transcribe(audio, language=a['language'], **kw)",
  "lang, p = info.language, info.language_probability",
  "if a['english_only'] and lang != 'en' and p >= 0.5:",
  "    print('NOTENGLISH=' + lang, flush=True); sys.exit(3)",
  "if lang != 'en' and a['language'] is None and a['model_other'] != a['model']:",
  "    m = load(a['model_other']); segs, info = m.transcribe(audio, language=lang, **kw)",
  "print('LANG=' + lang, flush=True)",
  "out = []",
  "for s in segs:",
  "    print('[%s --> %s] %s' % (clock(s.start), clock(s.end), s.text), flush=True)",
  "    out.append({'start': s.start, 'end': s.end, 'text': s.text, 'words': [{'word': w.word, 'start': w.start, 'end': w.end, 'probability': w.probability} for w in (s.words or [])]})",
  "json.dump({'language': lang, 'segments': out}, open(a['out'], 'w', encoding='utf-8'), ensure_ascii=False)",
].join("\n");

/** The name of a language from its code ("hi" is "Hindi"). */
const languageName = (code: string): string => { try { return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code; } catch { return code; } };

/** What Whisper's error output means, in plain words. */
export function explainWhisper(err: string): string {
  if (/TIMEOUT|KILLED/.test(err)) return "Whisper took too long on this video. Try a smaller model (WHISPER_MODEL=base or tiny), or paste a transcript.";
  if (/No module named whisper|No module named 'whisper'/i.test(err)) return NOT_INSTALLED;
  if (/No module named 'torch'|torch/i.test(err) && /ModuleNotFound|DLL load failed/i.test(err)) return "Whisper is installed but PyTorch is missing or broken on this server (python -m pip install -U torch).";
  if (/out of memory|MemoryError|CUDA out of memory/i.test(err)) return "The server ran out of memory while transcribing. Use a smaller Whisper model (WHISPER_MODEL=base or tiny).";
  if (/URLError|getaddrinfo|ConnectionError|HTTPError|SHA256 checksum/i.test(err)) return "Whisper could not download its speech model. Check the server's internet connection and try again.";
  // The model download and other progress bars (tqdm) are not the reason: only real lines count, and the last one is the error.
  const last = err.split(/\r?\n|\r/).map((l) => l.trim()).filter((l) => l && !/\d+%\|/.test(l) && !/(it|iB)\/s\]/.test(l) && !/warn/i.test(l)).pop() ?? "";
  return `Whisper could not transcribe the video${last ? ` (${last.slice(0, 160)})` : ""}.`;
}

/** One transcription at a time on this server: two at once would share the same few CPU cores and both take twice as long (a queue, so the second starts when the first is done). */
const gate = globalThis as unknown as { __srWhisperQueue?: Promise<unknown> };
const inTurn = <T,>(job: () => Promise<T>): Promise<T> => {
  const mine = (gate.__srWhisperQueue ?? Promise.resolve()).catch(() => undefined).then(job);
  gate.__srWhisperQueue = mine.catch(() => undefined);
  return mine;
};

/** Transcribes the whole video on this server with Whisper. */
export function whisperProvider(deps: Partial<WhisperDeps> = {}): TranscriptProvider {
  const d = { ...realDeps(), ...deps };
  return {
    name: "whisper",
    transcribe: (args) => inTurn(() => transcribeNow(d, args)),
  };
}

async function transcribeNow(d: WhisperDeps, { file, duration, language, best, lines, onProgress }: Parameters<TranscriptProvider["transcribe"]>[0]): ReturnType<TranscriptProvider["transcribe"]> {
  {
    {
      const python = pythonOf(d.env);
      const work = await mkdtemp(path.join(tmpdir(), "reel-whisper-"));
      try {
        const audio = path.join(work, "audio.wav");
        const a = await run(d, d.ffmpeg(), ["-y", "-hide_banner", "-loglevel", "error", "-i", file, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", audio], 30 * 60_000).catch(() => ({ code: 1, err: "" }));
        if (a.code !== 0) throw new WhisperError("Could not read the sound of the video.");
        // The quick engine first (when faster-whisper is installed); the original Whisper below does it when that is not there or fails.
        if (await fasterReady(d)) {
          try {
            const asked = languageOf(d.env, language);
            const other = best ? modelForBest(d.env, false) : modelForOther(d.env);
            const first = asked && asked !== "en" ? other : best ? modelForBest(d.env, true) : modelOf(d.env);
            const argsFile = path.join(work, "fast-args.json");
            await writeFile(argsFile, JSON.stringify({ audio, out: path.join(work, "fast.json"), model: first, model_other: other, language: asked, english_only: asked === "en", beam: Number.isInteger(Number(d.env.WHISPER_BEAM_SIZE)) && Number(d.env.WHISPER_BEAM_SIZE) >= 1 && Number(d.env.WHISPER_BEAM_SIZE) <= 5 ? Number(d.env.WHISPER_BEAM_SIZE) : 1, words: !lines, threads: Math.max(1, Math.min(64, cpus().length || 1)) }));
            let said = "";
            const fr = await run(d, python, ["-c", FASTER_SCRIPT, argsFile], Math.max(30 * 60_000, duration * (best ? 20_000 : 6_000)), (line) => {
              if (line.startsWith("NOTENGLISH=")) said = line.slice(11).trim();
              const at = progressOf(line);
              if (at !== null && duration > 0) onProgress?.(Math.min(0.99, at / duration));
            });
            if (fr.code === 3 && said) throw new WhisperRefusal(notEnglish(languageName(said)));
            if (fr.code !== 0) throw new WhisperError(explainWhisper(fr.err));
            const fjson = JSON.parse(await readFile(path.join(/*turbopackIgnore: true*/ work, "fast.json"), "utf8"));
            const fout = lines ? fromWhisperLines(fjson, duration) : fromWhisperJson(fjson, duration);
            onProgress?.(1);
            return fout;
          } catch (e) {
            if (e instanceof WhisperRefusal) throw e;
            console.error(`[short-reels] faster-whisper did not work, using Whisper: ${e instanceof Error ? e.message : e}`);
          }
        }
        // The spoken language is found first, in seconds (unless the server fixes it): a video in Hindi or another language is transcribed in that language, with a model that can write it; when the server
        // says WHISPER_LANGUAGE=en, a video in another language is refused in words instead of a long run that writes nonsense.
        let lang = languageOf(d.env, language);
        let model = modelOf(d.env);
        if (lang === "en" || lang === null) {
          let out = "";
          const c = await run(d, python, ["-c", DETECT_SCRIPT, audio, model], 10 * 60_000, (l) => { out += `${l}\n`; }).catch(() => null);
          const found = c && c.code === 0 ? detectedOf(out) : null;
          if (found && found.p >= 0.5) {
            if (lang === "en" && found.code !== "en") throw new WhisperRefusal(notEnglish(found.name));
            lang = found.code;
          }
        }
        if (best) model = modelForBest(d.env, !lang || lang === "en");
        else if (lang && lang !== "en") model = modelForOther(d.env);
        // A CPU is often slower than real time with bigger models: allow six times the length of the video, and at least half an hour (the first run also downloads the model).
        const limit = Math.max(30 * 60_000, duration * (best ? 20_000 : 6_000));
        const r = await run(d, python, whisperArgs(audio, work, d.env, lang ?? undefined, model, !lines), limit, (line) => {
          const at = progressOf(line);
          if (at !== null && duration > 0) onProgress?.(Math.min(0.99, at / duration));
        }).catch((e: NodeJS.ErrnoException) => { throw new WhisperError(e?.code === "ENOENT" ? NOT_INSTALLED : "Whisper could not be started."); });
        if (r.code !== 0) { console.error(`[short-reels] whisper exited ${r.code}: ${r.err.slice(-400)}`); throw new WhisperError(explainWhisper(r.err)); }
        let json: unknown;
        try { json = JSON.parse(await readFile(path.join(/*turbopackIgnore: true*/ work, "audio.json"), "utf8")); } catch { throw new WhisperError("Whisper finished but left no transcript."); }
        const out = lines ? fromWhisperLines(json, duration) : fromWhisperJson(json, duration);
        onProgress?.(1);
        return out;
      } finally {
        await rm(work, { recursive: true, force: true }).catch(() => undefined);
      }
    }
  }
}
