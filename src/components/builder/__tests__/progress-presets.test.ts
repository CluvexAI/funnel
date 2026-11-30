// Progress bar presets (Progress Bars library).
import { describe, expect, it } from "vitest";
import { buildProgressPreset, progressBarStyle, PROGRESS_PRESETS } from "../progress-presets";
import { childrenOf, createSection, propsOf } from "../model";
import { dropCheck } from "../dnd";

describe("progress bar presets (Progress Bars)", () => {
  it("ships the six bar styles", () => {
    expect(PROGRESS_PRESETS.map((p) => p.name)).toEqual(["Pill", "Square", "Gradient", "Outline", "Striped", "Underline"]);
    const keys = new Set(PROGRESS_PRESETS.map((p) => p.key));
    expect(keys.size).toBe(PROGRESS_PRESETS.length);
  });

  it("styles each bar variant distinctly", () => {
    expect(progressBarStyle("pill").track).toMatchObject({ borderRadius: 999 });
    expect(progressBarStyle("square").track).toMatchObject({ borderRadius: 4 });
    expect(progressBarStyle("outline").track).toMatchObject({ border: "1px solid var(--accent)" });
    expect(String(progressBarStyle("striped").fill.background)).toContain("repeating-linear-gradient");
    expect(String(progressBarStyle("gradient").fill.background)).toContain("linear-gradient");
    expect(progressBarStyle("underline").fill.background).toBe("var(--accent)");
  });

  it("builds pre-styled progress bars", () => {
    const striped = buildProgressPreset("striped")!;
    expect(striped.type).toBe("progressBar");
    expect(propsOf(striped).variant).toBe("striped");
    expect(propsOf(striped).value).toBe(72);

    const underline = buildProgressPreset("underline")!;
    expect(propsOf(underline).height).toBe(6);
    expect(propsOf(underline).variant).toBe("underline");

    expect(buildProgressPreset("nope")).toBeNull();

    // Presets place like any element.
    const section = createSection(1);
    const column = childrenOf(childrenOf(section)[0])[0];
    expect(dropCheck([section], "progress:pill", column).ok).toBe(true);
  });
});
