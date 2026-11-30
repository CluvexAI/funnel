// Image size & shape presets (Images gallery).
import { describe, expect, it } from "vitest";
import { buildImagePreset, IMAGE_PRESETS } from "../image-presets";
import { childrenOf, createSection, propsOf } from "../model";
import { dropCheck } from "../dnd";

describe("image presets (sizes & shapes)", () => {
  it("ships distinct sizes and shapes", () => {
    const keys = new Set(IMAGE_PRESETS.map((p) => p.key));
    expect(keys.size).toBe(IMAGE_PRESETS.length);
    expect(IMAGE_PRESETS.length).toBeGreaterThanOrEqual(6);
    // Every preset declares a size and a shape (ratio + radius).
    for (const preset of IMAGE_PRESETS) {
      expect(preset.styles.width, preset.key).toBeTruthy();
      expect(preset.styles["--img-ratio"], preset.key).toBeTruthy();
      expect(preset.styles["--img-radius"], preset.key).toBeTruthy();
    }
    // Circles, squares and rounded shapes are all represented.
    expect(IMAGE_PRESETS.some((p) => p.styles["--img-radius"] === "50%")).toBe(true);
    expect(IMAGE_PRESETS.some((p) => p.styles["--img-radius"] === "0px")).toBe(true);
    expect(IMAGE_PRESETS.some((p) => (p.styles["--img-radius"] ?? "").includes("px"))).toBe(true);
  });

  it("builds pre-sized, pre-shaped image elements", () => {
    const circle = buildImagePreset("circle-small")!;
    expect(circle.type).toBe("image");
    expect(circle.name).toContain("Circle");
    expect(circle.styles.desktop).toEqual(IMAGE_PRESETS.find((p) => p.key === "circle-small")!.styles);
    expect(propsOf(circle).alt).toBeTruthy();

    const banner = buildImagePreset("banner")!;
    expect(banner.styles.desktop?.width).toBe("100%");
    expect(buildImagePreset("nope")).toBeNull();

    // Presets place like any element.
    const section = createSection(1);
    const column = childrenOf(childrenOf(section)[0])[0];
    expect(dropCheck([section], "image:rounded-medium", column).ok).toBe(true);
  });
});
