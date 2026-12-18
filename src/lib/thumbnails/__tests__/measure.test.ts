import { describe, expect, it } from "vitest";
import { realEvalDeps, evaluateVariants } from "../evaluate";
import { measurePixels } from "../measure";
import { renderBytes } from "../render";
import type { ThumbnailVariant } from "../types";
import { brief, spec } from "./fixtures";

describe("measuring a real render", () => {
  it("measures size, format, colour space and sharpness of the exported picture", async () => {
    const { bytes } = await renderBytes(spec({ hook: ["STOP DOING", "THIS"] }), "jpg");
    const px = await measurePixels(bytes);
    expect(px.width).toBe(1280);
    expect(px.height).toBe(720);
    expect(px.format).toBe("jpeg");
    expect(px.space).toBe("srgb");
    expect(px.bytes).toBeLessThanOrEqual(2 * 1024 * 1024);
    expect(px.sharpness).toBeGreaterThan(30);
    expect(px.lumaStd).toBeGreaterThan(10);
  }, 60_000);

  it("scores a real variant end to end with the real renderer", async () => {
    const v: ThumbnailVariant = { id: "var_1", spec: spec({ hook: ["STOP DOING", "THIS"] }), angle: "warning", origin: "rules", note: "", reason: "", score: { total: 0, checks: [] }, favourite: false, createdAt: 1 };
    const [out] = await evaluateVariants([v], brief(), { ...realEvalDeps, review: async (items) => items.map(() => ({ attention: 7, curiosity: 7, emotion: 7, value: 7, audience: 7, topic: 7, differentiation: 7, motivation: 7, promise: 8, storytelling: 6, relevance: 7, spelling: 10, by: "rules" as const, notes: [] })) });
    expect(out.quality?.measured).toBe(true);
    expect(out.quality?.total).toBeGreaterThan(60);
    expect(out.quality?.params.find((p) => p.id === "resolution")?.score).toBe(1);
  }, 90_000);
});
