// Short Video Reels: a YouTube video's captions as the transcript, without the video. Python and ytscrape are replaced by a stand-in that prints what the script would: no network.
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { CAPTIONS_SCRIPT, fetchCaptions, readResult, toSrt } from "../captions";
import { parseTranscriptText, qualityOf, wordsFromSegments } from "../transcript";

const URL_ = "https://youtu.be/YdI_VNF0cOY?si=abc";
/** 120 cues over 10 minutes, as a creator's English captions. */
const CUES: [number, number, string][] = Array.from({ length: 120 }, (_, i) => [i * 5, 4.6, `Line ${i + 1}: in this video I will explain how to make an AI agent step by step.`]);

function fake(printed: string, code = 0) {
  const calls: string[][] = [];
  const spawnFn = (_cmd: string, args: string[]) => {
    calls.push(args);
    const ev = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough };
    ev.stdout = new PassThrough(); ev.stderr = new PassThrough();
    setTimeout(() => { ev.stdout.write(printed); setTimeout(() => ev.emit("close", code), 5); }, 5);
    return ev as never;
  };
  return { calls, deps: { spawnFn, env: {}, kill: () => undefined, timeoutMs: 5_000 } };
}
const ok = (chosen = { code: "en-IN", name: "English (India)", generated: false, translated: false }, cues = CUES) => `noise\nCAPTIONS=${JSON.stringify({ tracks: [{ code: "en-IN", name: "English (India)", generated: false }, { code: "hi", name: "Hindi (auto-generated)", generated: true }], chosen, cues })}\n`;
const fail = (kind: string, error = "x", tracks: unknown[] = []) => `CAPTIONS=${JSON.stringify({ error, kind, tracks })}\n`;

describe("turning captions into a transcript", () => {
  it("writes SRT that the transcript reader accepts and that passes the quality gate", () => {
    const s = toSrt(CUES);
    expect(s.lines).toBe(120);
    expect(s.srt.startsWith("1\n00:00:00,000 --> 00:00:04,600\nLine 1:")).toBe(true);
    const p = parseTranscriptText(s.srt, 600);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.segments).toHaveLength(120);
    expect(qualityOf(wordsFromSegments(p.segments), 600, true).ok).toBe(true);
  });

  it("never lets a cue run into the next, drops empty and music-only cues, and puts them in order", () => {
    const s = toSrt([[10, 6, "second"], [2, 9, "first  line\nwrapped"], [20, 2, "[Music]"], [25, 2, "  "], [30, 1, "third"]]);
    expect(s.lines).toBe(3);
    expect(s.srt).toContain("00:00:02,000 --> 00:00:10,000\nfirst line wrapped");
    expect(s.srt).not.toContain("Music");
    expect(s.end).toBe(31);
  });
});

describe("reading a YouTube video's captions", () => {
  it("asks for one video by its id (never the whole address), English first, and gives the track it took", async () => {
    const f = fake(ok());
    const c = await fetchCaptions(URL_, f.deps);
    expect(f.calls[0]).toEqual(["-I", "-c", CAPTIONS_SCRIPT, "YdI_VNF0cOY", "en"]);
    expect(c).toMatchObject({ videoId: "YdI_VNF0cOY", track: { code: "en-IN", generated: false }, lines: 120, durationSec: 600 });
    expect(c.tracks.map((t) => t.code)).toEqual(["en-IN", "hi"]);
    expect(c.srt).toContain("Line 120");
  });

  it("asks for any language when the server says so", async () => {
    const f = fake(ok());
    await fetchCaptions(URL_, { ...f.deps, env: { CAPTIONS_LANGUAGE: "any" } });
    expect(f.calls[0][4]).toBe("any");
  });

  it("refuses a link that is not one YouTube video, without running anything", async () => {
    const f = fake(ok());
    await expect(fetchCaptions("https://www.youtube.com/playlist?list=PL123", f.deps)).rejects.toThrow(/not a single video/);
    expect(f.calls).toHaveLength(0);
  });

  it("says in words when there are no captions, they are off, the program is missing, or YouTube refuses", async () => {
    const run = (printed: string) => fetchCaptions(URL_, fake(printed).deps);
    await expect(run(fail("none", "no tracks", [{ code: "hi" }]))).rejects.toThrow(/no captions in English/);
    await expect(run(fail("TranscriptsDisabled"))).rejects.toThrow(/turned off/);
    await expect(run(fail("missing", "No module named 'ytscrape'"))).rejects.toThrow(/ytscrape/);
    await expect(run(fail("BotDetected"))).rejects.toThrow(/refusing this server/);
    await expect(run(fail("VideoUnavailable"))).rejects.toThrow(/not available/);
    await expect(run("Traceback: oops")).rejects.toThrow(/could not be read/);
    await expect(run(ok(undefined, CUES.slice(0, 2)))).rejects.toThrow(/almost empty/);
  });

  it("reads only its own result line", () => {
    expect(readResult("CAPTIONS={not json").ok).toBe(false);
    expect(readResult(ok()).ok).toBe(true);
  });
});
