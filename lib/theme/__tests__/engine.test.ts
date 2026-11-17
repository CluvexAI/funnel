// The theme engine: every scheme and accent pair must meet the readability rules, and the CSS must be well-formed.
import { describe, expect, it } from "vitest";
import { ACCENT_PRESETS, SCHEMES, DEFAULT_ACCENT } from "../schemes";
import { buildTheme, contrast, fitAccent, safeHex, themeCss, textOnAccent } from "../engine";

describe("contrast maths", () => {
  it("matches the WCAG reference values", () => {
    expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21, 0);
    expect(contrast("#777777", "#FFFFFF")).toBeCloseTo(4.48, 1);
  });
  it("accepts only #RRGGBB", () => {
    expect(safeHex("#ec4899")).toBe("#EC4899");
    for (const bad of ["red", "#fff", "javascript:1", 7, undefined]) expect(safeHex(bad)).toBe("");
  });
});

describe("every scheme x accent pair is readable", () => {
  for (const s of SCHEMES) {
    for (const a of [...ACCENT_PRESETS.map((p) => p.hex), DEFAULT_ACCENT, "#FFFF00", "#000000", "#FFFFFF"]) {
      it(`${s.id} with ${a}`, () => {
        const b = buildTheme(s, a, "normal");
        const failed = b.report.filter((r) => !r.pass).map((r) => `${r.name} ${r.ratio.toFixed(2)}`);
        expect(failed).toEqual([]);
      });
    }
  }
});

describe("accent fitting", () => {
  it("swaps a near-black accent for a light grey on a dark page", () => {
    expect(fitAccent("#111114", SCHEMES[0]).accent).toBe("#E4E4EA");
  });
  it("keeps the default pink on Midnight untouched", () => {
    expect(fitAccent("#EC4899", SCHEMES[0]).adjusted).toBe(false);
  });
  it("picks a readable label for light accents", () => {
    expect(textOnAccent("#FFFF00")).toBe("#0A0A0F");
  });
});

describe("css output", () => {
  it("fixed mode is one rule; follow-system adds the light rules", () => {
    const base = { accent: "#EC4899", aurora: "off" as const, dark: SCHEMES[0], light: SCHEMES[7], scheme: SCHEMES[0] };
    expect(themeCss({ ...base, mode: "fixed" }).css.split("\n")).toHaveLength(1);
    expect(themeCss({ ...base, mode: "system" }).css).toContain("prefers-color-scheme: light");
  });
});
