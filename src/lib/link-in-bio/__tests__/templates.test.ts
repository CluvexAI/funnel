import { describe, expect, it } from "vitest";
import {
  DEFAULT_TEMPLATE, LEGACY_THEME_TEMPLATE, LOGO_DEFAULT, TEMPLATES, TEMPLATE_COUNT, buttonPairs, clampLogoSize, contrast, hasTemplate, isHex, luminance, mix, overlayLayer, readableOn, resolveStyle, safeAccent, templateByKey,
  type Overlay,
} from "../templates";

// Every template name read from the reference screenshots.
const SCREENSHOT_NAMES = [
  "Electric", "Clean", "Forest", "Candy", "Paper", "Rainbow", "Kraft", "Aurora", "Midnight", "Onyx", "Carbon", "Emerald", "Sunset", "Peach", "Linen", "Snow", "Sky", "Mint", "Bubblegum", "Grape", "Neon", "Retro",
  "Lime", "Mono", "Cosmic", "Festive", "Rainy Night", "Black Gold", "Pastel Sky", "Warm Cream", "Y2K", "Tropical Sunset", "Cyber Street", "Botanical", "Emerald Ink", "Sunrise", "Tangerine", "Matcha", "Lavender", "Crimson", "Honey", "Glacier", "Wine", "Citrus",
  "Abyss", "Graphite", "Sapphire", "Plum", "Espresso", "Cobalt", "Magenta", "Lagoon", "Obsidian", "Nebula", "Ember", "Arctic", "Jade", "Ruby", "Velvet", "Noir", "Moss", "Cocoa", "Magma", "Starlight", "Pulse", "Royal", "Steel", "Indigo",
  "Blush", "Sage", "Cloud", "Butter", "Platinum", "Chrome", "Horizon", "Tide", "Dusk", "Dawn", "Quartz", "Ivory", "Marble", "Terra", "Blossom", "Lilac", "Aqua", "Sunbeam", "Neon Pink", "Mint Cream", "Peachy",
  "Flux", "Circuit", "Hologram", "Vaporwave", "Prism", "Obsidian Flux", "Iridescent", "Laser", "Solarpunk", "Arctic Aurora", "Starfield",
  "Jaipur", "Marigold", "Peacock", "Rangoli", "Bagru", "Terracotta", "Henna", "Khadi", "Jute", "Indigo Loom", "Sepia", "Heirloom", "Postcard", "Udaipur", "Jodhpur", "Bandhani", "Saffron", "Kalamkari", "Ikat", "Pashmina",
  "Brass", "Parchment", "Typewriter", "Gramophone", "Botanical Print", "Denim", "Oat", "Clay",
  "Fern", "Flamingo", "Seafoam", "Amethyst", "Topaz", "Turquoise", "Mono Soft", "Inkwell", "Champagne", "Velvet Noir", "Coral Reef", "Meadow", "Twilight", "Marmalade", "Mocha", "Porcelain",
];

describe("the template set", () => {
  it("has exactly 150 templates, with unique keys and names", () => {
    expect(TEMPLATE_COUNT).toBe(150);
    expect(TEMPLATES).toHaveLength(150);
    expect(new Set(TEMPLATES.map((t) => t.key)).size).toBe(150);
    expect(new Set(TEMPLATES.map((t) => t.name.toLowerCase())).size).toBe(150);
  });

  it("includes every name seen in the screenshots", () => {
    const have = new Set(TEMPLATES.map((t) => t.name));
    expect(SCREENSHOT_NAMES.filter((n) => !have.has(n))).toEqual([]);
  });

  it("starts from Kraft, and the old four themes map to templates that exist", () => {
    expect(DEFAULT_TEMPLATE).toBe("kraft");
    expect(templateByKey("kraft").name).toBe("Kraft");
    expect(templateByKey("no-such-template").key).toBe("kraft");
    for (const [theme, key] of Object.entries(LEGACY_THEME_TEMPLATE)) expect(hasTemplate(key), theme).toBe(true);
    expect(Object.keys(LEGACY_THEME_TEMPLATE).sort()).toEqual(["light", "midnight", "ocean", "sunset"]);
  });

  it("builds backgrounds and patterns from our own gradients and inline SVG only: no external URLs, nothing a user typed", () => {
    for (const t of TEMPLATES) {
      expect(t.bg, t.name).not.toMatch(/url\(\s*["']?https?:/i);
      expect(t.bg, t.name).not.toMatch(/javascript:|expression\(|@import/i);
      expect(t.bgColors.every(isHex), t.name).toBe(true);
      for (const c of Object.values(t.palette)) expect(isHex(c), `${t.name} ${c}`).toBe(true);
      const o = resolveStyle(t).overlay;
      if (o) {
        expect(o.image, t.name).not.toMatch(/https?:\/\//);
        expect(o.image.startsWith("url(\"data:image/svg+xml,") || /gradient\(/.test(o.image), t.name).toBe(true);
      }
    }
  });

  it("keeps the page text readable (4.5:1) on every colour of every background", () => {
    const bad: string[] = [];
    for (const t of TEMPLATES) for (const c of t.bgColors) if (contrast(t.palette.text, c) < 4.5) bad.push(`${t.name} text ${t.palette.text} on ${c}: ${contrast(t.palette.text, c).toFixed(2)}`);
    expect(bad).toEqual([]);
  });

  it("keeps every button readable (4.5:1), with the template's own accent and with other accents", () => {
    const bad: string[] = [];
    for (const t of TEMPLATES) {
      for (const accent of ["", "#ffffff", "#000000", "#facc15", "#7c3aed", "#ef4444", "#808080"]) {
        for (const [fg, bg] of buttonPairs(t, accent)) if (contrast(fg, bg) < 4.5) bad.push(`${t.name} [${accent || "default"}] ${fg} on ${bg}: ${contrast(fg, bg).toFixed(2)}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("covers every overlay and every button style, avatar shape and font", () => {
    const overlays = new Set(TEMPLATES.map((t) => t.overlay));
    for (const o of ["dots", "grid", "rays", "mandala", "weave", "diamonds", "stripes", "waves", "stars", "rings", "checks", "lines", ""] as Overlay[]) expect(overlays.has(o), o).toBe(true);
    expect(new Set(TEMPLATES.map((t) => t.button.style))).toEqual(new Set(["fill", "outline", "glass", "soft"]));
    expect(new Set(TEMPLATES.map((t) => t.avatar))).toEqual(new Set(["circle", "squircle"]));
    expect(new Set(TEMPLATES.map((t) => t.font))).toEqual(new Set(["sans", "serif", "mono"]));
    expect(new Set(TEMPLATES.map((t) => t.family)).size).toBeGreaterThanOrEqual(7);
  });
});

describe("colour helpers", () => {
  it("readableOn picks black on light and white on dark colours, and always reaches 4.5:1", () => {
    expect(readableOn("#ffffff")).toBe("#040406");
    expect(readableOn("#000000")).toBe("#ffffff");
    expect(readableOn("#facc15")).toBe("#040406");
    expect(readableOn("#4c1d95")).toBe("#ffffff");
    for (let i = 0; i <= 255; i += 5) for (const [r, g, b] of [[i, 0, 0], [0, i, 0], [0, 0, i], [i, i, i], [i, 255 - i, 128]]) {
      const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
      expect(contrast(hex, readableOn(hex)), hex).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("contrast and mix behave", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(contrast("#777777", "#777777")).toBeCloseTo(1, 5);
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(luminance("#ffffff")).toBeCloseTo(1, 3);
  });

  it("safeAccent keeps #rrggbb only, and clampLogoSize stays 64 to 160 (default 112)", () => {
    expect(safeAccent("#A78BFA")).toBe("#a78bfa");
    for (const bad of ["red", "#fff", "#12345g", "javascript:alert(1)", "url(x)", "#ff0000; background:url(x)", 5, null, undefined, ""]) expect(safeAccent(bad), String(bad)).toBe("");
    expect(clampLogoSize(10)).toBe(64);
    expect(clampLogoSize(999)).toBe(160);
    expect(clampLogoSize("96")).toBe(96);
    expect(clampLogoSize("abc")).toBe(LOGO_DEFAULT);
    expect(clampLogoSize(undefined)).toBe(112);
  });

  it("an accent override changes the accent but never lets anything but a hex colour into the style", () => {
    const t = templateByKey("kraft");
    expect(resolveStyle(t, "#ff0000").accent).toBe("#ff0000");
    expect(resolveStyle(t, "red; x:y").accent).toBe(t.palette.accent);
    expect(resolveStyle(templateByKey("electric"), "#000000").onAccent).toBe("#ffffff");
  });

  it("overlay layers are patterns we wrote", () => {
    for (const o of ["dots", "grid", "diamonds", "stars", "weave", "checks", "waves", "mandala"] as Overlay[]) {
      const l = overlayLayer(o, "#ffffff", 0.2)!;
      expect(l.image.startsWith('url("data:image/svg+xml,'), o).toBe(true);
    }
    expect(overlayLayer("", "#fff", 0.2)).toBeNull();
  });
});
