// The offer page look: defaults, cleaning, template fallback, the contrast guard and the CSS variables the sections read. Pure.
import { describe, expect, it } from "vitest";
import { OFFER_TEMPLATES, bandStyle, cardStyle, cleanOfferDesign, defaultDesign, offerCssVars, onColor, resolveOfferTemplate, tintCss } from "../design";

describe("cleaning the design", () => {
  it("keeps good values and replaces bad ones with the defaults", () => {
    const d = defaultDesign();
    expect(cleanOfferDesign(null)).toEqual(d);
    const c = cleanOfferDesign({ accentColor: "#abc", secondAccent: "javascript:alert(1)", thirdAccent: "cyan", templateKey: "nope", headlineGradient: "x", aurora: false, fontPreset: "weird" });
    expect(c.accentColor).toBe("#ABC");
    expect(c.secondAccent).toBe(d.secondAccent);
    expect(c.thirdAccent).toBe("cyan");
    expect(c.templateKey).toBe(d.templateKey); // a removed or unknown template falls back to the default
    expect(c.headlineGradient).toBe(d.headlineGradient);
    expect(c.aurora).toBe(false);
    expect(c.fontPreset).toBe(d.fontPreset);
  });
  it("keeps a background override only with a hex colour, and limits alpha to 0..1", () => {
    const c = cleanOfferDesign({ bandBg: { hero: { color: "#112233", alpha: 5 }, final: { color: "red", alpha: 0.5 }, nope: { color: "#fff", alpha: 1 } }, cardBg: { priceCard: { color: "#fff", alpha: -2 } } });
    expect(c.bandBg).toEqual({ hero: { color: "#112233", alpha: 1 } });
    expect(c.cardBg).toEqual({ priceCard: { color: "#FFF", alpha: 0 } });
  });
  it("accepts a Lead Magnet template key as well as an Offer one", () => {
    expect(resolveOfferTemplate("offer-royal").key).toBe("offer-royal");
    expect(resolveOfferTemplate("textured-grid-navy").key).toBe("textured-grid-navy");
    expect(resolveOfferTemplate("gone").key).toBe("offer-midnight");
    expect(OFFER_TEMPLATES).toHaveLength(6);
  });
});

describe("the contrast guard", () => {
  it("puts dark text on a light accent and white text on a dark one", () => {
    expect(onColor("#C6F432")).not.toBe("#FFFFFF"); // lime
    expect(onColor("#EAB308")).not.toBe("#FFFFFF"); // yellow
    expect(onColor("#1E3A8A")).toBe("#FFFFFF");
    const v = offerCssVars({ ...defaultDesign(), accentColor: "#C6F432", secondAccent: "#1E3A8A" });
    expect(v["--on-accent"]).not.toBe("#FFFFFF");
    expect(v["--on-accent-2"]).toBe("#FFFFFF");
  });
});

describe("the CSS variables", () => {
  it("set the three accents with their glow and text colours, the page background and the fonts", () => {
    const v = offerCssVars(defaultDesign());
    expect(v["--accent"]).toBe("#C6F432");
    expect(v["--accent-2"]).toBe("#FF6B35");
    expect(v["--accent-3"]).toBe("#5EEAD4");
    expect(v["--page-bg"]).toBe("#070B16");
    expect(v["--font-display"]).toMatch(/Bebas Neue/);
    for (const k of ["--accent-light", "--accent-dark", "--accent-glow", "--on-accent", "--accent-2-glow", "--on-accent-3", "--offer-text", "--offer-card", "--offer-line", "--offer-grid"]) expect(v[k]).toBeTruthy();
  });
  it("switch the text and card colours for a light template", () => {
    const dark = offerCssVars(defaultDesign()), light = offerCssVars({ ...defaultDesign(), templateKey: "offer-light" });
    expect(light["--offer-text"]).not.toBe(dark["--offer-text"]);
    expect(light["--page-bg"]).toBe("#F6F7FB");
  });
  it("turn a tint into a background only when one was set", () => {
    const d = { ...defaultDesign(), bandBg: { hero: { color: "#102030", alpha: 0.5 } }, cardBg: {} };
    expect(tintCss({ color: "#102030", alpha: 0.5 })).toBe("rgba(16, 32, 48, 0.5)");
    expect(bandStyle(d, "hero")).toEqual({ background: "rgba(16, 32, 48, 0.5)" });
    expect(bandStyle(d, "final")).toBeUndefined();
    expect(cardStyle(d, "priceCard")).toBeUndefined();
  });
});
