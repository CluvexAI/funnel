// Customer shop — the owner's Appearance "look" (Store Studio → Appearance) as the shop renders it.
// ONE function turns a saved appearance into the look, and both the live shop (server) and the Store Studio
// Live Preview (browser) call it — so a look can never render differently in the two places.
// Client-safe: pure data + maths.

import {
  effectiveAccent,
  googleFontsHref,
  resolveAppearance,
  type AppearanceTokens,
  type StoreAppearance,
} from "./appearance";
import { resolveStoreBackground } from "./backgrounds";
import type { ShopCatalog } from "./shop";
import { storeHeadingFontStack, storeTemplateById } from "./store-templates";

export interface ShopLook {
  tokens: Pick<AppearanceTokens, "bg" | "surface" | "surface2" | "text" | "muted" | "accent" | "accentContrast" | "border" | "mode">;
  /** Card surface: a colour or a gradient, plus its border / shadow / blur (the "finish"). */
  finish: { surface: string; border: string; shadow: string; blur?: string };
  layout: {
    id: string;
    columns: { mobile: number; laptop: number };
    gap: number;
    radiusScale: number;
    shadow: "none" | "soft" | "deep" | "glow";
    borderless: boolean;
    bigFirst: boolean;
    typeScale: number;
  };
  headingStack: string;
  bodyStack: string;
  /** Google Fonts stylesheet for the chosen fonts ("" = none needed). */
  fontsHref: string;
  textScale: number;
  headingScale: number;
}

/**
 * Appearance (+ the store template it follows) → the shop's theme and look.
 * `templateKey` is the template in effect — during a gallery hover the studio passes the hovered one.
 */
export function lookFor(appearance: StoreAppearance, templateKey: string | null | undefined): { theme: ShopCatalog["theme"]; look: ShopLook } {
  const tpl = storeTemplateById(templateKey);
  // Same rule the studio has always used for the canvas: an explicit background wins, "template" follows the template.
  const canvas = resolveStoreBackground(appearance.background, appearance.background === "template" ? tpl.bg : undefined, effectiveAccent(appearance, tpl.primary));
  const r = resolveAppearance(appearance, {
    templateAccent: tpl.primary,
    templateLight: canvas.mode === "light",
    templateHeadingStack: storeHeadingFontStack(tpl.font),
  });
  const t = r.tokens;
  const fontIds = [appearance.fonts.heading, appearance.fonts.body].filter((f) => f && f !== "template");
  return {
    theme: { primary: t.accent, background: canvas.css, mode: canvas.mode },
    look: {
      tokens: { bg: t.bg, surface: t.surface, surface2: t.surface2, text: t.text, muted: t.muted, accent: t.accent, accentContrast: t.accentContrast, border: t.border, mode: t.mode },
      finish: r.finish,
      layout: {
        id: r.layout.id, columns: r.layout.columns, gap: r.layout.gap, radiusScale: r.layout.radiusScale, shadow: r.layout.shadow,
        borderless: r.layout.borderless, bigFirst: r.layout.bigFirst, typeScale: r.layout.typeScale,
      },
      headingStack: r.headingStack,
      bodyStack: r.bodyStack,
      fontsHref: googleFontsHref(fontIds),
      textScale: r.textScale,
      headingScale: r.headingScale,
    },
  };
}

function rgba(hex: string, a: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return `rgba(255,255,255,${a})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** Card shadow: the layout can switch it off or deepen it; "soft" keeps the finish's own shadow. */
export function cardShadow(look: ShopLook): string {
  switch (look.layout.shadow) {
    case "none": return "none";
    case "deep": return "0 18px 44px rgba(0,0,0,0.45)";
    case "glow": return `0 0 26px ${rgba(look.tokens.accent, 0.35)}, ${look.finish.shadow}`;
    default: return look.finish.shadow;
  }
}

/** CSS variables the shop shell sets from the look (text, surfaces, borders, fonts, grid and card style). */
export function shopLookVars(look: ShopLook): Record<string, string> {
  const t = look.tokens;
  const l = look.layout;
  return {
    "--text-primary": t.text,
    "--text-secondary": t.muted,
    "--text-muted": t.muted,
    "--text-label": t.text,
    "--bg-panel": look.finish.surface,
    "--bg-elevated": t.surface2,
    "--bg-hover": rgba(t.mode === "light" ? "#0F172A" : "#FFFFFF", 0.06),
    "--border": look.finish.border,
    "--shop-heading": look.headingStack,
    "--shop-body": look.bodyStack,
    "--shop-cols-m": String(l.columns.mobile),
    "--shop-cols-l": String(l.columns.laptop),
    "--shop-gap": `${l.gap}px`,
    "--shop-radius": `${Math.round(20 * l.radiusScale)}px`,
    "--shop-card-border": l.borderless ? "1px solid transparent" : `1px solid ${look.finish.border}`,
    "--shop-shadow": cardShadow(look),
    "--shop-blur": look.finish.blur ? `blur(${look.finish.blur})` : "none",
    "--shop-type": String(Math.round(l.typeScale * look.textScale * 100) / 100),
  };
}
