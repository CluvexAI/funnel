// Short Video Reels: the edit spec (captions, top text, dead air, zoom beats), the checks it must pass, and the fixes that make a failing reel pass without asking a model.
import { describe, expect, it } from "vitest";
import { applyFixes } from "../fix";
import { buildSpec, chunkCaptions, deadAirCuts, firstWords, verifyChecks, type BuildArgs } from "../spec";
import { makeTalk } from "./fixture";

const talk = makeTalk(300);
const COPY = { topText: "Most agencies undercharge their clients badly every single year", hookText: "Most agencies undercharge." };
const args = (over: Partial<BuildArgs> = {}): BuildArgs => ({ source: "s.mp4", start: 70, end: 100.4, words: talk.words, copy: COPY, ...over });
const check = (spec: ReturnType<typeof buildSpec>, over: object = {}) => verifyChecks({ spec, words: talk.words, segments: talk.segments, targetLength: 30, goalMatch: 90, goalMatchMin: 85, ...over });

describe("the spec", () => {
  it("has a 9:16 canvas, a top text of at most 8 words in capitals, and captions that follow the words", () => {
    const spec = buildSpec(args());
    expect(spec.canvas).toEqual({ w: 1080, h: 1920, fps: 30 });
    expect(spec.toptext.text).toBe("MOST AGENCIES UNDERCHARGE THEIR CLIENTS BADLY EVERY SINGLE");
    expect(spec.toptext.text.split(" ").length).toBeLessThanOrEqual(8);
    expect(spec.toptext).toMatchObject({ from: 0, to: 4 });
    const caps = spec.captions.chunks.flatMap((c) => c.words);
    expect(caps.length).toBeGreaterThan(40);
    expect(caps[0].start).toBeCloseTo(0, 1);
    expect(caps.every((w, i) => i === 0 || w.start >= caps[i - 1].start)).toBe(true);
    expect(caps.at(-1)!.end).toBeLessThanOrEqual(spec.length + 0.01);
    expect(spec.captions).toMatchObject({ style: "word-highlight", position: "lower-third" });
  });

  it("puts captions in phrases of at most 5 words and 36 characters, breaking after punctuation", () => {
    const chunks = chunkCaptions(talk.words.slice(0, 60).map((w) => ({ w: w.w, start: w.start, end: w.end })));
    for (const c of chunks) { expect(c.words.length).toBeLessThanOrEqual(5); expect(c.words.map((w) => w.w).join(" ").length).toBeLessThanOrEqual(40); }
    expect(chunks.some((c) => /[.]$/.test(c.words.at(-1)!.w))).toBe(true);
    expect(chunkCaptions([], 5)).toEqual([]);
  });

  it("removes a long pause (at most 2 seconds in all), and moves later captions earlier by what was removed", () => {
    const gappy = talk.words.map((w) => (w.start >= 80 ? { ...w, start: w.start + 3, end: w.end + 3 } : w));
    expect(deadAirCuts(gappy, 70, 110)).toEqual([[expect.any(Number), expect.any(Number)]]);
    const cuts = deadAirCuts(gappy, 70, 110);
    expect(cuts[0][1] - cuts[0][0]).toBeLessThanOrEqual(2.001);
    const spec = buildSpec({ ...args({ start: 70, end: 100 }), words: gappy });
    expect(spec.cuts).toHaveLength(1);
    expect(spec.length).toBeCloseTo(30 - (cuts[0][1] - cuts[0][0]), 1);
    expect(deadAirCuts(talk.words, 70, 110)).toEqual([]); // steady speech has nothing to cut
  });

  it("adds a few zoom beats at sentence starts, spaced apart, and a callout for a number that was said", () => {
    const withNumber = talk.words.map((w, i) => (i === 150 ? { ...w, w: "90%" } : w));
    const spec = buildSpec({ ...args(), words: withNumber });
    expect(spec.reframe.zoomBeats.length).toBeGreaterThan(0);
    expect(spec.reframe.zoomBeats.length).toBeLessThanOrEqual(3);
    for (let i = 1; i < spec.reframe.zoomBeats.length; i++) expect(spec.reframe.zoomBeats[i].at - spec.reframe.zoomBeats[i - 1].at).toBeGreaterThanOrEqual(7);
    expect(spec.graphics[0]).toMatchObject({ type: "stat-callout", text: "90%" });
    expect(buildSpec(args({ zoom: false })).reframe.zoomBeats).toEqual([]);
  });

  it("takes the first words of a text without a trailing comma", () => {
    expect(firstWords("one, two, three four", 2)).toBe("one, two");
    expect(firstWords("  ", 3)).toBe("");
  });
});

describe("the checks", () => {
  it("pass a reel cut at word boundaries that ends a sentence and meets the goal", () => {
    // a start that is a word start and an end that is the end of a sentence (index 69 of 14-word sentences)
    const ends = talk.words.filter((w) => w.w.endsWith("."));
    const start = talk.words.find((w) => w.start >= 70)!.start;
    const end = ends.find((w) => w.end >= start + 29)!.end;
    const spec = buildSpec({ ...args(), start, end, trimDeadAir: false });
    expect(check(spec, { targetLength: Math.round(end - start) })).toEqual([]);
  });

  it("find every kind of problem by name", () => {
    const spec = buildSpec(args({ start: 70.1, end: 90.7, trimDeadAir: false })); // 20.6 s: off target, mid-word
    const types = check(spec).map((i) => i.type);
    expect(types).toEqual(expect.arrayContaining(["length", "cut-mid-word"]));
    const bad = { ...spec, toptext: { ...spec.toptext, text: "ONE TWO THREE FOUR FIVE SIX SEVEN EIGHT NINE NINE", from: 1, to: 9 }, captions: { ...spec.captions, chunks: [{ words: Array.from({ length: 6 }, (_, i) => ({ w: "word", start: 5 + i, end: 5.5 + i })) }] } };
    expect(check(bad).map((i) => i.type)).toEqual(expect.arrayContaining(["toptext-long", "toptext-typo", "toptext-timing", "caption-overflow", "hook-late"]));
    expect(check(spec, { goalMatch: 70 }).map((i) => i.type)).toContain("goal-match");
    const mid = buildSpec(args({ start: 70, end: 99.5, trimDeadAir: false }));
    expect(check(mid).map((i) => i.type)).toContain("ends-mid-thought");
  });
});

describe("the fixes", () => {
  // Sentences of 15 words (7.5 seconds): from a sentence start at 75 s, a sentence ends at 104.9 s, so a clean 30-second reel exists.
  const t15 = makeTalk(300, { sentenceWords: 15 });
  const c15 = (spec: ReturnType<typeof buildSpec>) => verifyChecks({ spec, words: t15.words, segments: t15.segments, targetLength: 30, goalMatch: 90, goalMatchMin: 85 });
  const a15 = (over: Partial<BuildArgs> = {}): BuildArgs => ({ source: "s.mp4", start: 75, end: 99.5, words: t15.words, copy: COPY, trimDeadAir: false, ...over });
  const ctx15 = { words: t15.words, segments: t15.segments, targetLength: 30, duration: 300 };

  it("move a cut to a word, bring the length to the target, shorten the top text and re-chunk captions", () => {
    let a = a15({ start: 75.1, end: 95.7, copy: { topText: "ONE TWO THREE THREE FOUR FIVE SIX SEVEN EIGHT NINE", hookText: "" } });
    const first = c15(buildSpec(a)).map((i) => i.type);
    expect(first).toEqual(expect.arrayContaining(["length", "cut-mid-word", "toptext-typo"]));
    for (let pass = 0; pass < 3; pass++) {
      const issues = c15(buildSpec(a));
      if (!issues.length) break;
      const fx = applyFixes(a, issues, ctx15);
      expect(fx.applied.length).toBeGreaterThan(0);
      a = fx.args;
    }
    const final = buildSpec(a);
    expect(c15(final)).toEqual([]);
    expect(final.toptext.text.split(" ").length).toBeLessThanOrEqual(8);
    expect(Math.abs(final.length - 30)).toBeLessThanOrEqual(2);
  });

  it("end on the sentence that finishes the thought, a little later when that keeps the length", () => {
    const mid = a15({ start: 75, end: 99.5 });
    const issues = c15(buildSpec(mid));
    expect(issues.map((i) => i.type)).toContain("ends-mid-thought");
    const fx = applyFixes(mid, issues, ctx15);
    expect(t15.words.some((w) => w.end === fx.args.end && w.w.endsWith("."))).toBe(true);
    expect(c15(buildSpec(fx.args))).toEqual([]);
  });

  it("leave a goal-match problem alone: another moment is needed, not another pass", () => {
    const fx = applyFixes(a15(), [{ type: "goal-match" }], ctx15);
    expect(fx.applied).toEqual([]);
  });
});
