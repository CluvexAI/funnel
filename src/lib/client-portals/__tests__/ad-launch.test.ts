import { describe, expect, it } from "vitest";
import { builtinCopies } from "../ad-text";
import { clampWords, fillAdVariables, googleAssets, pickDestination, stripEmoji } from "../ad-launch";

describe("fillAdVariables", () => {
  it("fills the business and area so no {{variable}} reaches the ad platform", () => {
    const out = fillAdVariables("Hi {{Target Area Name}} — {{Business Name}} here. {{ business name }}", { business: "Cluvex", area: "Kolkata" });
    expect(out).toBe("Hi Kolkata — Cluvex here. Cluvex");
    expect(out).not.toMatch(/\{\{/);
  });

  it("reads naturally when no area is given", () => {
    expect(fillAdVariables("Customers in {{Target Area Name}}", { business: "Cluvex", area: " " })).toBe("Customers in your area");
  });
});

describe("pickDestination", () => {
  it("takes the first usable https link", () => {
    expect(pickDestination("", "cluvex.com", "https://x.example")).toBe("https://cluvex.com/");
    expect(pickDestination("https://cluvex.com/shop")).toBe("https://cluvex.com/shop");
  });

  it("refuses links the ad platforms cannot reach", () => {
    expect(pickDestination("http://cluvex.com", "https://localhost:3000/shop/x", "https://192.168.1.4/x", "https://intranet")).toBeNull();
    expect(pickDestination(undefined, null, "")).toBeNull();
  });

  it("skips a bad link and uses the next good one", () => {
    expect(pickDestination("http://localhost:3000/shop/x", "https://cluvex.com")).toBe("https://cluvex.com/");
  });
});

describe("stripEmoji / clampWords", () => {
  it("removes emoji and dingbats", () => {
    expect(stripEmoji("🚀 Grow ✅ fast 👉 now ✨")).toBe("Grow fast now");
  });

  it("cuts at a word boundary", () => {
    const out = clampWords("Get Your Business Found Online Today With Us", 30);
    expect(out.length).toBeLessThanOrEqual(30);
    expect("Get Your Business Found Online Today With Us".startsWith(out)).toBe(true);
    expect(out.endsWith(" ")).toBe(false);
  });
});

describe("googleAssets — what Google Ads will accept", () => {
  const copy = builtinCopies({ niche: "Digital Marketing Agency", businessName: "Cluvex", offer: "Grow Your Business Online! 📈", discount: false })[0];
  const a = googleAssets({ headline: "Grow Your Business Online! 📈", businessName: "Cluvex Digital Solutions", niche: "Digital Marketing Agency", copy, area: "Kolkata" });

  it("has at least three headlines, each ≤ 30 characters, with no emoji or '!'", () => {
    expect(a.headlines.length).toBeGreaterThanOrEqual(3);
    expect(a.headlines.length).toBeLessThanOrEqual(15);
    for (const h of a.headlines) {
      expect(h.length).toBeLessThanOrEqual(30);
      expect(h).not.toMatch(/!/);
      expect(stripEmoji(h)).toBe(h);
    }
    expect(new Set(a.headlines.map((h) => h.toLowerCase())).size).toBe(a.headlines.length);
  });

  it("has two to four descriptions, each ≤ 90 characters, no emoji, no {{variables}}", () => {
    expect(a.descriptions.length).toBeGreaterThanOrEqual(2);
    expect(a.descriptions.length).toBeLessThanOrEqual(4);
    for (const d of a.descriptions) {
      expect(d.length).toBeLessThanOrEqual(90);
      expect(stripEmoji(d)).toBe(d);
      expect(d).not.toMatch(/\{\{|!/);
    }
  });

  it("builds keywords from the niche, the area and the business name", () => {
    const texts = a.keywords.map((k) => k.text);
    expect(texts).toContain("digital marketing agency");
    expect(texts).toContain("digital marketing agency near me");
    expect(texts).toContain("digital marketing agency kolkata");
    expect(a.keywords.find((k) => k.text === "cluvex digital solutions")?.matchType).toBe("exact");
  });

  it("still produces valid assets from a very short, emoji-only input", () => {
    const b = googleAssets({ headline: "🎉", businessName: "Zen", niche: "Yoga", copy: "🚀", area: "" });
    expect(b.headlines.length).toBeGreaterThanOrEqual(3);
    expect(b.descriptions.length).toBeGreaterThanOrEqual(2);
    expect(b.keywords.length).toBeGreaterThan(0);
  });
});
