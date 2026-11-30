import { describe, expect, it } from "vitest";
import { scoreSpec } from "../score";
import { spec } from "./fixtures";

const level = (s: ReturnType<typeof scoreSpec>, id: string) => s.checks.find((c) => c.id === id)?.level ?? "ok";

describe("variant score", () => {
  it("gives a clean thumbnail a high score and no tips", () => {
    const s = scoreSpec(spec({ hook: ["STOP DOING", "THIS"] }), { title: "Something else entirely" });
    expect(s.total).toBeGreaterThanOrEqual(90);
    expect(s.checks).toEqual([]);
  });
  it("word count: fine at 5, warns at 6 to 7, fails from 8", () => {
    expect(level(scoreSpec(spec({ hook: ["ONE TWO", "THREE FOUR", "FIVE"] })), "words")).toBe("ok");
    expect(level(scoreSpec(spec({ hook: ["ONE TWO", "THREE FOUR", "FIVE SIX"] })), "words")).toBe("warn");
    expect(level(scoreSpec(spec({ hook: ["ONE TWO THREE", "FOUR FIVE SIX", "SEVEN EIGHT"] })), "words")).toBe("fail");
  });
  it("legibility: warns when the text is small", () => {
    const small = scoreSpec(spec({ hook: ["EXTRAORDINARILY LONG WORDS HERE", "AND EVEN MORE WORDS HERE OK"] }));
    expect(["warn", "fail"]).toContain(level(small, "legible"));
    expect(level(scoreSpec(spec({ hook: ["STOP"] })), "legible")).toBe("ok");
  });
  it("contrast: flags text that is close to the background, and counts a strong outline", () => {
    const base = spec();
    const weak = spec({ palette: { ...base.palette, text: "#222222", bg1: "#1A1A1A", stroke: "#222222" } });
    expect(["warn", "fail"]).toContain(level(scoreSpec(weak), "contrast"));
    const saved = spec({ palette: { ...base.palette, text: "#FFFFFF", bg1: "#EEEEEE", stroke: "#000000" } });
    expect(level(scoreSpec(saved), "contrast")).toBe("ok");
  });
  it("safe zone: warns about a badge under the duration label", () => {
    const s = spec({ badges: [{ kind: "number", text: "5", x: 0.93, y: 0.93, scale: 1 }] });
    expect(level(scoreSpec(s), "safe-zone")).toBe("warn");
    expect(level(scoreSpec(spec({ badges: [{ kind: "number", text: "5", x: 0.2, y: 0.5, scale: 1 }] })), "safe-zone")).toBe("ok");
  });
  it("repeat: warns when the words are the start of the title", () => {
    expect(level(scoreSpec(spec({ hook: ["STOP DOING", "THIS"] }), { title: "Stop doing this today" }), "repeat")).toBe("warn");
    expect(level(scoreSpec(spec({ hook: ["STOP DOING", "THIS"] }), { title: "Grow faster" }), "repeat")).toBe("ok");
  });
  it("clutter: warns above three elements", () => {
    const b = { kind: "label" as const, text: "NEW", x: 0.2, y: 0.2, scale: 1 };
    expect(level(scoreSpec(spec({ badges: [b, b, b] })), "clutter")).toBe("warn");
    expect(level(scoreSpec(spec({ badges: [b] })), "clutter")).toBe("ok");
  });
  it("never goes below 0 and orders better designs above worse ones", () => {
    const bad = scoreSpec(spec({ hook: ["ONE TWO THREE", "FOUR FIVE SIX", "SEVEN EIGHT"], badges: [{ kind: "label", text: "A", x: 0.95, y: 0.95, scale: 1 }, { kind: "label", text: "B", x: 0.5, y: 0.5, scale: 1 }, { kind: "label", text: "C", x: 0.5, y: 0.6, scale: 1 }] }));
    expect(bad.total).toBeGreaterThanOrEqual(0);
    expect(bad.total).toBeLessThan(scoreSpec(spec()).total);
  });
});
