// Logo Maker, second part: the bundled fonts, the four styles, the preferred colour, and exporting (outlined text, variants, favicon, zip).
import { describe, expect, it } from "vitest";
import { contrast } from "@/lib/theme/engine";
import { withTagline } from "../edit";
import { generateLogos } from "../engine";
import { PAIRINGS, fontByKey, isCovered, textWidth } from "../fonts";
import { renderOutlined } from "../outline";
import { SWATCHES, paletteById, palettesForColour } from "../palettes";
import { faviconSpec, monoSpec, reversedSpec } from "../variants";
import { crc32, makeZip } from "../zip";

const input = { name: "Iron Forge", industry: "Fitness & Gym", iconKeys: ["dumbbell", "flame", "zap", "trophy"], palettes: ["neon", "ember", "charcoal", "royal"].map((i) => paletteById(i)!), slogans: ["Train harder", "Built for power"], seed: 7, max: 24 };

describe("fonts and text measuring", () => {
  it("measures with the real letter widths", () => {
    expect(textWidth("WWWW", "inter", 100, 700)).toBeGreaterThan(textWidth("iiii", "inter", 100, 700));
    expect(textWidth("Cluvex", "poppins", 100, 800)).toBeGreaterThan(textWidth("Cluvex", "poppins", 50, 800));
    expect(textWidth("ab", "inter", 100, 700, 10)).toBe(textWidth("ab", "inter", 100, 700, 0) + 10);
  });
  it("keeps logos made with the old font keys working", () => {
    expect(fontByKey("georgia")?.key).toBe("playfair");
    expect(fontByKey("impact")?.key).toBe("poppins");
    expect(fontByKey("nope")).toBeUndefined();
  });
  it("knows which characters it can outline", () => {
    expect(isCovered("Cluvex & Co. José")).toBe(true);
    expect(isCovered("日本語")).toBe(false);
  });
  it("gives every style at least two font pairs", () => {
    for (const st of ["minimal", "bold", "elegant", "organic"]) expect(PAIRINGS.filter((p) => p.style === st).length, st).toBeGreaterThan(1);
  });
});

describe("styles and preferred colour", () => {
  it("only uses font pairs of the ticked styles", () => {
    for (const st of ["bold", "elegant", "organic"] as const) {
      for (const l of generateLogos({ ...input, styles: [st] })) expect(PAIRINGS.find((p) => p.key === l.pairing)?.style, st).toBe(st);
    }
  });
  it("makes three readable colour sets from each of the ten swatches", () => {
    expect(SWATCHES).toHaveLength(10);
    for (const sw of SWATCHES) {
      const ps = palettesForColour(sw.hex);
      expect(ps, sw.key).toHaveLength(3);
      for (const p of ps) expect(contrast(p.ink, p.bg), `${sw.key} ${p.id}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(palettesForColour("#FFFFFF")[0].bg).not.toBe("#FFFFFF");
  });
  it("makes logos for every swatch", () => {
    for (const sw of SWATCHES) expect(generateLogos({ ...input, palettes: palettesForColour(sw.hex) }).length, sw.key).toBeGreaterThan(3);
  });
});

describe("export", () => {
  it("draws text as shapes with no live text", async () => {
    for (const s of generateLogos(input).slice(0, 8)) {
      const svg = await renderOutlined(s);
      expect(svg).not.toContain("<text");
      expect(svg).toContain("<path");
      expect(svg).not.toMatch(/<script|foreignObject|href=/i);
    }
  });
  it("keeps live text for characters the fonts don't have", async () => {
    const s = generateLogos({ ...input, name: "日本語" })[0];
    expect(await renderOutlined(s)).toContain("<text");
  });
  it("builds the black, white, reversed and favicon variants", () => {
    const s = generateLogos(input)[0];
    const black = monoSpec(s, "black");
    expect(black.bg.kind).toBe("none");
    for (const l of black.layers) expect(l.kind === "shape" ? l.fill === "#000000" || l.fill === "none" : l.fill === "#000000").toBe(true);
    for (const l of monoSpec(s, "white").layers) expect(l.fill === "#FFFFFF" || l.fill === "none").toBe(true);
    expect(reversedSpec(s).bg.a).toBe(s.palette.primary);
    const fav = faviconSpec(s);
    expect(fav.canvas.h).toBe(1000);
    expect(fav.layers.length).toBe(2);
  });
  it("writes a valid zip", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    const z = makeZip([{ name: "a.txt", data: new TextEncoder().encode("hello") }, { name: "dir/b.txt", data: new TextEncoder().encode("world") }]);
    expect(String.fromCharCode(z[0], z[1])).toBe("PK");
    expect(z[z.length - 22]).toBe(0x50);
    expect(z[z.length - 22 + 10]).toBe(2);
  });
});

describe("tagline", () => {
  it("adds, edits and removes the tagline", () => {
    const base = generateLogos({ ...input, slogans: [] })[0];
    const count = (x: typeof base) => x.layers.filter((l) => l.kind === "text" && l.role === "slogan").length;
    expect(count(base)).toBe(0);
    const a = withTagline(base, "Train harder");
    expect(count(a)).toBe(1);
    expect(count(withTagline(a, "Built different"))).toBe(1);
    expect(count(withTagline(a, "  "))).toBe(0);
  });
});

describe("two-tone icon library", () => {
  it("has hundreds of two-tone icons, searchable and tied to industries", async () => {
    const { ICONS, searchIcons, rankIcons } = await import("../icons");
    const duo = ICONS.filter((i) => i.duo);
    expect(duo.length).toBeGreaterThan(600);
    expect(ICONS.length).toBeGreaterThan(900);
    expect(searchIcons("coffee").some((i) => i.duo)).toBe(true);
    for (const ind of ["Fitness & Gym", "Restaurant & Food", "Real Estate"]) expect(rankIcons(ind, []).slice(0, 16).some((i) => i.duo), ind).toBe(true);
  });
  it("draws two colours, and a soft shade when both are the same", async () => {
    const { renderSvg } = await import("../render-svg");
    const { ICONS } = await import("../icons");
    const key = ICONS.find((i) => i.duo)!.key;
    const s = generateLogos({ ...input, iconKeys: [key] }).find((x) => x.layers.some((l) => l.kind === "icon"))!;
    const icon = s.layers.find((l) => l.kind === "icon");
    if (icon?.kind === "icon") expect(icon.tone).toBeTruthy();
    const svg = renderSvg(s);
    expect(svg).not.toMatch(/<script|foreignObject|href=/i);
    const mono = renderSvg(monoSpec(s, "black"));
    expect(mono).toContain('opacity="0.22"');
  });
  it("keeps tone through the validator and drops anything that isn't a colour", async () => {
    const { validateSpec } = await import("../validate");
    const { ICONS } = await import("../icons");
    const key = ICONS.find((i) => i.duo)!.key;
    const s = generateLogos({ ...input, iconKeys: [key] }).find((x) => x.layers.some((l) => l.kind === "icon"))!;
    const r = validateSpec(JSON.parse(JSON.stringify(s)));
    expect(r.ok).toBe(true);
    const bad = JSON.parse(JSON.stringify(s));
    for (const l of bad.layers) if (l.kind === "icon") l.tone = "red;<script>";
    const r2 = validateSpec(bad);
    if (r2.ok) for (const l of r2.value.layers) if (l.kind === "icon") expect(l.tone).toMatch(/^#[0-9A-Fa-f]{6}$/);
  });
});

describe("a mix, not one style repeated", () => {
  it("spreads the set over layouts, font pairs and backgrounds", () => {
    const ls = generateLogos({ ...input, max: 24 });
    expect(new Set(ls.map((l) => l.layout)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(ls.map((l) => l.pairing)).size).toBeGreaterThanOrEqual(6);
    expect(new Set(ls.map((l) => l.bg.kind)).size).toBeGreaterThanOrEqual(2);
    const first12 = ls.slice(0, 12);
    expect(new Set(first12.map((l) => l.layout)).size, "first screenful").toBeGreaterThanOrEqual(4);
  });
  it("gives a different set on Shuffle", () => {
    const a = generateLogos({ ...input, seed: 1 }).map((l) => `${l.layout}${l.pairing}`).join();
    const b = generateLogos({ ...input, seed: 2 }).map((l) => `${l.layout}${l.pairing}`).join();
    expect(a).not.toBe(b);
  });
});

describe("round emblem, monogram frame and stamp", () => {
  it("builds all three, with text on a circle for the emblem", () => {
    for (const layout of ["emblem", "frame", "stamp"] as const) {
      const s = generateLogos({ ...input, layouts: [layout], max: 6 });
      expect(s.length, layout).toBeGreaterThan(0);
      for (const l of s) expect(l.layout).toBe(layout);
    }
    const e = generateLogos({ ...input, layouts: ["emblem"], max: 3 })[0];
    expect(e.layers.some((l) => l.kind === "text" && !!l.arc)).toBe(true);
  });
  it("draws arc text as shapes with no live text, and keeps it through the validator", async () => {
    const e = generateLogos({ ...input, layouts: ["emblem"], max: 3 })[0];
    const svg = await renderOutlined(e);
    expect(svg).not.toContain("<text");
    expect(svg).not.toMatch(/<script|foreignObject|href=/i);
    const { validateSpec } = await import("../validate");
    const r = validateSpec(JSON.parse(JSON.stringify(e)));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.layers.some((l) => l.kind === "text" && !!l.arc)).toBe(true);
  });
  it("works without an icon, and names logos like a catalogue", async () => {
    const { describeLogo, colourName } = await import("../naming");
    for (const layout of ["emblem", "frame", "stamp"] as const) expect(generateLogos({ ...input, iconKeys: [], layouts: [layout], max: 3 }).length, layout).toBeGreaterThan(0);
    expect(colourName("#0B1F4B")).toBe("Navy");
    expect(colourName("#16A34A")).toBe("Green");
    expect(describeLogo(generateLogos(input)[0], "Fitness & Gym")).toMatch(/Logo$/);
  });
});
