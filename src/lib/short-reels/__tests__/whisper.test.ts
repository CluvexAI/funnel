// Short Video Reels: Whisper on this server. Python is replaced by a stand-in that prints Whisper's progress lines and writes its JSON: nothing is installed or downloaded. The real ffmpeg reads the sound.
import { spawn, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as w from "../whisper";

// The model choice depends on the CPU thread count, so the tests set it instead of using this machine's (8 unless a test says otherwise).
const machine = vi.hoisted(() => ({ threads: 8 }));
vi.mock("node:os", async (importOriginal) => {
  const os = await importOriginal<typeof import("node:os")>();
  const cpus = () => Array.from({ length: machine.threads }, () => os.cpus()[0]);
  return { ...os, cpus, default: { ...os, cpus } };
});
afterEach(() => { machine.threads = 8; });

const dir = mkdtempSync(path.join(tmpdir(), "sr-whisper-"));
const FFMPEG = path.join(process.cwd(), "node_modules", "ffmpeg-static", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
const VIDEO = path.join(dir, "talk.mp4");
spawnSync(FFMPEG, ["-y", "-f", "lavfi", "-i", "testsrc=size=160x120:rate=5:duration=12", "-f", "lavfi", "-i", "sine=frequency=300:duration=12", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", VIDEO]);

const JSON_OUT = { language: "en", text: " Ship the workflow, not the wrapper.", segments: [
  { start: 0, end: 4.2, text: " Ship the workflow, not the wrapper.", words: [{ word: " Ship", start: 0.1, end: 0.5, probability: 0.98 }, { word: " the", start: 0.5, end: 0.7, probability: 0.99 }, { word: " workflow,", start: 0.7, end: 1.4, probability: 0.95 }, { word: " not", start: 1.6, end: 1.9, probability: 0.97 }, { word: " the", start: 1.9, end: 2.0, probability: 0.99 }, { word: " wrapper.", start: 2.0, end: 2.8, probability: 0.93 }] },
  { start: 6, end: 11.5, text: " Automate the verification loop.", words: [{ word: " Automate", start: 6.1, end: 6.8, probability: 0.9 }, { word: " the", start: 6.8, end: 7.0, probability: 0.99 }, { word: " verification", start: 7.0, end: 8.0, probability: 0.92 }, { word: " loop.", start: 8.0, end: 8.6, probability: 0.96 }] },
] };

/** A stand-in for python (the real ffmpeg still reads the sound): `python -m whisper` prints progress and writes audio.json, or fails with `stderr`. */
function fake(opts: { code?: number; stderr?: string; json?: unknown; /** What the quick language check prints. */ detect?: string; /** faster-whisper is installed (it is not, unless a test says so). */ faster?: boolean; /** What the faster-whisper script prints, and exit code. */ fastOut?: string; fastCode?: number } = {}) {
  const calls: { cmd: string; args: string[]; env: NodeJS.ProcessEnv }[] = [];
  const spawnFn = (cmd: string, args: string[], env: NodeJS.ProcessEnv) => {
    calls.push({ cmd, args, env });
    if (cmd === FFMPEG) return spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    const ev = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough };
    ev.stdout = new PassThrough(); ev.stderr = new PassThrough();
    setTimeout(() => {
      if (args[0] === "-c" && args[1] === "import faster_whisper") { setTimeout(() => ev.emit("close", opts.faster ? 0 : 1), 5); return; }
      if (args[0] === "-c" && args[1] === w.FASTER_SCRIPT) {
        const a = JSON.parse(readFileSync(args[2], "utf8")) as { out: string };
        if ((opts.fastCode ?? 0) === 0) writeFileSync(a.out, JSON.stringify(opts.json ?? JSON_OUT));
        ev.stdout.write(opts.fastOut ?? "LANG=en\n[00:00.000 --> 00:04.200]  Ship the workflow, not the wrapper.\n");
        setTimeout(() => ev.emit("close", opts.fastCode ?? 0), 5);
        return;
      }
      if (args[1] === "whisper" && (opts.code ?? 0) === 0) {
        writeFileSync(path.join(args[args.indexOf("--output_dir") + 1], "audio.json"), JSON.stringify(opts.json ?? JSON_OUT));
        ev.stdout.write("Detected language: English\n[00:00.000 --> 00:04.200]  Ship the workflow, not the wrapper.\n[00:06.000 --> 00:11.500]  Automate the verification loop.\n");
      }
      if (args[0] === "-c" && args[1] === w.DETECT_SCRIPT && opts.detect) ev.stdout.write(opts.detect);
      if (opts.stderr) ev.stderr.write(opts.stderr);
      setTimeout(() => ev.emit("close", opts.code ?? 0), 5);
    }, 5);
    return ev as never;
  };
  return { calls, deps: { spawnFn, env: { WHISPER_PYTHON: "py-test" } as Record<string, string>, ffmpeg: () => FFMPEG, kill: () => undefined } };
}

describe("Whisper settings", () => {
  it("uses base by default, a known model when one is set, and never anything else", () => {
    expect(w.modelOf({})).toBe("base");
    expect(w.modelOf({ WHISPER_MODEL: "Small" })).toBe("small");
    expect(w.modelOf({ WHISPER_MODEL: "base --exec x" })).toBe("base");
  });

  it("asks for word times on a CPU, and adds a language and threads only when they make sense", () => {
    const a = w.whisperArgs("a.wav", "out", { WHISPER_LANGUAGE: "hi", WHISPER_THREADS: "4" });
    expect(a.slice(0, 3)).toEqual(["-m", "whisper", "a.wav"]);
    expect(a.join(" ")).toContain("--word_timestamps True --fp16 False");
    expect(a.join(" ")).toContain("--language hi");
    expect(a.join(" ")).toContain("--threads 4");
    const b = w.whisperArgs("a.wav", "out", { WHISPER_LANGUAGE: "english; rm", WHISPER_THREADS: "-1" });
    expect(b[b.indexOf("--language") + 1]).toBe("en"); // a bad setting means English, the default
    expect(b[b.indexOf("--threads") + 1]).toBe(String(cpus().length)); // a bad setting means every CPU thread
    expect(a.join(" ")).toContain("--beam_size 1 --best_of 1"); // one pass: about twice as fast on a CPU
    expect(w.whisperArgs("a.wav", "out", { WHISPER_BEAM_SIZE: "5" }).join(" ")).toContain("--beam_size 5 --best_of 5");
  });

  it("reads how far Whisper has got from its progress lines", () => {
    expect(w.progressOf("[01:02.500 --> 01:05.000]  Hello")).toBe(65);
    expect(w.progressOf("[1:00:00.000 --> 1:00:03.250]  Hi")).toBe(3603.25);
    expect(w.progressOf("Detected language: English")).toBeNull();
  });
});

describe("transcribing a video with Whisper", () => {
  it("gives every word with its time and confidence, the sentences and the language, and reports progress", async () => {
    const f = fake();
    const seen: number[] = [];
    const t = await w.whisperProvider(f.deps).transcribe({ file: VIDEO, duration: 12, onProgress: (x) => seen.push(x) });
    expect(t.language).toBe("en");
    expect(t.words.map((x) => x.w).join(" ")).toBe("Ship the workflow, not the wrapper. Automate the verification loop.");
    expect(t.words[0]).toMatchObject({ start: 0.1, end: 0.5, conf: 0.98 });
    expect(t.segments).toHaveLength(2);
    expect(seen.map((x) => Math.round(x * 1000) / 1000)).toEqual([0.35, 0.958, 1]);
    const py = f.calls.find((c) => c.cmd === "py-test" && c.args[1] === "whisper")!;
    expect(py.args[2]).toMatch(/audio\.wav$/);
    const pathKey = Object.keys(py.env).find((k) => k.toLowerCase() === "path")!;
    expect(py.env[pathKey]!.startsWith(path.dirname(FFMPEG))).toBe(true); // Whisper finds this app's ffmpeg
  });

  it("says in words when Whisper is missing, runs out of memory, hears nothing, or the video has no sound", async () => {
    await expect(w.whisperProvider(fake({ code: 1, stderr: "C:\\Python\\python.exe: No module named whisper" }).deps).transcribe({ file: VIDEO, duration: 12 })).rejects.toThrow(/Install Whisper/);
    await expect(w.whisperProvider(fake({ code: 1, stderr: "RuntimeError: DefaultCPUAllocator\nMemoryError" }).deps).transcribe({ file: VIDEO, duration: 12 })).rejects.toThrow(/smaller Whisper model/);
    await expect(w.whisperProvider(fake({ json: { language: "en", segments: [] } }).deps).transcribe({ file: VIDEO, duration: 12 })).rejects.toThrow(/no speech/);
    await expect(w.whisperProvider(fake().deps).transcribe({ file: path.join(dir, "missing.mp4"), duration: 12 })).rejects.toThrow(/sound of the video/);
  });

  it("is ready only when Python can import it, and never when switched off", async () => {
    expect(await w.whisperReady(fake().deps)).toBe(true);
    expect(await w.whisperReady(fake({ code: 1 }).deps)).toBe(false);
    expect(await w.whisperReady({ ...fake().deps, env: { WHISPER: "off" } })).toBe(false);
  });
});

describe("the quick engine (faster-whisper)", () => {
  it("is used when it is installed, with the quick settings, and gives the same transcript", async () => {
    const f = fake({ faster: true });
    const t = await w.whisperProvider(f.deps).transcribe({ file: VIDEO, duration: 12 });
    expect(f.calls.some((c) => c.args[1] === "whisper")).toBe(false); // the original Whisper did not run
    expect(f.calls.some((c) => c.args[1] === w.FASTER_SCRIPT)).toBe(true);
    expect(t.words.length).toBeGreaterThan(0);
    expect(t.language).toBe("en");
  });

  it("is not used when the server says WHISPER_ENGINE=openai, or when it is not installed", async () => {
    const f = fake({ faster: true });
    await w.whisperProvider({ ...f.deps, env: { WHISPER_PYTHON: "py-test", WHISPER_ENGINE: "openai" } }).transcribe({ file: VIDEO, duration: 12 });
    expect(f.calls.some((c) => c.args[1] === w.FASTER_SCRIPT)).toBe(false);
    const g = fake({});
    await w.whisperProvider(g.deps).transcribe({ file: VIDEO, duration: 12 });
    expect(g.calls.some((c) => c.args[1] === w.FASTER_SCRIPT)).toBe(false);
  });

  it("falls back to the original Whisper when it fails, but passes on a refusal in words", async () => {
    const f = fake({ faster: true, fastCode: 1 });
    expect((await w.whisperProvider(f.deps).transcribe({ file: VIDEO, duration: 12 })).words.length).toBeGreaterThan(0);
    expect(f.calls.some((c) => c.args[1] === "whisper")).toBe(true);
    const g = fake({ faster: true, fastCode: 3, fastOut: "NOTENGLISH=hi\n" });
    await expect(w.whisperProvider({ ...g.deps, env: { WHISPER_PYTHON: "py-test", WHISPER_LANGUAGE: "en" } }).transcribe({ file: VIDEO, duration: 12 })).rejects.toThrow("This video is in Hindi.");
    expect(g.calls.some((c) => c.args[1] === "whisper")).toBe(false);
  });

  it("the Whisper that is installed counts as ready, either one", async () => {
    expect(await w.whisperReady({ ...fake({ faster: true }).deps, spawnFn: (() => { const ev = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough }; ev.stdout = new PassThrough(); ev.stderr = new PassThrough(); setTimeout(() => ev.emit("close", 0), 5); return ev; }) as never })).toBe(true);
  });
});

describe("the fast run (lines only)", () => {
  it("skips the time of every word, which is the slow part, and still gives usable lines", async () => {
    expect(w.whisperArgs("a.wav", "out", {}, undefined, "base", false).join(" ")).toContain("--word_timestamps False");
    expect(w.whisperArgs("a.wav", "out", {}).join(" ")).toContain("--word_timestamps True");
    const f = fake({ detect: 'LANG={"code": "en", "name": "English", "p": 0.97}\n', json: { language: "en", segments: [{ start: 0, end: 4, text: " Ship the workflow." }, { start: 5, end: 9, text: " Automate it." }] } });
    const t = await w.whisperProvider(f.deps).transcribe({ file: VIDEO, duration: 12, lines: true });
    expect(f.calls.find((c) => c.args[1] === "whisper")!.args.join(" ")).toContain("--word_timestamps False");
    expect(t.segments.map((s) => s.text)).toEqual(["Ship the workflow.", "Automate it."]);
    expect(t.words.map((x) => x.w)).toEqual(["Ship", "the", "workflow.", "Automate", "it."]);
  });
});

describe("Best accuracy", () => {
  it("uses medium for Hindi and the like, small for English, never less than the server already uses, and what the server sets", () => {
    expect(w.modelForBest({}, false)).toBe("medium");
    expect(w.modelForBest({}, true)).toBe("small");
    expect(w.modelForBest({ WHISPER_MODEL: "large-v3" }, false)).toBe("large-v3");
    expect(w.modelForBest({ WHISPER_MODEL_BEST: "turbo" }, false)).toBe("turbo");
  });
  it("runs the better model and allows more time", async () => {
    const f = fake({ detect: 'LANG={"code": "hi", "name": "Hindi", "p": 0.95}\n' });
    await w.whisperProvider(f.deps).transcribe({ file: VIDEO, duration: 12, best: true });
    const run = f.calls.find((c) => c.args[1] === "whisper")!;
    expect(run.args[run.args.indexOf("--model") + 1]).toBe("medium");
    expect(run.args[run.args.indexOf("--language") + 1]).toBe("hi");
  });
});

describe("the spoken language", () => {
  it("is detected unless the server fixes it, and a model that can write it is used for a language other than English", () => {
    expect(w.languageOf({})).toBeNull();
    expect(w.modelForOther({})).toBe("small");
    expect(w.modelForOther({ WHISPER_MODEL: "base.en" })).toBe("small");
    expect(w.modelForOther({ WHISPER_MODEL: "medium" })).toBe("medium");
    expect(w.modelForOther({ WHISPER_MODEL: "base", WHISPER_MODEL_OTHER: "large-v3" })).toBe("large-v3");
    // On 4 threads or fewer the slower 'small' is never picked automatically; an explicit setting still wins.
    machine.threads = 4;
    expect(w.modelForOther({})).toBe("base");
    expect(w.modelForOther({ WHISPER_MODEL: "base", WHISPER_MODEL_OTHER: "large-v3" })).toBe("large-v3");
    expect(w.languageOf({ WHISPER_LANGUAGE: "hi" })).toBe("hi");
    expect(w.languageOf({ WHISPER_LANGUAGE: "auto" })).toBeNull();
    expect(w.whisperArgs("a.wav", "out", { WHISPER_LANGUAGE: "auto" })).not.toContain("--language");
  });

  it("transcribes a video in Hindi in Hindi, with the stronger model", async () => {
    const f = fake({ detect: 'Loading\nLANG={"code": "hi", "name": "Hindi", "p": 0.91}\n' });
    const t = await w.whisperProvider(f.deps).transcribe({ file: VIDEO, duration: 12 });
    expect(t.words.length).toBeGreaterThan(0);
    const run = f.calls.find((c) => c.args[1] === "whisper")!;
    expect(run.args[run.args.indexOf("--language") + 1]).toBe("hi");
    expect(run.args[run.args.indexOf("--model") + 1]).toBe("small");
  });

  it("refuses a video in another language in words, before the long run, only when the server is set to English", async () => {
    const f = fake({ detect: 'LANG={"code": "hi", "name": "Hindi", "p": 0.91}\n' });
    await expect(w.whisperProvider({ ...f.deps, env: { WHISPER_PYTHON: "py-test", WHISPER_LANGUAGE: "en" } }).transcribe({ file: VIDEO, duration: 12 })).rejects.toThrow("This video is in Hindi. Automatic transcripts on this server are for English videos only");
    expect(f.calls.some((c) => c.args[1] === "whisper")).toBe(false);
  });

  it("goes ahead when the speech is English, when the check is unsure, or when it could not run", async () => {
    for (const detect of ['LANG={"code": "en", "name": "English", "p": 0.97}\n', 'LANG={"code": "hi", "name": "Hindi", "p": 0.4}\n', "Traceback: something broke\n"]) {
      const f = fake({ detect });
      const t = await w.whisperProvider(f.deps).transcribe({ file: VIDEO, duration: 12 });
      expect(t.words.length).toBeGreaterThan(0);
      const run = f.calls.find((c) => c.args[1] === "whisper")!;
      // English when it was heard; when the check is unsure or did not run, Whisper is left to detect the language itself.
      expect(run.args.includes("--language") ? run.args[run.args.indexOf("--language") + 1] : "detect").toBe(detect.includes('"en"') ? "en" : "detect");
    }
  });

  it("does not check the language when the server fixes it", async () => {
    const f = fake({ detect: 'LANG={"code": "hi", "name": "Hindi", "p": 0.99}' });
    await w.whisperProvider({ ...f.deps, env: { WHISPER_PYTHON: "py-test", WHISPER_LANGUAGE: "hi" } }).transcribe({ file: VIDEO, duration: 12 });
    expect(f.calls.some((c) => c.args[0] === "-c" && c.args[1] === w.DETECT_SCRIPT)).toBe(false);
  });

  it("reads the language check's answer, and nothing else", () => {
    expect(w.detectedOf('x\nLANG={"code": "en", "name": "English", "p": 0.97}\n')).toEqual({ code: "en", name: "English", p: 0.97 });
    expect(w.detectedOf("LANG=not json")).toBeNull();
    expect(w.detectedOf("")).toBeNull();
  });
});
