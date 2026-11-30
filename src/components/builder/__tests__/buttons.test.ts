// Button style presets (Buttons library).
import { describe, expect, it } from "vitest";
import { buildButtonPreset, BUTTON_PRESETS } from "../buttons";
import { childrenOf, createSection, propsOf } from "../model";
import { dropCheck } from "../dnd";

describe("button presets (Buttons library)", () => {
  it("ships distinct, named style presets", () => {
    const keys = new Set(BUTTON_PRESETS.map((p) => p.key));
    expect(keys.size).toBe(BUTTON_PRESETS.length);
    expect(BUTTON_PRESETS.length).toBeGreaterThanOrEqual(6);
    for (const preset of BUTTON_PRESETS) {
      expect(preset.name, preset.key).toBeTruthy();
      expect(Object.keys(preset.styles).length, preset.key).toBeGreaterThan(0);
    }
  });

  it("builds pre-styled button elements", () => {
    for (const preset of BUTTON_PRESETS) {
      const node = buildButtonPreset(preset.key)!;
      expect(node.type).toBe("button");
      expect(propsOf(node).label).toBe("Button");
      expect(node.styles.desktop).toEqual(preset.styles);
    }
    expect(buildButtonPreset("nope")).toBeNull();
  });

  it("places preset buttons like any element", () => {
    const section = createSection(1);
    const column = childrenOf(childrenOf(section)[0])[0];
    expect(dropCheck([section], "button:pill", column).ok).toBe(true);
    // Element drops at page level auto-wrap in a section.
    expect(dropCheck([section], "button:pill", null)).toEqual({ ok: true, wrap: "section" });
  });
});
