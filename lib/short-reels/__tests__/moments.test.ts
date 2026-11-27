// Short Video Reels: finding and choosing moments. A model's answer is checked against the transcript, the built-in rules score the same rubric, and the reels are chosen without overlaps and spread out.
import { describe, expect, it } from "vitest";
import { hardFilter, rulesMoments, selectReels, validateMoments, viralityOf, WEIGHTS, type Ctx } from "../moments";
import type { Candidate } from "../shared";
import { onBoundary } from "../transcript";
import { makeTalk, newId } from "./fixture";

const talk = makeTalk(1800, { topicAt: (t) => (t >= 600 && t < 760 ? 1 : 0) }); // a 30-minute video; the pricing talk is at 600 to 760 seconds
const ctx = (over: Partial<Ctx> = {}): Ctx => ({ words: talk.words, segments: talk.segments, duration: talk.duration, goal: "Get agency owners to raise their pricing and retainer", audience: "Agency owners worried about revenue and margin", lengthSec: 30, count: 4, ...over });
const cand = (over: Partial<Candidate>): Candidate => ({ id: newId(), projectId: "p", start: 0, end: 30, title: "t", summary: "s", hook: "h", scores: { hook: 50, goal: 50, audience: 50, standalone: 50, payoff: 50, share: 50 }, virality: 50, goalMatch: 50, tam: "medium", rank: 0, selected: false, engine: "model", ...over });

describe("the score", () => {
  it("uses the weights of the plan: hook 25, goal 20, audience 20, standalone 15, payoff 10, share 10", () => {
    expect(Object.values(WEIGHTS).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
    expect(WEIGHTS.hook).toBe(0.25);
    expect(viralityOf({ hook: 100, goal: 0, audience: 0, standalone: 0, payoff: 0, share: 0 })).toBe(25);
    expect(viralityOf({ hook: 80, goal: 80, audience: 80, standalone: 80, payoff: 80, share: 80 })).toBe(80);
  });
});

describe("a model's moments", () => {
  const raw = (m: object) => ({ moments: [m] });
  const base = { start: 600.2, end: 631, title: "Raise your retainer", summary: "Why agencies underprice", hook: "Most agencies undercharge.", scores: { hook: 90, goal: 95, audience: 85, standalone: 80, payoff: 70, share: 60 }, tam: "high" };

  it("snaps every time to a real word and keeps the length within 3 seconds of the target", () => {
    const out = validateMoments(raw(base), ctx(), newId, "p");
    expect(out).toHaveLength(1);
    expect(onBoundary(talk.words, out[0].start)).toBe(true);
    expect(onBoundary(talk.words, out[0].end)).toBe(true);
    expect(Math.abs(out[0].end - out[0].start - 30)).toBeLessThanOrEqual(3);
    expect(out[0]).toMatchObject({ engine: "model", tam: "high", goalMatch: 95, virality: viralityOf(base.scores) });
    // A model that asks for 60 seconds when 30 were wanted is brought back to the length.
    const long = validateMoments(raw({ ...base, end: 661 }), ctx(), newId, "p")[0];
    expect(Math.abs(long.end - long.start - 30)).toBeLessThanOrEqual(3);
  });

  it("drops moments with a made-up time, in a blocked range, or that are housekeeping", () => {
    expect(validateMoments(raw({ ...base, start: 99999, end: 100030 }), ctx(), newId, "p")).toHaveLength(0);
    expect(validateMoments(raw({ ...base, start: 10, end: 5 }), ctx(), newId, "p")).toHaveLength(0);
    expect(validateMoments(raw(base), ctx({ blocked: [[590, 640]] }), newId, "p")).toHaveLength(0);
    const sponsor = makeTalk(200, { openers: { 21: "This video is brought to you by our sponsor and the promo code" } });
    expect(validateMoments(raw({ start: 21, end: 51, title: "x" }), ctx({ words: sponsor.words, segments: sponsor.segments, duration: 200 }), newId, "p")).toHaveLength(0);
    expect(hardFilter("As I said earlier we will skip it", 0, 30, { lengthSec: 30 })).toMatch(/earlier/);
    expect(hardFilter("fine words", 0, 45, { lengthSec: 30 })).toMatch(/length/);
  });

  it("clamps the scores, and accepts a plain list as well as { moments }", () => {
    const out = validateMoments([{ ...base, scores: { hook: 500, goal: -5, audience: "x" } }], ctx(), newId, "p");
    expect(out[0].scores).toMatchObject({ hook: 100, goal: 0, audience: 0 });
    expect(validateMoments("junk", ctx(), newId, "p")).toEqual([]);
  });
});

describe("the built-in rules", () => {
  it("find the stretch that talks about the goal, with the same six scores, and say they are rules", () => {
    const found = rulesMoments(ctx(), newId, "p");
    expect(found.length).toBeGreaterThan(0);
    expect(found.length).toBeLessThanOrEqual(8);
    expect(found.every((c) => c.engine === "rules")).toBe(true);
    const best = found[0];
    expect(best.start).toBeGreaterThan(560);
    expect(best.end).toBeLessThan(800);
    expect(best.goalMatch).toBeGreaterThan(found.at(-1)!.goalMatch - 1);
    expect(best.scores.goal).toBeGreaterThan(60);
    expect(onBoundary(talk.words, best.start)).toBe(true);
    // none overlap
    const sorted = [...found].sort((a, b) => a.start - b.start);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i].start).toBeGreaterThanOrEqual(sorted[i - 1].end);
  });

  it("do not pick anything from a video too short for the reel length", () => {
    const short = makeTalk(40);
    expect(rulesMoments(ctx({ words: short.words, segments: short.segments, duration: 40, lengthSec: 60 }), newId, "p")).toEqual([]);
  });
});

describe("choosing the reels", () => {
  const at = (start: number, v: number, extra: Partial<Candidate> = {}) => cand({ start, end: start + 30, virality: v, title: `moment ${start}`, summary: `about ${start}`, ...extra });
  const sel = (c: Candidate[], over: object = {}) => selectReels(c, { count: 4, lengthSec: 30, duration: 1800, ...over });

  it("takes the best, never overlaps, and spreads across the video before doubling up", () => {
    const pool = [at(10, 99), at(25, 98), at(40, 97), at(500, 70), at(950, 60), at(1500, 50), at(1520, 49)];
    const out = sel(pool);
    expect(out).toHaveLength(4);
    expect(out.map((c) => c.start)).toEqual([10, 500, 950, 1500]); // one in each part of the video, in time order; the best of the first part wins
    for (let i = 1; i < out.length; i++) expect(out[i].start).toBeGreaterThanOrEqual(out[i - 1].end);
  });

  it("fills up from the best left when the video has few distinct parts", () => {
    expect(sel([at(10, 90), at(100, 80), at(200, 70), at(300, 60)]).map((c) => c.start)).toEqual([10, 100, 200, 300]);
  });

  it("skips a near-duplicate topic, a length off target, and what a slot already used", () => {
    const dup = [at(10, 90, { title: "Why agencies underprice retainers", summary: "agencies underprice retainers badly" }), at(600, 89, { title: "Why agencies underprice retainers", summary: "agencies underprice retainers badly" }), at(1200, 50)];
    expect(sel(dup, { count: 2 }).map((c) => c.start)).toEqual([10, 1200]);
    expect(sel([at(10, 90, { end: 80 }), at(600, 50)], { count: 2 }).map((c) => c.start)).toEqual([600]);
    const used = at(10, 90);
    expect(sel([used, at(600, 50)], { count: 2, avoid: new Set([used.id]) }).map((c) => c.start)).toEqual([600]);
  });
});
