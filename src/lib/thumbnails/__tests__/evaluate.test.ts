import { describe, expect, it } from "vitest";
import { checkOne, evaluateVariants, improveSpec, recheckVariant, type EvalDeps } from "../evaluate";
import { evaluateQuality, type QualityCtx } from "../quality";
import type { Review } from "../review";
import type { ThumbnailVariant } from "../types";
import { brief, spec } from "./fixtures";

const rev: Review = { attention: 8, curiosity: 8, emotion: 8, value: 8, audience: 8, topic: 8, differentiation: 8, motivation: 8, promise: 9, storytelling: 8, relevance: 8, spelling: 10, by: "rules", notes: [] };
const ctx: QualityCtx = { title: "T", description: "", niche: "", preset: "creator", brandKit: false, brandPrimary: "", brandLogo: "" };

async function jpeg(colour: string): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  return sharp({ create: { width: 1280, height: 720, channels: 3, background: colour } }).jpeg().toBuffer();
}
const deps = (render: EvalDeps["render"]): EvalDeps => ({ render, review: async (items) => items.map(() => rev) });
const variant = (): ThumbnailVariant => ({ id: "var_1", spec: spec(), angle: "warning", origin: "rules", note: "", reason: "", score: { total: 100, checks: [] }, favourite: false, createdAt: 1 });

describe("automatic fixes", () => {
  it("makes small, weak text larger and adds an outline", () => {
    const base = spec();
    const weak = spec({ palette: { ...base.palette, text: "#222222", bg1: "#1A1A1A", stroke: "#222222" }, text: { ...base.text, strokeWidth: 0, scale: 1 } });
    const q = evaluateQuality(weak, ctx, null, rev);
    const { spec: fixed, fixes } = improveSpec(weak, q);
    expect(fixes.length).toBeGreaterThan(0);
    expect(fixed.text.strokeWidth).toBeGreaterThanOrEqual(8);
    expect(fixed.palette.text).toBe("#FFFFFF");
    expect(weak.text.strokeWidth).toBe(0); // the original is not changed
  });
  it("does nothing to a design that has nothing to fix", () => {
    const q = evaluateQuality(spec(), ctx, null, rev);
    q.defects.length = 0;
    expect(improveSpec(spec(), q).fixes).toEqual([]);
  });
});

describe("evaluating variants", () => {
  it("scores a variant from the rendered picture", async () => {
    const out = await evaluateVariants([variant()], brief(), deps(async () => jpeg("#202020")));
    expect(out[0].quality?.measured).toBe(true);
    expect(out[0].score.total).toBe(out[0].quality?.total);
  });
  it("still scores a variant that cannot be rendered, and says it was not measured", async () => {
    const out = await evaluateVariants([variant()], brief(), deps(async () => null));
    expect(out[0].quality?.measured).toBe(false);
    expect(out[0].quality?.total).toBeGreaterThan(0);
  });
  it("falls back to the rules when the review fails", async () => {
    const out = await evaluateVariants([variant()], brief(), { render: async () => null, review: async () => { throw new Error("boom"); } });
    expect(out[0].quality?.reviewedBy).toBe("rules");
  });
  it("keeps the variant as it was when the check itself fails", async () => {
    const v = variant();
    const out = await evaluateVariants([v], brief(), { render: async () => { throw new Error("boom"); }, review: async (items) => items.map(() => rev) });
    expect(out[0].quality?.measured).toBe(false);
  });
  it("never lowers a score by fixing, and records what it changed", async () => {
    const base = spec();
    const weak = spec({ palette: { ...base.palette, text: "#222222", bg1: "#1A1A1A", stroke: "#222222" }, text: { ...base.text, strokeWidth: 0, scale: 1 } });
    const before = evaluateQuality(weak, ctx, null, rev);
    const c = await checkOne(weak, brief(), rev, undefined, deps(async () => null), true);
    expect(c.quality.total).toBeGreaterThanOrEqual(before.total);
    if (c.quality.total > before.total) expect(c.quality.autoFixes.length).toBeGreaterThan(0);
  });
  it("does not fix when told not to (a design the user edited)", async () => {
    const base = spec();
    const weak = spec({ palette: { ...base.palette, text: "#222222", bg1: "#1A1A1A", stroke: "#222222" } });
    const c = await checkOne(weak, brief(), rev, undefined, deps(async () => null), false);
    expect(c.spec).toEqual(weak);
    expect(c.quality.autoFixes).toEqual([]);
  });
  it("a re-check keeps the earlier total in the history", async () => {
    const first = (await evaluateVariants([variant()], brief(), deps(async () => null)))[0];
    const again = await recheckVariant(first, brief(), deps(async () => null));
    expect(again.quality?.history).toEqual([first.quality?.total]);
  });
});
