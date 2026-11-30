// Appearance registry QA (plan §8): contrast checks over every palette and
// sanitising of crafted appearance payloads (unknown ids must never survive).

import { describe, expect, it } from "vitest";
import {
  APPEARANCE_SCHEMA_VERSION,
  DEFAULT_APPEARANCE,
  FINISHES,
  FONTS,
  LAYOUTS,
  PALETTES,
  autoContrastOn,
  contrastRatio,
  effectiveAccent,
  ensureAccentContrast,
  googleFontsHref,
  lookFingerprint,
  paletteById,
  resolveAppearance,
  sanitizeAppearance,
  surpriseLook,
} from "../appearance";
import { resolveStoreBackground, STORE_BACKGROUNDS } from "../backgrounds";
import { STORE_TEMPLATES } from "../store-templates";

describe("palette registry", () => {
  it("has unique ids and the three groups", () => {
    const ids = new Set(PALETTES.map((p) => p.id));
    expect(ids.size).toBe(PALETTES.length);
    expect(PALETTES.some((p) => p.group === "preset")).toBe(true);
    expect(PALETTES.some((p) => p.group === "luxury")).toBe(true);
    expect(PALETTES.some((p) => p.group === "classic")).toBe(true);
  });

  it("offers many colour options (curated + generated spectrum)", () => {
    const presets = PALETTES.filter((p) => p.group === "preset");
    expect(PALETTES.length).toBeGreaterThanOrEqual(140);
    expect(presets.length).toBeGreaterThanOrEqual(60);
  });

  it("offers 49 named premium themes and 40 classic themes (older palettes stay valid but hidden)", () => {
    const premium = PALETTES.filter((p) => p.group === "luxury" && !p.legacy);
    const classic = PALETTES.filter((p) => p.group === "classic" && !p.legacy);
    expect(premium).toHaveLength(49);
    expect(classic).toHaveLength(40);
    expect(premium.map((p) => p.name)).toEqual(expect.arrayContaining(["Obsidian Gold", "Royal Noir", "Honey Pop", "Grape Soda"]));
    expect(classic.map((p) => p.name)).toEqual(expect.arrayContaining(["Noir Gold", "Synthwave", "Matrix", "Lagoon"]));
    // every named theme has its own name font, and that font is one we can load
    for (const p of [...premium, ...classic]) expect(FONTS.some((f) => f.id === p.font), `${p.name} → ${p.font}`).toBe(true);
    // palettes saved before the named themes still resolve
    expect(paletteById("gold-onyx")?.legacy).toBe(true);
    expect(PALETTES.filter((p) => p.legacy).length).toBeGreaterThan(100);
  });

  it("keeps on-accent text at WCAG AA for every palette", () => {
    const failing = PALETTES.filter(
      (p) => contrastRatio(p.tokens.accent, p.tokens.accentContrast) < 4.5,
    ).map((p) => `${p.id} (${p.tokens.accent})`);
    expect(failing).toEqual([]);
  });

  it("keeps body text readable on its surface at WCAG AA", () => {
    const failing = PALETTES.filter(
      (p) => contrastRatio(p.tokens.text, p.tokens.surface) < 4.5,
    ).map((p) => `${p.id} (${p.tokens.text} on ${p.tokens.surface})`);
    expect(failing).toEqual([]);
  });

  it("autoContrastOn picks the readable side", () => {
    expect(autoContrastOn("#FFFFFF")).toBe("#0F172A");
    expect(autoContrastOn("#000000")).toBe("#FFFFFF");
    expect(autoContrastOn("#3B82F6")).toBe("#0F172A");
    expect(autoContrastOn("#FBBF24")).toBe("#0F172A");
    expect(autoContrastOn("#111827")).toBe("#FFFFFF");
  });

  it("ensureAccentContrast nudges mid-tone accents to AA", () => {
    for (const hex of ["#8B5CF6", "#22C55E", "#F59E0B", "#6366F1", "#9CA3AF"]) {
      const safe = ensureAccentContrast(hex);
      const side = autoContrastOn(safe);
      expect(contrastRatio(safe, side), `${hex} -> ${safe}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("surpriseLook (plan §6)", () => {
  const current = sanitizeAppearance({
    palette: { type: "preset", id: "ocean" },
    layout: "grid",
    finish: "aurora-glass",
    background: "midnight",
    fonts: { heading: "space-grotesk", body: "inter" },
    sizes: { text: "large", heading: "small" },
  });

  it("produces compatible looks that differ in ≥ 2 dimensions", () => {
    for (let i = 0; i < 20; i++) {
      const r = surpriseLook(current, { productCount: 6 });
      expect(r).not.toBeNull();
      const a = r!.appearance;
      const palette = paletteById(a.palette.id);
      expect(palette).not.toBeNull();
      const bg = STORE_BACKGROUNDS.find((b) => b.id === a.background);
      expect(bg).toBeDefined();
      // §5.4: palette mode must match background mode.
      expect(palette!.tokens.mode).toBe(bg!.mode);
      // §6.2: Surprise me never changes text/heading sizes.
      expect(a.sizes).toEqual(current.sizes);
      // §6.3: differs in ≥ 2 dimensions.
      const dims =
        (a.palette.id !== current.palette.id ? 1 : 0) +
        (a.layout !== current.layout ? 1 : 0) +
        (a.finish !== current.finish ? 1 : 0) +
        (a.background !== current.background ? 1 : 0) +
        (a.fonts.heading !== current.fonts.heading || a.fonts.body !== current.fonts.body ? 1 : 0);
      expect(dims).toBeGreaterThanOrEqual(2);
      // Provenance for reproduction (§6.3/§6.5).
      expect(a.meta?.origin).toBe("surprise");
      expect(typeof a.meta?.seed).toBe("number");
    }
  });

  it("avoids the recent look history", () => {
    const first = surpriseLook(current, { productCount: 6 });
    expect(first).not.toBeNull();
    for (let i = 0; i < 15; i++) {
      const next = surpriseLook(current, { productCount: 6, recent: [first!.fingerprint] });
      expect(next?.fingerprint).not.toBe(first!.fingerprint);
    }
  });

  it("excludes big-first layouts for single-product stores", () => {
    for (let i = 0; i < 15; i++) {
      const r = surpriseLook(current, { productCount: 1 });
      expect(r).not.toBeNull();
      const layout = LAYOUTS.find((l) => l.id === r!.appearance.layout);
      expect(layout?.bigFirst).not.toBe(true);
    }
  });

  it("fingerprints identify looks", () => {
    const r = surpriseLook(current, { productCount: 6 });
    expect(r!.fingerprint).toBe(lookFingerprint(r!.appearance));
  });
});

describe("registries", () => {
  it("exposes 15 layouts, 5 finishes and the eight curated picker fonts", () => {
    expect(LAYOUTS).toHaveLength(15);
    expect(FINISHES).toHaveLength(5);
    const curated = FONTS.filter((f) => f.tag).map((f) => `${f.name} (${f.tag})`);
    expect(curated).toEqual([
      "Inter (Modern)", "Playfair Display (Elegant)", "Poppins (Friendly)", "Raleway (Premium)",
      "Merriweather (Classic)", "Oswald (Bold)", "Lato (Clean)", "Montserrat (Strong)",
    ]);
  });

  it("offers 150 template looks, each with its own canvas", () => {
    expect(STORE_TEMPLATES).toHaveLength(150);
    expect(new Set(STORE_TEMPLATES.map((t) => t.id)).size).toBe(150);
    expect(new Set(STORE_TEMPLATES.map((t) => t.bg)).size).toBe(150);
  });

  it("offers the 16 animated background looks, painted in the store's accent", () => {
    for (const id of ["fx-aurora", "fx-glow", "mesh", "fx-rays", "fx-grid", "waves", "fx-beams", "fx-stripes", "fx-spotlight", "fx-orbit", "dots", "fx-mandala", "fx-blockprint", "fx-vintage", "fx-weave"]) {
      expect(STORE_BACKGROUNDS.some((b) => b.id === id), id).toBe(true);
    }
    const violet = resolveStoreBackground("fx-grid", undefined, "#8B5CF6").css;
    const orange = resolveStoreBackground("fx-grid", undefined, "#F97316").css;
    expect(violet).not.toBe(orange);
    expect(orange).toContain("249, 115, 22");
    // a look that isn't accent-aware paints the same whatever the accent is
    expect(resolveStoreBackground("midnight", undefined, "#F97316").css).toBe(resolveStoreBackground("midnight").css);
  });

  it("works out the accent a store ends up with", () => {
    const base = { ...DEFAULT_APPEARANCE };
    expect(effectiveAccent(base, "#F97316")).toBe("#F97316");
    expect(effectiveAccent({ ...base, accent: "#EC4899" }, "#F97316")).toBe("#EC4899");
    const gold = paletteById("pt-obsidian-gold")!;
    expect(effectiveAccent({ ...base, palette: { type: "luxury", id: gold.id } }, "#F97316")).toBe(gold.tokens.accent);
  });

  it("accepts the extra-large sizes and a body font that follows the theme", () => {
    const s = sanitizeAppearance({ ...DEFAULT_APPEARANCE, sizes: { text: "xlarge", heading: "xlarge" }, fonts: { heading: "template", body: "template" } });
    expect(s.sizes).toEqual({ text: "xlarge", heading: "xlarge" });
    expect(s.fonts.body).toBe("template");
    const r = resolveAppearance(s, { templateAccent: "#F97316", templateLight: false, templateHeadingStack: "serif" });
    expect(r.textScale).toBeGreaterThan(1.12);
    expect(r.bodyStack).toContain("Inter");
  });

  it("builds a Google Fonts href for the chosen fonts only", () => {
    expect(googleFontsHref(["inter", "sora"])).toContain("family=Inter");
    expect(googleFontsHref(["template"])).toBe("");
  });

  it("resolves template defaults and palette overrides", () => {
    const fallback = {
      templateAccent: "#F97316",
      templateLight: false,
      templateHeadingStack: "serif",
    };
    const d = resolveAppearance(DEFAULT_APPEARANCE, fallback);
    expect(d.usingTemplateTokens).toBe(true);
    expect(d.tokens.accent).toBe("#F97316");

    const custom = resolveAppearance(
      {
        ...DEFAULT_APPEARANCE,
        palette: { type: "luxury", id: "gold-onyx" },
        accent: "template",
        layout: "magazine",
        finish: "neon-depth",
        fonts: { heading: "fraunces", body: "sora" },
        sizes: { text: "large", heading: "small" },
      },
      fallback,
    );
    expect(custom.usingTemplateTokens).toBe(false);
    expect(custom.tokens.accent).toBe("#D4AF37");
    expect(custom.layout.id).toBe("magazine");
    expect(custom.headingStack).toContain("Fraunces");
    expect(custom.textScale).toBeGreaterThan(1);
    expect(custom.headingScale).toBeLessThan(1);
  });
});

describe("sanitizeAppearance", () => {
  it("keeps a valid appearance", () => {
    const s = sanitizeAppearance({
      schemaVersion: 1,
      accent: "#3B82F6",
      palette: { type: "preset", id: "ocean" },
      layout: "editorial",
      finish: "marble-lux",
      background: "aurora-drift",
      fonts: { heading: "sora", body: "inter" },
      sizes: { text: "large", heading: "large" },
    });
    expect(s.palette.id).toBe("ocean");
    expect(s.background).toBe("aurora-drift");
    expect(s.schemaVersion).toBe(APPEARANCE_SCHEMA_VERSION);
  });

  it("rejects unknown ids, raw CSS and bad accents", () => {
    const s = sanitizeAppearance({
      accent: "red; background:url(x)",
      palette: { type: "evil", id: "__proto__" },
      layout: "javascript:alert(1)",
      finish: "'); DROP",
      background: "custom:expression(1)",
      fonts: { heading: "Comic Sans", body: 42 },
      sizes: { text: "huge", heading: "tiny" },
    });
    expect(s.accent).toBe(DEFAULT_APPEARANCE.accent);
    expect(s.palette.id).toBe(DEFAULT_APPEARANCE.palette.id);
    expect(s.layout).toBe(DEFAULT_APPEARANCE.layout);
    expect(s.finish).toBe(DEFAULT_APPEARANCE.finish);
    expect(s.background).toBe(DEFAULT_APPEARANCE.background);
    expect(s.fonts.body).toBe(DEFAULT_APPEARANCE.fonts.body);
    expect(s.sizes.text).toBe(DEFAULT_APPEARANCE.sizes.text);
    expect(s.sizes.heading).toBe(DEFAULT_APPEARANCE.sizes.heading);
  });

  it("accepts custom backgrounds only as custom:#RRGGBB", () => {
    expect(sanitizeAppearance({ background: "custom:#123ABC" }).background).toBe("custom:#123ABC");
    expect(sanitizeAppearance({ background: "custom:url(x)" }).background).toBe(
      DEFAULT_APPEARANCE.background,
    );
  });
});
