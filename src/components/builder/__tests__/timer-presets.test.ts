// Countdown timer presets (Countdown Timers library).
import { describe, expect, it } from "vitest";
import { buildTimerPreset, TIMER_PRESETS, timerBoxStyle } from "../timer-presets";
import { childrenOf, createSection, propsOf } from "../model";
import { dropCheck } from "../dnd";

describe("timer presets (Countdown Timers)", () => {
  it("ships the four countdown styles plus minute and day timers", () => {
    expect(TIMER_PRESETS.map((p) => p.name)).toEqual([
      "Countdown · Boxes",
      "Countdown · Solid",
      "Countdown · Outline",
      "Countdown · Minimal",
      "Minute Timer",
      "Day Timer",
    ]);
    const keys = new Set(TIMER_PRESETS.map((p) => p.key));
    expect(keys.size).toBe(TIMER_PRESETS.length);
  });

  it("styles each timer variant distinctly", () => {
    expect(timerBoxStyle("solid").background).toBe("var(--accent)");
    expect(timerBoxStyle("outline").border).toBe("1px solid var(--accent)");
    expect(timerBoxStyle("minimal")).toMatchObject({ border: "none", background: "transparent" });
    expect(String(timerBoxStyle("boxes").background)).toContain("linear-gradient");
  });

  it("builds pre-styled timer elements", () => {
    const solid = buildTimerPreset("solid")!;
    expect(solid.type).toBe("countdown");
    expect(propsOf(solid).variant).toBe("solid");

    const minute = buildTimerPreset("minute")!;
    expect(minute.type).toBe("minuteTimer");
    expect(propsOf(minute).minutes).toBe(5);

    const day = buildTimerPreset("day")!;
    expect(day.type).toBe("dayTimer");
    expect(propsOf(day).days).toBe(2);

    expect(buildTimerPreset("nope")).toBeNull();

    // Presets place like any element.
    const section = createSection(1);
    const column = childrenOf(childrenOf(section)[0])[0];
    expect(dropCheck([section], "timer:outline", column).ok).toBe(true);
  });
});
