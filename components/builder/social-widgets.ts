/**
 * Social widgets catalog (Social widgets library) — ready-made social blocks:
 * Instagram feed, Social icons and Social share.
 */
import { createElementNode, type ElementNode } from "./model";

export interface SocialWidgetPreset {
  key: string;
  name: string;
  description: string;
  build: () => ElementNode;
}

export const SOCIAL_WIDGET_PRESETS: SocialWidgetPreset[] = [
  {
    key: "instagram-feed",
    name: "Instagram feed",
    description: "Embed posts from your connected Instagram account directly on your site.",
    build: () => {
      const node = createElementNode("instagramFeed", {
        username: "yourbrand",
        brandName: "Your brand",
        showHeader: true,
        showStats: true,
        postsCount: "740",
        followersCount: "3.3M",
        followingCount: "1.5K",
        followText: "+ Follow",
        columns: 3,
        items: [
          "| https://www.instagram.com/yourbrand/ | Latest post",
          "| https://www.instagram.com/yourbrand/ | Customer story",
          "| https://www.instagram.com/yourbrand/ | Behind the scenes",
          "| https://www.instagram.com/yourbrand/ | New drop",
        ],
      });
      node.name = "Instagram feed";
      return node;
    },
  },
  {
    key: "social-icons",
    name: "Social icons",
    description: "Link visitors to every place your brand lives — one tidy row of icons.",
    build: () => {
      const node = createElementNode("socialIcons", {
        items: [
          "instagram | https://instagram.com/yourbrand",
          "facebook | https://facebook.com/yourbrand",
          "x | https://x.com/yourbrand",
          "youtube | https://youtube.com/@yourbrand",
        ],
        align: "center",
        size: 40,
        variant: "brand",
      });
      node.name = "Social icons";
      return node;
    },
  },
  {
    key: "social-share",
    name: "Social share",
    description: "Let visitors share this page with their network in one tap.",
    build: () => {
      const node = createElementNode("socialShare", {
        label: "Share this:",
        networks: ["facebook", "x", "linkedin", "whatsapp", "email", "copy"],
      });
      node.name = "Social share";
      return node;
    },
  },
];

/** Build a social widget from its catalog key (null when unknown). */
export function buildSocialWidget(key: string): ElementNode | null {
  const preset = SOCIAL_WIDGET_PRESETS.find((p) => p.key === key);
  return preset ? preset.build() : null;
}
