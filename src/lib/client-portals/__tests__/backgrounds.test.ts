import { describe, expect, it } from "vitest";

import {
  CUSTOM_BACKGROUND_PREFIX,
  DEFAULT_SHOP_BACKGROUND,
  isLightColor,
  makeCustomBackground,
  resolveStoreBackground,
  STORE_BACKGROUNDS,
  TEMPLATE_BACKGROUND,
} from "../backgrounds";

describe("store backgrounds", () => {
  it("ships both dark and light presets", () => {
    expect(STORE_BACKGROUNDS.length).toBeGreaterThanOrEqual(12);
    expect(STORE_BACKGROUNDS.some((b) => b.mode === "dark")).toBe(true);
    expect(STORE_BACKGROUNDS.some((b) => b.mode === "light")).toBe(true);
    // Preset ids are unique and every preset paints something.
    const ids = STORE_BACKGROUNDS.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const b of STORE_BACKGROUNDS) {
      expect(b.css.length).toBeGreaterThan(0);
      expect(["dark", "light"]).toContain(b.mode);
    }
  });

  it("resolves a preset id to its css and mode", () => {
    const blush = STORE_BACKGROUNDS.find((b) => b.id === "blush")!;
    const resolved = resolveStoreBackground("blush");
    expect(resolved.css).toBe(blush.css);
    expect(resolved.mode).toBe("light");
  });

  it("falls back to the template default (dark) for 'template' and empty values", () => {
    for (const value of [TEMPLATE_BACKGROUND, "", null, undefined]) {
      const resolved = resolveStoreBackground(value);
      expect(resolved.css).toBe(DEFAULT_SHOP_BACKGROUND);
      expect(resolved.mode).toBe("dark");
    }
  });

  it("uses the provided fallback css for template default", () => {
    const resolved = resolveStoreBackground(TEMPLATE_BACKGROUND, "radial-gradient(red, black)");
    expect(resolved.css).toBe("radial-gradient(red, black)");
    expect(resolved.mode).toBe("dark");
  });

  it("resolves custom colors and detects light vs dark", () => {
    const light = resolveStoreBackground(makeCustomBackground("#FDE68A"));
    expect(light.css).toBe("#FDE68A");
    expect(light.mode).toBe("light");

    const dark = resolveStoreBackground(makeCustomBackground("#0F172A"));
    expect(dark.css).toBe("#0F172A");
    expect(dark.mode).toBe("dark");
  });

  it("normalizes custom hex without a leading hash", () => {
    expect(makeCustomBackground("7C3AED")).toBe(`${CUSTOM_BACKGROUND_PREFIX}#7C3AED`);
    expect(makeCustomBackground("#7C3AED")).toBe(`${CUSTOM_BACKGROUND_PREFIX}#7C3AED`);
  });

  it("never paints garbage for unknown legacy ids", () => {
    const resolved = resolveStoreBackground("some-retired-id");
    expect(resolved.css).toBe(DEFAULT_SHOP_BACKGROUND);
    expect(resolved.mode).toBe("dark");
  });
});

describe("isLightColor", () => {
  it("classifies obvious light and dark hex colors", () => {
    expect(isLightColor("#FFFFFF")).toBe(true);
    expect(isLightColor("#FDE68A")).toBe(true);
    expect(isLightColor("#0A0A0F")).toBe(false);
    expect(isLightColor("#000000")).toBe(false);
  });

  it("tolerates missing hash and mixed case, and rejects malformed input", () => {
    expect(isLightColor("FFFFFF")).toBe(true);
    expect(isLightColor("#ffffff")).toBe(true);
    expect(isLightColor("not-a-color")).toBe(false);
    expect(isLightColor("#FFF")).toBe(false); // 3-digit hex not supported
  });
});
