import { describe, expect, it } from "vitest";
import type { Pixels } from "../measure";
import { evaluateQuality, gradeOf, scoreFromReport, type QualityCtx } from "../quality";
import { estimateReview, reviewVariants, type Review } from "../review";
import { CATEGORY_MAX, CTR_NOTE, MAX_FILE_BYTES, QUALITY_CATEGORIES } from "../types";
import { brief, spec } from "./fixtures";

const ctx: QualityCtx = { title: "7 mistakes new YouTubers make", description: "Common beginner mistakes.", niche: "youtube growth", preset: "creator", brandKit: false, brandPrimary: "", brandLogo: "" };
const px = (over: Partial<Pixels> = {}): Pixels => ({ width: 1280, height: 720, bytes: 400_000, format: "jpeg", space: "srgb", sharpness: 220, faceSharpness: null, lumaStd: 55, edgeDensity: 0.12, edgeRatio: 1.1, mobileStd: 45, mobileEdge: 0.1, colourSpread: 0.3, balance: 0.1, ...over });
const good = (over: Partial<Review> = {}): Review => ({ attention: 9, curiosity: 8, emotion: 8, value: 8, audience: 8, topic: 9, differentiation: 8, motivation: 8, promise: 9, storytelling: 8, relevance: 9, spelling: 10, by: "model", notes: [], ...over });

describe("quality score", () => {
  it("is out of 100 across the six categories", () => {
    expect(QUALITY_CATEGORIES.reduce((s, c) => s + CATEGORY_MAX[c], 0)).toBe(100);
    const q = evaluateQuality(spec({ hook: ["STOP DOING", "THIS"] }), ctx, px(), good());
    expect(q.total).toBe(QUALITY_CATEGORIES.reduce((s, c) => s + q.categories[c].score, 0));
    expect(q.total).toBeLessThanOrEqual(100);
    for (const c of QUALITY_CATEGORIES) expect(q.categories[c].score).toBeLessThanOrEqual(CATEGORY_MAX[c]);
  });
  it("approves a clean, sharp, readable thumbnail", () => {
    const q = evaluateQuality(spec({ hook: ["STOP DOING", "THIS"] }), ctx, px(), good());
    expect(q.total).toBeGreaterThanOrEqual(80);
    expect(q.decision).toBe("approve");
    expect(q.measured).toBe(true);
    expect(q.reviewedBy).toBe("model");
  });
  it("grades by the thresholds: 90, 80, 70", () => {
    expect([gradeOf(95), gradeOf(90), gradeOf(89), gradeOf(80), gradeOf(79), gradeOf(70), gradeOf(69)]).toEqual(["excellent", "excellent", "good", "good", "average", "average", "poor"]);
  });
  it("small, low-contrast text is a critical defect and is not approved", () => {
    const base = spec();
    const bad = spec({ hook: ["EXTRAORDINARILY LONG WORDS HERE", "AND EVEN MORE WORDS HERE OK"], palette: { ...base.palette, text: "#222222", bg1: "#1A1A1A", stroke: "#222222" } });
    const q = evaluateQuality(bad, ctx, px({ lumaStd: 12, mobileStd: 8 }), good());
    expect(q.defects.some((d) => d.severity === "critical")).toBe(true);
    expect(q.decision).not.toBe("approve");
    expect(q.suggestions.length).toBeGreaterThan(0);
  });
  it("a poor total means regenerate", () => {
    const base = spec();
    const bad = spec({ hook: ["ONE TWO THREE", "FOUR FIVE SIX", "SEVEN EIGHT"], palette: { ...base.palette, text: "#222222", bg1: "#1A1A1A", stroke: "#222222" } });
    const q = evaluateQuality(bad, ctx, px({ lumaStd: 10, mobileStd: 6, sharpness: 20, edgeRatio: 2.8, balance: 0.9 }), good({ attention: 2, curiosity: 2, emotion: 2, value: 2, audience: 2, topic: 2, differentiation: 2, motivation: 2, promise: 2, storytelling: 2, relevance: 2, spelling: 3 }));
    expect(q.total).toBeLessThan(70);
    expect(q.decision).toBe("regenerate");
  });
  it("a file over 2 MB is a critical defect", () => {
    const q = evaluateQuality(spec(), ctx, px({ bytes: MAX_FILE_BYTES + 1 }), good());
    expect(q.defects.find((d) => d.id === "fileSize")?.severity).toBe("critical");
    expect(q.decision).not.toBe("approve");
  });
  it("without a person the face checks are left out and the subject category is still scored", () => {
    const q = evaluateQuality(spec(), ctx, px(), good());
    expect(q.params.some((p) => p.id === "expression")).toBe(false);
    expect(q.categories.subject.score).toBeGreaterThan(5);
  });
  it("with a person the checks that need a visual review are skipped, and the eyes are measured", () => {
    const withFace = spec({ face: { src: "/api/uploads/x.png", scale: 1, offsetY: 0 }, layout: "face-left" });
    const q = evaluateQuality(withFace, ctx, px({ faceSharpness: 180 }), good());
    expect(q.params.find((p) => p.id === "expression")?.score).toBeNull();
    expect(q.params.find((p) => p.id === "hands")?.score).toBeNull();
    expect(q.params.find((p) => p.id === "eyes")?.score).toBeGreaterThan(1.5);
    expect(q.categories.subject.score).toBeGreaterThan(8);
  });
  it("without the rendered picture it says so and skips the pixel checks", () => {
    const q = evaluateQuality(spec(), ctx, null, good());
    expect(q.measured).toBe(false);
    expect(q.params.find((p) => p.id === "fileSize")?.score).toBeNull();
    expect(q.params.find((p) => p.id === "sharpness")?.score).toBeNull();
  });
  it("keeps the earlier totals as history and the short score in step", () => {
    const a = evaluateQuality(spec(), ctx, px(), good());
    const b = evaluateQuality(spec(), ctx, px(), good(), a);
    expect(b.history).toEqual([a.total]);
    const s = scoreFromReport(b);
    expect(s.total).toBe(b.total);
    expect(s.checks.length).toBe(b.defects.length);
  });
  it("says the click score is an estimate", () => {
    expect(CTR_NOTE).toMatch(/not a prediction/);
  });
});

describe("creative review", () => {
  const rc = { title: "7 mistakes new YouTubers make", description: "Common beginner mistakes and how to avoid them.", niche: "youtube growth", language: "English" };
  it("rules: a number that is not in the title lowers the promise score", () => {
    const honest = estimateReview({ spec: spec({ hook: ["7 MISTAKES"] }) }, rc);
    const made = estimateReview({ spec: spec({ hook: ["99 MISTAKES"] }) }, rc);
    expect(made.promise).toBeLessThan(honest.promise);
    expect(made.notes.join(" ")).toMatch(/number/i);
  });
  it("rules: a garbled word lowers the spelling score", () => {
    expect(estimateReview({ spec: spec({ hook: ["MISSSTAKES NOW"] }) }, rc).spelling).toBeLessThan(estimateReview({ spec: spec({ hook: ["MISTAKES NOW"] }) }, rc).spelling);
  });
  it("uses the model's scores when it answers, and the rules when it does not", async () => {
    const item = { spec: spec(), angle: "warning" as const };
    const row = { slot: 0, attention: 9, curiosity: 8, emotion: 7, value: 6, audience: 5, topic: 4, differentiation: 3, motivation: 2, promise: 1, storytelling: 9, relevance: 8, spelling: 10, issues: ["Too plain.<b>x</b>"] };
    const modelled = await reviewVariants([item], rc, { llm: async () => ({ provider: "anthropic", data: { variants: [row] } }) as never });
    expect(modelled[0].by).toBe("model");
    expect(modelled[0].promise).toBe(1);
    expect(modelled[0].notes[0]).not.toMatch(/</);
    const rules = await reviewVariants([item], rc, { llm: async () => ({ provider: "builtin", data: null }) as never });
    expect(rules[0].by).toBe("rules");
    const broken = await reviewVariants([item], rc, { llm: async () => { throw new Error("down"); } });
    expect(broken[0].by).toBe("rules");
  });
  it("uses the brief fixtures", () => { expect(brief().title).toBeTruthy(); });
});
