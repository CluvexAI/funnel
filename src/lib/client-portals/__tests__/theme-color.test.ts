import { describe, expect, it } from "vitest";
import { luminance, parseHex, readableOn, shade, shopAccentVars } from "../theme-color";

describe("shop accent variables", () => {
  it("re-skins the shared accent from the store's own colour", () => {
    const v = shopAccentVars("#7C3AED");
    expect(v["--accent"]).toBe("#7c3aed");
    expect(v["--accent-glow"]).toBe("rgba(124, 58, 237, 0.4)");
    expect(v["--shadow-button"]).toBe("0 4px 20px rgba(124, 58, 237, 0.4)");
    expect(v["--border-accent"]).toBe("rgba(124, 58, 237, 0.25)");
    expect(v["--border-focus"]).toBe("rgba(124, 58, 237, 0.6)");
    // light variant is lighter, dark variant is darker — the gradient stays inside the theme's hue
    const rgb = (hex: string) => parseHex(hex)!;
    expect(luminance(rgb(v["--accent-light"]))).toBeGreaterThan(luminance(rgb(v["--accent"])));
    expect(luminance(rgb(v["--accent-dark"]))).toBeLessThan(luminance(rgb(v["--accent"])));
  });

  it("picks readable button text: white on dark themes, dark on light ones", () => {
    expect(shopAccentVars("#7C3AED")["--accent-text"]).toBe("#ffffff"); // violet
    expect(shopAccentVars("#F97316")["--accent-text"]).toBe("#ffffff"); // orange: white, like the shop's badges
    expect(shopAccentVars("#EC4899")["--accent-text"]).toBe("#ffffff"); // pink
    expect(shopAccentVars("#EAB308")["--accent-text"]).toBe("#111827"); // yellow
    expect(shopAccentVars("#FFFFFF")["--accent-text"]).toBe("#111827");
    expect(shopAccentVars("#111114")["--accent-text"]).toBe("#ffffff");
    expect(readableOn([0, 0, 0])).toBe("#ffffff");
  });

  it("ignores anything that isn't a #RRGGBB colour, so the app default applies", () => {
    for (const bad of ["", "red", "#fff", "rgb(1,2,3)", "url(x)", "#12345g", undefined, null]) expect(shopAccentVars(bad)).toEqual({});
  });

  it("shade mixes toward white / black and clamps", () => {
    expect(shade([100, 100, 100], 1)).toEqual([255, 255, 255]);
    expect(shade([100, 100, 100], -1)).toEqual([0, 0, 0]);
    expect(shade([100, 100, 100], 0)).toEqual([100, 100, 100]);
  });
});
