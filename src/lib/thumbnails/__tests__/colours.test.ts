import { describe, expect, it } from "vitest";
import { applyTheme, colourVariants, inTheme, MAX_COLOUR_VARIANTS } from "../colours";
import { COLOUR_THEMES, contrastRatio, themeByKey } from "../presets";
import { scoreSpec } from "../score";
import type { ThumbnailVariant } from "../types";
import { spec } from "./fixtures";

const variant = (over: Partial<ThumbnailVariant> = {}): ThumbnailVariant => ({ id: "v1", spec: spec(), angle: "warning", origin: "rules", note: "", reason: "", score: scoreSpec(spec()), favourite: true, exportUrl: "/api/uploads/old.jpg", createdAt: 1, ...over });
let n = 0;
const nextId = () => `new${++n}`;

describe("colour themes", () => {
  it("has unique keys and valid #rrggbb colours", () => {
    expect(new Set(COLOUR_THEMES.map((t) => t.key)).size).toBe(COLOUR_THEMES.length);
    expect(COLOUR_THEMES.length).toBeGreaterThanOrEqual(12);
    for (const t of COLOUR_THEMES) for (const c of Object.values(t.palette)) expect(c, t.key).toMatch(/^#[0-9A-Fa-f]{6}$/);
  });
  it("every theme keeps the words readable: text against the background, and text on its highlight box", () => {
    for (const t of COLOUR_THEMES) {
      expect(contrastRatio(t.palette.text, t.palette.bg1), `${t.key} text/bg`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.palette.accentText, t.palette.accent), `${t.key} highlight`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("every theme gives a clean score to a good design (no contrast tip)", () => {
    for (const t of COLOUR_THEMES) expect(scoreSpec(applyTheme(spec(), t.key)).checks.find((c) => c.id === "contrast"), t.key).toBeUndefined();
  });
});

describe("applying a colour theme", () => {
  it("changes only the colours: words, layout, pictures, badges and text settings stay", () => {
    const base = spec({ images: [{ src: "/api/uploads/a.png", x: 0.7, y: 0.4, w: 0.3, ar: 1.5, rotate: 5, shape: "rounded", border: true }], badges: [{ kind: "label", text: "NEW", x: 0.2, y: 0.2, scale: 1 }] });
    const r = applyTheme(base, "purple");
    expect(r.palette).toEqual(themeByKey("purple")!.palette);
    expect(r.theme).toBe("purple");
    const { palette: _p, theme: _t, ...rest } = r;
    const { palette: _bp, theme: _bt, ...baseRest } = base;
    void _p; void _t; void _bp; void _bt;
    expect(rest).toEqual(baseRest);
    expect(base.palette).not.toEqual(r.palette); // the original is not changed
  });
  it("leaves the design alone for an unknown theme", () => {
    const s = spec();
    expect(applyTheme(s, "nope")).toBe(s);
    expect(applyTheme(s, "__proto__")).toBe(s);
  });
  it("knows when a design is already in a theme", () => {
    const s = applyTheme(spec(), "green");
    expect(inTheme(s, "green")).toBe(true);
    expect(inTheme(s, "red")).toBe(false);
    expect(inTheme(s, "nope")).toBe(false);
  });
});

describe("colour variations of a thumbnail", () => {
  it("makes one new variant per theme, each different from the others and from the original", () => {
    const src = variant();
    const out = colourVariants(src, ["red", "green", "purple"], "My video", nextId, 100);
    expect(out).toHaveLength(3);
    expect(new Set(out.map((v) => v.id)).size).toBe(3);
    expect(new Set(out.map((v) => JSON.stringify(v.spec.palette))).size).toBe(3);
    for (const v of out) {
      expect(v.spec.hook).toEqual(src.spec.hook);
      expect(v.spec.layout).toBe(src.spec.layout);
      expect(v.favourite).toBe(false);
      expect(v.exportUrl).toBeUndefined();
      expect(v.note).toMatch(/^Colour variation: /);
      expect(v.score.total).toBeGreaterThan(0);
      expect(v.id).not.toBe(src.id);
    }
    expect(src.favourite).toBe(true); // the original is untouched
    expect(src.exportUrl).toBe("/api/uploads/old.jpg");
  });
  it("skips unknown themes, repeats, and the theme the design is already in", () => {
    const src = variant({ spec: applyTheme(spec(), "red") });
    const out = colourVariants(src, ["red", "red", "nope", "blue??", "teal", "teal"], "t", nextId);
    expect(out.map((v) => v.spec.theme)).toEqual(["teal"]);
    expect(colourVariants(src, [], "t", nextId)).toEqual([]);
  });
  it("never makes more than the cap in one go", () => {
    const keys = COLOUR_THEMES.map((t) => t.key);
    const out = colourVariants(variant({ spec: spec({ palette: { ...spec().palette, bg1: "#123456" } }) }), [...keys, ...keys], "t", nextId);
    expect(out.length).toBeLessThanOrEqual(MAX_COLOUR_VARIANTS);
    expect(out.length).toBe(Math.min(keys.length, MAX_COLOUR_VARIANTS));
  });
});
