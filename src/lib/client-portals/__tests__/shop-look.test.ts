// The Appearance look as the customer shop renders it — one function for the live shop and the studio preview.
import { describe, expect, it } from "vitest";
import { DEFAULT_APPEARANCE, FINISHES, LAYOUTS, PALETTES, surpriseLook, type StoreAppearance } from "../appearance";
import { STORE_TEMPLATES } from "../store-templates";
import { cardShadow, lookFor, shopLookVars } from "../shop-look";

const tpl = STORE_TEMPLATES[0];
const withLook = (over: Partial<StoreAppearance>): StoreAppearance => ({ ...DEFAULT_APPEARANCE, ...over });

describe("lookFor", () => {
  it("follows the template when nothing is overridden", () => {
    const { theme, look } = lookFor(DEFAULT_APPEARANCE, tpl.id);
    expect(theme.primary).toBe(tpl.primary);
    expect(look.tokens.accent).toBe(tpl.primary);
    expect(look.layout.id).toBe("grid");
  });

  it("takes the PALETTE's accent — the preview used to ignore it and kept the old button colour", () => {
    const palette = PALETTES.find((p) => p.tokens.accent.toLowerCase() !== tpl.primary.toLowerCase())!;
    const { theme, look } = lookFor(withLook({ palette: { type: palette.group, id: palette.id } }), tpl.id);
    expect(theme.primary).toBe(palette.tokens.accent);
    expect(look.tokens.accent).toBe(palette.tokens.accent);
    expect(look.tokens.text).toBe(palette.tokens.text);
    expect(look.tokens.surface).toBe(palette.tokens.surface);
  });

  it("an explicit accent beats the palette's", () => {
    const palette = PALETTES[0];
    const { theme, look } = lookFor(withLook({ palette: { type: palette.group, id: palette.id }, accent: "#10B981" }), tpl.id);
    expect(theme.primary).toBe("#10B981");
    expect(look.tokens.accent).toBe("#10B981");
  });

  it("an explicit background wins; 'template' follows the template", () => {
    expect(lookFor(DEFAULT_APPEARANCE, tpl.id).theme.background).toBe(tpl.bg);
    expect(lookFor(withLook({ background: "custom:#FFF7ED" }), tpl.id).theme).toMatchObject({ background: "#FFF7ED", mode: "light" });
  });

  it("loads only the Google fonts that were chosen", () => {
    expect(lookFor(DEFAULT_APPEARANCE, tpl.id).look.fontsHref).toBe(""); // both fonts follow the template by default: nothing extra to load
    const f = lookFor(withLook({ fonts: { heading: "playfair-display", body: "dm-sans" } }), tpl.id).look;
    expect(f.fontsHref).toContain("Playfair+Display");
    expect(f.fontsHref).toContain("DM+Sans");
    expect(f.headingStack).toContain("Playfair Display");
    expect(f.bodyStack).toContain("DM Sans");
  });

  it("every Surprise-me look resolves to a complete look", () => {
    let a = DEFAULT_APPEARANCE;
    const recent: string[] = [];
    for (let i = 0; i < 25; i++) {
      const r = surpriseLook(a, { recent, productCount: 6 });
      if (!r) break;
      a = r.appearance;
      recent.unshift(r.fingerprint);
      const { theme, look } = lookFor(a, tpl.id);
      expect(theme.primary).toMatch(/^#[0-9a-f]{6}$/i);
      expect(look.tokens.accentContrast).toMatch(/^#/);
      expect(look.layout.columns.mobile).toBeGreaterThan(0);
      expect(Object.values(shopLookVars(look)).every((v) => typeof v === "string" && v.length > 0)).toBe(true);
    }
  });
});

describe("shopLookVars", () => {
  it("maps the look onto the CSS variables the shop reads", () => {
    const { look } = lookFor(withLook({ layout: "compact" }), tpl.id);
    const v = shopLookVars(look);
    expect(v["--shop-cols-m"]).toBe("2");
    expect(v["--shop-cols-l"]).toBe("4");
    expect(v["--text-primary"]).toBe(look.tokens.text);
    expect(v["--bg-panel"]).toBe(look.finish.surface);
    expect(v["--shop-heading"]).toBe(look.headingStack);
    expect(v["--shop-radius"]).toBe(`${Math.round(20 * LAYOUTS.find((l) => l.id === "compact")!.radiusScale)}px`);
  });

  it("borderless layouts hide the card outline; finishes bring their own blur", () => {
    const flat = shopLookVars(lookFor(withLook({ layout: "minimal" }), tpl.id).look);
    expect(flat["--shop-card-border"]).toBe("1px solid transparent");
    const glass = shopLookVars(lookFor(withLook({ finish: "aurora-glass" }), tpl.id).look);
    expect(glass["--shop-blur"]).toBe("blur(10px)");
    expect(shopLookVars(lookFor(withLook({ finish: "velvet-gradient" }), tpl.id).look)["--shop-blur"]).toBe("none");
    expect(FINISHES.length).toBeGreaterThan(0);
  });

  it("the layout can switch the card shadow off, deepen it, or add a glow", () => {
    const base = lookFor(DEFAULT_APPEARANCE, tpl.id).look;
    expect(cardShadow({ ...base, layout: { ...base.layout, shadow: "none" } })).toBe("none");
    expect(cardShadow({ ...base, layout: { ...base.layout, shadow: "deep" } })).toContain("44px");
    expect(cardShadow({ ...base, layout: { ...base.layout, shadow: "glow" } })).toContain(base.finish.shadow);
    expect(cardShadow({ ...base, layout: { ...base.layout, shadow: "soft" } })).toBe(base.finish.shadow);
  });
});
