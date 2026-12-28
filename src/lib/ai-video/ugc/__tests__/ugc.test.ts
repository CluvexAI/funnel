import { describe, expect, it } from "vitest";
import { cleanBrief, cleanOptions } from "../brief";
import { captionChunks, srtOf, srtTime } from "../compose";
import { builtinScripts, reviewScript } from "../script";
import { creatorPicturePrompt, estimateUgc, planUgc, scriptShape } from "../plan";
import { getTemplate, recipeFor, UGC_TEMPLATES } from "../templates";

const brief = cleanBrief({ product: "Glow Serum", offer: "A vitamin C face serum for dull skin", benefits: ["Brightens skin", "Lightweight feel"], cta: "Shop now", brandColor: "#112233" });
if (!brief.ok) throw new Error(brief.error);
const B = brief.value;

describe("brief and options", () => {
  it("asks for what is missing", () => {
    expect(cleanBrief({}).ok).toBe(false);
    expect(cleanBrief({ product: "Serum", offer: "A face serum for skin", benefits: [], cta: "Buy" }).ok).toBe(false);
    expect(cleanBrief({ product: "Serum", offer: "A face serum for skin", benefits: ["Soft"], cta: "" }).ok).toBe(false);
  });
  it("keeps a safe colour and falls back otherwise", () => {
    expect(B.brandColor).toBe("#112233");
    const c = cleanBrief({ product: "Serum", offer: "A face serum for skin", benefits: ["Soft"], cta: "Buy it", brandColor: "red;}" });
    expect(c.ok && c.value.brandColor).toBe("#111827");
  });
  it("only accepts listed voices, lengths and styles", () => {
    expect(cleanOptions({ template: "nope" }, []).ok).toBe(false);
    expect(cleanOptions({ template: "testimonial", voice: "other" }, ["a"]).ok).toBe(false);
    const o = cleanOptions({ template: "testimonial", seconds: 99, voice: "a" }, ["a"]);
    expect(o.ok && o.value.seconds).toBe(30);
    expect(o.ok && o.value.aiTag).toBe(true);
  });
});

describe("plan", () => {
  for (const t of UGC_TEMPLATES) {
    for (const seconds of [15, 30, 45, 60]) {
      it(`${t.key} at ${seconds}s plans a spoken hook, a call to action and an end card`, () => {
        const shape = scriptShape(t, seconds);
        const script = { hook: "Wait, look at this", lines: Array.from({ length: shape.bodyLines }, () => "It brightens skin"), cta: "Shop now" };
        const p = planUgc(B, script, t.key, seconds, true);
        expect(p.ok).toBe(true);
        if (!p.ok) return;
        const kinds = p.plan.scenes.map((s) => s.kind);
        expect(p.plan.scenes.some((x) => x.role === "hook" && x.kind === "talk")).toBe(true);
        expect(kinds[kinds.length - 1]).toBe("cta");
        expect(p.plan.scenes.filter((s) => s.kind === "talk").length).toBeGreaterThanOrEqual(2);
        expect(recipeFor(t, seconds).length).toBe(p.plan.scenes.length);
      });
    }
  }
  it("refuses a script with too few lines or a line too long for its clip", () => {
    const t = getTemplate("testimonial")!;
    const shape = scriptShape(t, 30);
    expect(planUgc(B, { hook: "Hi there", lines: [], cta: "Shop now" }, "testimonial", 30, false).ok).toBe(shape.bodyLines === 0);
    const long = Array.from({ length: 60 }, () => "word").join(" ");
    expect(planUgc(B, { hook: long, lines: Array.from({ length: shape.bodyLines }, () => "Fine line"), cta: "Shop now" }, "testimonial", 30, false).ok).toBe(false);
  });
  it("uses the scene look for product shots when no product photo was added", () => {
    const shape = scriptShape(getTemplate("unboxing")!, 30);
    const p = planUgc(B, { hook: "Look what came", lines: Array.from({ length: shape.bodyLines }, () => "So soft"), cta: "Shop now" }, "unboxing", 30, false);
    expect(p.ok && p.plan.productInHand).toBe(false);
    expect(p.ok && p.plan.scenes.every((s) => s.from !== "product")).toBe(true);
  });
  it("prices talk and b-roll clips, not the end card, and counts only what is left", () => {
    const prices = { image: 4, clip: 10, voiced: 14 };
    const scenes = [{ kind: "talk", status: "done" }, { kind: "talk" }, { kind: "broll" }, { kind: "cta" }];
    expect(estimateUgc(scenes, { voiced: false, needPicture: true, prices })).toBe(4 + 30);
    expect(estimateUgc(scenes, { voiced: true, needPicture: true, prices })).toBe(4 + 14 + 14 + 10);
    expect(estimateUgc(scenes, { voiced: false, needPicture: false, prices, onlyRemaining: true })).toBe(20);
  });
  it("has the creator hold the product only when asked", () => {
    expect(creatorPicturePrompt({ productInHand: true, product: "Glow Serum" })).toContain("Glow Serum");
    expect(creatorPicturePrompt({ productInHand: false, product: "Glow Serum" })).not.toContain("Glow Serum");
  });
});

describe("script", () => {
  it("writes variants from the brief only, and they pass their own review", () => {
    const vs = builtinScripts(B, { template: "testimonial", seconds: 30 });
    expect(vs.length).toBe(3);
    for (const v of vs) expect(reviewScript(v, B, { template: "testimonial", seconds: 30 }).issues.filter((i) => i.severity === "fix")).toEqual([]);
  });
  it("flags numbers and claims the brief never made", () => {
    const r = reviewScript({ hook: "Clinically proven, 87% saw results", lines: ["It brightens skin"], cta: "Shop now" }, B, { template: "testimonial", seconds: 30 });
    expect(r.issues.some((i) => i.severity === "fix")).toBe(true);
    expect(r.score).toBeLessThan(100);
  });
});

describe("captions", () => {
  it("cuts a line into timed chunks inside the clip", () => {
    const c = captionChunks("one two three four five six seven eight nine", 6);
    expect(c.length).toBeGreaterThan(1);
    expect(c[0].start).toBeGreaterThan(0);
    expect(c[c.length - 1].end).toBeLessThanOrEqual(6);
    for (let i = 1; i < c.length; i++) expect(c[i].start).toBeCloseTo(c[i - 1].end, 5);
    expect(captionChunks("", 5)).toEqual([]);
  });
  it("writes SRT times and cues", () => {
    expect(srtTime(61.5)).toBe("00:01:01,500");
    expect(srtOf([{ text: "Hi there", start: 0.5, end: 1.5 }])).toBe("1\n00:00:00,500 --> 00:00:01,500\nHi there\n");
  });
});
