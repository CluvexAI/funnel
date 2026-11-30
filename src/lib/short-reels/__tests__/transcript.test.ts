// Short Video Reels: transcripts: reading pasted text, normalising what a speech-to-text service returns, the quality gate, snapping to a word, and joining chunks.
import { describe, expect, it } from "vitest";
import { chunkPlan } from "../stt";
import { cleanWords, clockToSeconds, normaliseStt, onBoundary, parseTranscriptText, qualityOf, segmentsFromWords, snapEnd, snapStart, stitchChunks, wordsFromSegments } from "../transcript";

const SRT = `1
00:00:02,000 --> 00:00:05,500
Why most AI launches fail in week one.

2
00:00:05,500 --> 00:00:09,000
<i>Nobody</i> tells you this part.

3
00:00:10,000 --> 00:00:14,000
The fix takes ten minutes.
`;

describe("reading a transcript the person gave", () => {
  it("reads SRT and VTT cues, with their tags removed", () => {
    const r = parseTranscriptText(SRT, 600);
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;
    expect(r.segments).toEqual([
      { start: 2, end: 5.5, text: "Why most AI launches fail in week one." }, { start: 5.5, end: 9, text: "Nobody tells you this part." }, { start: 10, end: 14, text: "The fix takes ten minutes." },
    ]);
    const vtt = parseTranscriptText(`WEBVTT\n\n00:02.000 --> 00:05.500\nHello there everyone.\n\n00:05.500 --> 00:09.000\nThis is the second line.\n\n00:09.000 --> 00:12.000\nAnd a third one.`, 600);
    expect(vtt.ok && vtt.segments.length).toBe(3);
  });

  it("reads lines that start with a time", () => {
    const r = parseTranscriptText("[00:02] First thing said here\n[00:09] Second thing said here\n1:30 Third thing said here\n01:45:10 and later", 7000);
    expect(r.ok && r.segments.map((s) => s.start)).toEqual([2, 9, 90, 6310]);
  });

  it("refuses text with no times: a cut needs the real time of every word", () => {
    const r = parseTranscriptText("Just some words with no times at all. More words here. And more.", 600);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("timestamps") });
  });

  it("turns clock times into seconds", () => {
    expect(clockToSeconds("00:01:02,500")).toBe(62.5);
    expect(clockToSeconds("1:02")).toBe(62);
    expect(clockToSeconds("nope")).toBeNull();
  });

  it("spreads words over each line (estimated) and groups words back into sentences", () => {
    const w = wordsFromSegments([{ start: 0, end: 4, text: "one two three four" }]);
    expect(w.map((x) => x.w)).toEqual(["one", "two", "three", "four"]);
    expect(w[0].start).toBe(0);
    expect(w[3].end).toBe(4);
    const segs = segmentsFromWords([{ w: "Hi.", start: 0, end: 1 }, { w: "Then", start: 1.2, end: 2 }, { w: "pause", start: 4, end: 5 }, { w: "ends.", start: 5, end: 6 }]);
    expect(segs.map((s) => s.text)).toEqual(["Hi.", "Then", "pause ends."]);
  });
});

describe("cleaning and the quality gate", () => {
  it("puts word times in order, inside the video, and drops what has no usable time", () => {
    const out = cleanWords([
      { w: "b", start: 5, end: 6 }, { w: "a", start: 1, end: 2 }, { w: "bad", start: 3, end: 2 }, { w: "late", start: 999, end: 1000 }, { w: "", start: 4, end: 4.5 }, { w: "overlap", start: 1.5, end: 3 },
    ], 100);
    expect(out.words.map((w) => w.w)).toEqual(["a", "overlap", "b"]);
    expect(out.words.every((w, i, a) => i === 0 || w.start >= a[i - 1].start)).toBe(true);
    expect(out.dropped).toBe(3);
  });

  it("stops a video that is not talking, and a transcript nobody trusts, before a clip is picked", () => {
    const sparse = Array.from({ length: 20 }, (_, i) => ({ w: "w", start: i * 60, end: i * 60 + 0.4 }));
    const q = qualityOf(sparse, 1200);
    expect(q.ok).toBe(false);
    expect(q.problems[0]).toMatch(/words a minute/);
    const talking = Array.from({ length: 3000 }, (_, i) => ({ w: "w", start: i * 0.4, end: i * 0.4 + 0.3, conf: 0.9 }));
    expect(qualityOf(talking, 1200)).toMatchObject({ ok: true, wpm: 150 });
    expect(qualityOf(talking.map((w) => ({ ...w, conf: 0.3 })), 1200).ok).toBe(false);
    expect(qualityOf(talking, 1200, true).problems.join(" ")).toMatch(/only roughly/); // estimated times are said out loud
  });
});

describe("snapping a cut to a word", () => {
  const words = [{ w: "a", start: 1, end: 1.4 }, { w: "b", start: 1.6, end: 2.2 }, { w: "c", start: 3, end: 3.5 }];
  it("moves a start to the nearest word start, and an end to the nearest word end", () => {
    expect(snapStart(words, 1.7)).toBe(1.6);
    expect(snapStart(words, 2.9)).toBe(3);
    expect(snapEnd(words, 2.0)).toBe(2.2);
    expect(onBoundary(words, 1.6)).toBe(true);
    expect(onBoundary(words, 1.7)).toBe(false);
  });
});

describe("your speech-to-text service", () => {
  it("is normalised to the one result shape, and refused without word times", () => {
    const ok = normaliseStt({ language: "en", duration: 100, words: [{ w: "Ship", start: 1, end: 1.3, conf: 0.98 }, { word: "it", start: 1.3, end: 1.5 }], segments: [] }, 100);
    expect(ok).toMatchObject({ ok: true, value: { language: "en", duration: 100 } });
    expect(ok.ok && ok.value.words.map((w) => w.w)).toEqual(["Ship", "it"]);
    expect(ok.ok && ok.value.segments.length).toBe(1);
    expect(normaliseStt({ language: "en", segments: [{ start: 0, end: 2, text: "no words" }] }, 100)).toMatchObject({ ok: false, error: expect.stringContaining("word-level") });
  });

  it("plans chunks with an overlap and stitches them back without a repeated word", () => {
    expect(chunkPlan(500, 600)).toEqual([{ offset: 0, length: 500 }]);
    expect(chunkPlan(500, null)).toEqual([{ offset: 0, length: 500 }]);
    const plan = chunkPlan(1300, 600, 2);
    expect(plan[0]).toEqual({ offset: 0, length: 600 });
    expect(plan[1].offset).toBe(598);
    expect(plan.at(-1)!.offset + plan.at(-1)!.length).toBe(1300);
    // Chunk 1 ends with "five six"; chunk 2 starts 2 s early and hears "five six" again before "seven".
    const a = { offset: 0, result: { language: "en", duration: 600, words: [{ w: "four", start: 595, end: 596 }, { w: "five", start: 597, end: 597.8 }, { w: "six", start: 598.2, end: 599 }], segments: [] } };
    const b = { offset: 598, result: { language: "en", duration: 600, words: [{ w: "five", start: -0.8, end: -0.2 }, { w: "six", start: 0.2, end: 1 }, { w: "seven", start: 1.5, end: 2.2 }], segments: [] } };
    const s = stitchChunks([b, a]);
    expect(s.words.map((w) => w.w)).toEqual(["four", "five", "six", "seven"]);
    expect(s.words.at(-1)!.start).toBeCloseTo(599.5, 1);
    expect(s.duration).toBe(1198);
  });
});
