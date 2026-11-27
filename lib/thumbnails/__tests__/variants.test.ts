import { describe, expect, it } from "vitest";
import { LAYOUTS } from "../presets";
import { cleanCount, planSlots } from "../variants";

const base = { preset: "creator" as const, hasFace: false, backgroundSource: "designed" as const, brandKit: false };

describe("slot planner", () => {
  it("makes exactly the number asked for (4, 6 or 8)", () => {
    for (const n of [4, 6, 8]) expect(planSlots({ ...base, count: n })).toHaveLength(n);
  });
  it("never repeats the same angle and layout, and shows at least 3 layouts from 4 variants up", () => {
    for (const preset of ["creator", "tutorial", "business", "podcast", "gaming", "minimal"] as const) {
      for (const hasFace of [false, true]) {
        for (const count of [4, 6, 8]) {
          const slots = planSlots({ ...base, preset, hasFace, count, seed: 11 });
          expect(new Set(slots.map((s) => `${s.angle}|${s.layout}`)).size).toBe(count);
          expect(new Set(slots.map((s) => s.layout)).size, `${preset} face=${hasFace} n=${count}`).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });
  it("skips layouts that need a face when there is no face photo", () => {
    const slots = planSlots({ ...base, preset: "podcast", count: 8, seed: 5 });
    expect(slots.every((s) => !LAYOUTS[s.layout].needsFace)).toBe(true);
    expect(planSlots({ ...base, preset: "podcast", hasFace: true, count: 8, seed: 5 }).some((s) => LAYOUTS[s.layout].needsFace)).toBe(true);
  });
  it("uses the hero-object layout only when there is a picture to point at", () => {
    const layouts = (backgroundSource: "designed" | "upload" | "ai") => planSlots({ ...base, preset: "tutorial", backgroundSource, count: 8, seed: 3 }).map((s) => s.layout);
    expect(layouts("designed")).not.toContain("object-hero");
    expect(layouts("upload")).toContain("object-hero");
    expect(layouts("ai")).toContain("object-hero");
  });
  it("is the same for the same seed and different for another", () => {
    const a = planSlots({ ...base, count: 6, seed: 4 });
    expect(planSlots({ ...base, count: 6, seed: 4 })).toEqual(a);
    expect(planSlots({ ...base, count: 6, seed: 99 })).not.toEqual(a);
  });
  it("uses the brand palette only when the brand kit is on", () => {
    expect(planSlots({ ...base, count: 8, seed: 2 }).some((s) => s.palette === "brand")).toBe(false);
    expect(planSlots({ ...base, count: 8, seed: 2, brandKit: true }).some((s) => s.palette === "brand")).toBe(true);
  });
  it("only accepts 4, 6 or 8 as a count from the browser", () => {
    expect(cleanCount(4)).toBe(4);
    expect(cleanCount("8")).toBe(8);
    expect(cleanCount(99)).toBe(6);
    expect(cleanCount(undefined)).toBe(6);
  });
});
