import { describe, expect, it } from "vitest";
import { colourName, coverPrompt, coverSubject, shiftHue } from "../cover-prompt";

describe("colourName", () => {
  it("names accents in words an image model understands", () => {
    expect(colourName("#F97316")).toBe("orange");
    expect(colourName("#EC4899")).toBe("hot pink");
    expect(colourName("#3B82F6")).toBe("royal blue");
    expect(colourName("#10B981")).toBe("jade green");
    expect(colourName("#22C55E")).toBe("emerald green");
    expect(colourName("#8B5CF6")).toBe("indigo");
  });

  it("handles neutrals and dark / light tones", () => {
    expect(colourName("#202020")).toBe("charcoal");
    expect(colourName("#FFFFFF")).toBe("pearl white");
    expect(colourName("#9CA3AF")).toBe("silver");
    expect(colourName("#7F1D1D")).toMatch(/^deep /);
  });

  it("does not choke on junk", () => {
    expect(typeof colourName("not a colour")).toBe("string");
  });
});

describe("shiftHue", () => {
  it("rotates the hue and keeps a valid hex", () => {
    expect(shiftHue("#F97316", 40)).toMatch(/^#[0-9A-F]{6}$/);
    expect(colourName(shiftHue("#F97316", 40))).not.toBe(colourName("#F97316"));
    expect(shiftHue("#FF0000", 120)).toBe("#00FF00");
  });
});

describe("coverSubject", () => {
  it("shows a laptop for digital businesses and something fitting otherwise", () => {
    expect(coverSubject(null, "Digital Marketing Agency").subject).toContain("laptop");
    expect(coverSubject("agency", "Consulting").subject).toContain("laptop");
    expect(coverSubject("restaurant", "Pizzeria").subject).toContain("dish");
    expect(coverSubject("salon", "Hair Salon").subject).toContain("beauty");
    expect(coverSubject("fitness", "Gym").subject).toContain("training");
    expect(coverSubject("retail", "Boutique").subject).toContain("product");
  });
});

describe("coverPrompt", () => {
  const dark = coverPrompt({ businessName: "Your Store", niche: "Digital Marketing Agency", industry: "agency", palette: { accent: "#F97316", mode: "dark" } });

  it("builds the cinematic dark banner in the store's colours", () => {
    expect(dark).toContain("Cinematic dark product photograph of a modern silver laptop");
    expect(dark).toMatch(/orange to (rose|hot pink|red)/); // warm accents glow toward a sunset red / magenta
    expect(dark).toContain("cool blue and teal"); // warm accent → cool rim light
    expect(dark).toContain("bottom third fades smoothly into darkness");
    expect(dark).toContain("21:9");
  });

  it("keeps people, logos and text out of the picture", () => {
    expect(dark).toMatch(/Avoid: .*text.*logos.*people/);
    expect(dark).not.toContain("Your Store"); // the business name is never painted into the frame
  });

  it("follows the accent: a different palette gives a different glow", () => {
    const green = coverPrompt({ businessName: "X", niche: "Digital", industry: "agency", palette: { accent: "#10B981", mode: "dark" } });
    expect(green).toContain("jade green to");
    expect(green).toContain("warm amber");
    expect(green).not.toBe(dark);
  });

  it("a light store gets a bright high-key banner that fades to white", () => {
    const light = coverPrompt({ businessName: "X", niche: "Hair Salon", industry: "salon", palette: { accent: "#EC4899", mode: "light" } });
    expect(light).toContain("high-key");
    expect(light).toContain("fades smoothly into white");
    expect(light).not.toContain("pitch-black");
  });
});
