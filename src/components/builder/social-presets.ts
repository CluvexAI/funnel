/**
 * Social media icon presets (Social Media Icons library) — brand icon styling
 * variants used by the socialIcons widget and its gallery previews.
 */
import type { CSSProperties } from "react";
import { createElementNode, type ElementNode } from "./model";

export type SocialVariant = "circle" | "square" | "brand" | "dark" | "rounded-dark";

export interface SocialPlatform {
  key: string;
  glyph: string;
  label: string;
  /** Brand colour for the glyph (Brand variant). */
  brand: string;
  /** Background for the Square variant (gradient allowed). */
  brandBg: string;
}

export const SOCIAL_PLATFORMS: SocialPlatform[] = [
  { key: "facebook", glyph: "f", label: "Facebook", brand: "#1877F2", brandBg: "#1877F2" },
  { key: "instagram", glyph: "◎", label: "Instagram", brand: "#E1306C", brandBg: "linear-gradient(45deg, #F09433, #DC2743, #BC1888)" },
  { key: "x", glyph: "𝕏", label: "X", brand: "#000000", brandBg: "#000000" },
  { key: "linkedin", glyph: "in", label: "LinkedIn", brand: "#0A66C2", brandBg: "#0A66C2" },
  { key: "youtube", glyph: "▶", label: "YouTube", brand: "#FF0000", brandBg: "#FF0000" },
  { key: "tiktok", glyph: "♪", label: "TikTok", brand: "#010101", brandBg: "#010101" },
];

export function platformByKey(key: string): SocialPlatform | undefined {
  return SOCIAL_PLATFORMS.find((p) => p.key === key);
}

/** Per-variant surface/colour styling for one social icon. */
export function socialIconStyle(variant: SocialVariant, platformKey: string): CSSProperties {
  const platform = platformByKey(platformKey);
  const brand = platform?.brand ?? "#6B7280";
  const brandBg = platform?.brandBg ?? brand;
  switch (variant) {
    case "square":
      return { background: brandBg, color: "#FFFFFF", borderRadius: 6, border: "none" };
    case "brand":
      return { background: "transparent", color: brand, border: "none" };
    case "dark":
      return { background: "transparent", color: "#3B4757", border: "none" };
    case "rounded-dark":
      return { background: "#2E3947", color: "#FFFFFF", borderRadius: 12, border: "none" };
    case "circle":
    default:
      return {
        background: "rgba(255,255,255,0.06)",
        color: "var(--text)",
        borderRadius: "50%",
        border: "1px solid rgba(255,255,255,0.16)",
      };
  }
}

export interface SocialIconPreset {
  key: string;
  name: string;
  variant: SocialVariant;
}

export const SOCIAL_ICON_PRESETS: SocialIconPreset[] = [
  { key: "square", name: "Square", variant: "square" },
  { key: "brand", name: "Brand", variant: "brand" },
  { key: "dark", name: "Dark", variant: "dark" },
  { key: "rounded-dark", name: "Rounded dark", variant: "rounded-dark" },
];

/** Build a social icons row pre-styled with a variant (null when unknown). */
export function buildSocialIconPreset(key: string): ElementNode | null {
  const preset = SOCIAL_ICON_PRESETS.find((p) => p.key === key);
  if (!preset) return null;
  const node = createElementNode("socialIcons", {
    items: SOCIAL_PLATFORMS.map((p) => `${p.key} | https://${p.key}.com/yourbrand`),
    align: "center",
    size: 40,
    variant: preset.variant,
  });
  node.name = `Social Icons · ${preset.name}`;
  return node;
}
