// Social widgets catalog (Social widgets library).
import { describe, expect, it } from "vitest";
import { buildSocialWidget, SOCIAL_WIDGET_PRESETS } from "../social-widgets";
import { childrenOf, createSection, propsOf } from "../model";
import { dropCheck } from "../dnd";

describe("social widgets (Social widgets library)", () => {
  it("ships the three social widgets with descriptions", () => {
    expect(SOCIAL_WIDGET_PRESETS.map((p) => p.name)).toEqual(["Instagram feed", "Social icons", "Social share"]);
    for (const preset of SOCIAL_WIDGET_PRESETS) {
      expect(preset.description, preset.key).toBeTruthy();
    }
  });

  it("builds the instagram feed with brand header and stats", () => {
    const feed = buildSocialWidget("instagram-feed")!;
    expect(feed.type).toBe("instagramFeed");
    const props = propsOf(feed);
    expect(props.brandName).toBe("Your brand");
    expect(props.username).toBe("yourbrand");
    expect(props.postsCount).toBe("740");
    expect(props.followersCount).toBe("3.3M");
    expect(props.followingCount).toBe("1.5K");
    expect(props.followText).toBe("+ Follow");
    expect((props.items as string[]).length).toBeGreaterThan(2);
  });

  it("builds icons and share rows, and refuses unknown keys", () => {
    const icons = buildSocialWidget("social-icons")!;
    expect(icons.type).toBe("socialIcons");
    expect(propsOf(icons).variant).toBe("brand");

    const share = buildSocialWidget("social-share")!;
    expect(share.type).toBe("socialShare");
    expect((propsOf(share).networks as string[]).length).toBeGreaterThan(3);

    expect(buildSocialWidget("nope")).toBeNull();

    // Presets place like any element.
    const section = createSection(1);
    const column = childrenOf(childrenOf(section)[0])[0];
    expect(dropCheck([section], "sw:instagram-feed", column).ok).toBe(true);
  });
});
