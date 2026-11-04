// Social media icon presets (Social Media Icons library).
import { describe, expect, it } from "vitest";
import {
  buildSocialIconPreset,
  platformByKey,
  SOCIAL_ICON_PRESETS,
  SOCIAL_PLATFORMS,
  socialIconStyle,
} from "../social-presets";
import { childrenOf, createSection, propsOf } from "../model";
import { dropCheck } from "../dnd";

describe("social icon presets (Social Media Icons)", () => {
  it("ships the four style sets with the six brand platforms", () => {
    expect(SOCIAL_ICON_PRESETS.map((p) => p.name)).toEqual(["Square", "Brand", "Dark", "Rounded dark"]);
    expect(SOCIAL_PLATFORMS.map((p) => p.key)).toEqual([
      "facebook",
      "instagram",
      "x",
      "linkedin",
      "youtube",
      "tiktok",
    ]);
    for (const platform of SOCIAL_PLATFORMS) {
      expect(platform.brand, platform.key).toMatch(/^#/);
      expect(platformByKey(platform.key)?.glyph).toBeTruthy();
    }
  });

  it("styles each variant distinctly", () => {
    expect(socialIconStyle("square", "facebook")).toMatchObject({ background: "#1877F2", color: "#FFFFFF" });
    expect(socialIconStyle("brand", "linkedin")).toMatchObject({ color: "#0A66C2", background: "transparent" });
    expect(socialIconStyle("dark", "x")).toMatchObject({ color: "#3B4757" });
    expect(socialIconStyle("rounded-dark", "youtube")).toMatchObject({ background: "#2E3947", borderRadius: 12 });
    expect(socialIconStyle("circle", "tiktok")).toMatchObject({ borderRadius: "50%" });
  });

  it("builds pre-styled social icon rows", () => {
    const preset = buildSocialIconPreset("square")!;
    expect(preset.type).toBe("socialIcons");
    expect(propsOf(preset).variant).toBe("square");
    expect((propsOf(preset).items as string[]).length).toBe(6);
    expect(preset.name).toContain("Square");
    expect(buildSocialIconPreset("nope")).toBeNull();

    // Presets place like any element.
    const section = createSection(1);
    const column = childrenOf(childrenOf(section)[0])[0];
    expect(dropCheck([section], "social:brand", column).ok).toBe(true);
  });
});
