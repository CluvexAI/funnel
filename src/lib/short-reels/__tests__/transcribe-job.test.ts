// Short Video Reels: "Create transcript" - a video in Media is transcribed in the background and the transcript comes back as SRT. The speech-to-text engine is a stand-in: nothing is run.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

process.env.SHORT_REELS_STORE_PATH = path.join(mkdtempSync(path.join(tmpdir(), "sr-tj-")), "sr.json");
const job = await import("../transcribe-job");
const store = await import("../store");
const { parseTranscriptText } = await import("../transcript");

const media = (over: object = {}) => store.addMedia({ name: "talk.mp4", file: "reel-src-x.mp4", sizeBytes: 5_000_000, durationSec: 120, width: 1920, height: 1080, hasAudio: true, source: "upload", link: "", ...over });
const words = [{ w: "Most", start: 1, end: 1.4, conf: 0.9 }, { w: "launches", start: 1.4, end: 2, conf: 0.9 }, { w: "fail.", start: 2, end: 2.6, conf: 0.9 }];
const provider = (res: object | Error) => ({ name: "stub", transcribe: async (a: { onProgress?: (f: number) => void }) => { a.onProgress?.(0.5); if (res instanceof Error) throw res; return res as never; } });
const finished = async (id: string) => { for (let i = 0; i < 100; i++) { const s = job.transcribeStatus(id); if (s.ok && s.value.state !== "running") return s; await new Promise((r) => setTimeout(r, 10)); } throw new Error("never finished"); };

describe("Create transcript", () => {
  it("writes the words of a video in Media as an SRT the Transcript box can read back", async () => {
    const m = media();
    const s = job.startTranscribe(m.id, provider({ language: "en", duration: 120, words, segments: [{ start: 1, end: 2.6, text: "Most launches fail." }, { start: 3, end: 5, text: "Plan week two." }, { start: 6, end: 8, text: "Ship the workflow." }] }));
    if (!s.ok) throw new Error(s.error);
    const done = await finished(s.value.jobId);
    expect(done).toMatchObject({ ok: true, value: { state: "done", language: "en", lines: 3, text: "Most launches fail.\nPlan week two.\nShip the workflow.", fraction: 1 } });
    if (!done.ok) return;
    expect(done.value.srt).toContain("00:00:01,000 --> 00:00:02,600");
    expect(parseTranscriptText(done.value.srt, 120)).toMatchObject({ ok: true });
  });

  it("builds the lines from the words when the service sent none", async () => {
    const s = job.startTranscribe(media().id, provider({ language: "en", duration: 120, words, segments: [] }));
    if (!s.ok) throw new Error(s.error);
    expect(await finished(s.value.jobId)).toMatchObject({ ok: true, value: { state: "done", text: "Most launches fail." } });
  });

  it("says in words when it fails, when nothing was said, when no engine is installed, and for a video that is missing or not ready", async () => {
    const a = job.startTranscribe(media().id, provider(new Error("Whisper ran out of memory.")));
    if (!a.ok) throw new Error(a.error);
    expect(await finished(a.value.jobId)).toMatchObject({ ok: true, value: { state: "failed", error: "Whisper ran out of memory." } });
    const b = job.startTranscribe(media().id, provider({ language: "en", duration: 120, words: [], segments: [] }));
    if (!b.ok) throw new Error(b.error);
    expect(await finished(b.value.jobId)).toMatchObject({ ok: true, value: { state: "failed", error: expect.stringContaining("No speech") } });
    expect(job.startTranscribe(media().id, null)).toMatchObject({ ok: false, status: 400, error: expect.stringContaining("not installed") });
    expect(job.startTranscribe("srm_nope", provider({}))).toMatchObject({ ok: false, status: 404 });
    expect(job.startTranscribe(media({ status: "downloading" }).id, provider({}))).toMatchObject({ ok: false, status: 409 });
    expect(job.transcribeStatus("nope")).toMatchObject({ ok: false, status: 404 });
  });

  it("a project made before Media existed is given its video in Media, so the button works for it too", () => {
    const p = store.createProject({ name: "Old", goal: "Find the best moments", audience: "Founders", lengthSec: 45, count: 4, maxLoops: 3, platforms: ["ig"], mediaId: "", sourceFile: "reel-src-old.mp4", sourceName: "old.mp4", durationSec: 600, width: 1280, height: 720, hasAudio: true, costEstimate: 10 } as never);
    const got = store.getProject(p.id)!;
    expect(got.mediaId).toMatch(/^srm/);
    expect(store.getMedia(got.mediaId)).toMatchObject({ file: "reel-src-old.mp4", status: "ready" });
  });

  it("reads the captions of a video that came from YouTube in a moment, with a key for the transcript service, and listens to the sound otherwise", async () => {
    const md = "Language: hi · Duration: 1:00\n[0:00] पहली लाइन\n[0:10] दूसरी लाइन\n[0:20] तीसरी लाइन\n[0:30] चौथी लाइन\n";
    const m = media({ source: "youtube", link: "https://www.youtube.com/watch?v=YdI_VNF0cOY" });
    const env = { YOUTUBE_TRANSCRIPT_API_KEY: "k" };
    let heard = 0;
    const s = job.startTranscribe(m.id, { name: "stub", transcribe: async () => { heard++; return {} as never; } }, Date.now(), false, { fetchFn: (async () => new Response(md)) as never, env });
    if (!s.ok) throw new Error(s.error);
    expect(await finished(s.value.jobId)).toMatchObject({ ok: true, value: { state: "done", language: "hi", lines: 4 } });
    expect(heard).toBe(0); // the sound was not transcribed
    // No Whisper at all is fine for a YouTube video with a key; and "Best accuracy" still listens.
    expect(job.startTranscribe(media({ source: "youtube", link: "https://youtu.be/YdI_VNF0cOY" }).id, null, Date.now(), false, { env })).toMatchObject({ ok: true });
    expect(job.startTranscribe(media({ source: "youtube", link: "https://youtu.be/YdI_VNF0cOY" }).id, null, Date.now(), true, { env })).toMatchObject({ ok: false, status: 400 });
    // The service fails: the sound is transcribed instead.
    const m2 = media({ source: "youtube", link: "https://www.youtube.com/watch?v=YdI_VNF0cOY" });
    const s2 = job.startTranscribe(m2.id, provider({ language: "en", duration: 120, words, segments: [{ start: 1, end: 2.6, text: "Most launches fail." }] }), Date.now(), false, { fetchFn: (async () => new Response("", { status: 429 })) as never, env });
    if (!s2.ok) throw new Error(s2.error);
    expect(await finished(s2.value.jobId)).toMatchObject({ ok: true, value: { state: "done", text: "Most launches fail." } });
  });
});
