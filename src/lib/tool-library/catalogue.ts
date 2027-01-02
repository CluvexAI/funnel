// The Tool Library "Tools" tab: AI tools for a reseller's brand, website and content. Their own catalogue, deliberately NOT part of
// APPS (lib/nav/registry.ts): APPS drives the sidebar, sequential unlock and white-label client app keys, and "coming soon" tools
// there would leak into all of those. A tool opens when `status` is "active" and it has an `href`; the others say Coming soon.

export interface ToolGroup { key: string; name: string }
export const TOOL_GROUPS: readonly ToolGroup[] = [
  { key: "build", name: "Build & Brand" },
  { key: "visibility", name: "Visibility" },
  { key: "media", name: "Video & Design" },
  { key: "voice", name: "Voice" },
  { key: "messaging", name: "Messaging" },
];

export interface LibraryTool {
  key: string;
  name: string;
  /** The one line shown on the card: what the user gets. */
  tagline: string;
  group: string;
  accent: string;
  status: "soon" | "active";
  href?: string;
  /** The tool lives in its own app: its card opens it in a new tab. */
  newTab?: boolean;
}

export const LIBRARY_TOOLS: readonly LibraryTool[] = [
  { key: "website-builder", name: "Website & Funnel Builder", tagline: "Describe your business and get a complete, ready-to-publish website.", group: "build", accent: "#F43F5E", status: "active", href: "/website-builder" },
  { key: "logo-maker", name: "Logo Maker", tagline: "Generate a logo, colours and fonts for your brand from a few words.", group: "build", accent: "#60A5FA", status: "active", href: "/logo-maker" },
  { key: "seo-aeo-geo", name: "SEO, AEO & GEO Optimizer", tagline: "Turn any website into one that ranks on Google and gets cited by ChatGPT, Gemini and Perplexity.", group: "visibility", accent: "#A78BFA", status: "active", href: "/seo-geo" },
  { key: "ai-video", name: "AI Video Creation", tagline: "Turn an idea or script into a finished video with AI visuals and voice-over.", group: "media", accent: "#38BDF8", status: "active", href: "/ai-video" },
  { key: "short-video-reels", name: "Short Video Reels", tagline: "Cut long videos into captioned vertical clips for Instagram Reels and YouTube Shorts.", group: "media", accent: "#FBBF24", status: "active", href: "/short-video-reels" },
  { key: "thumbnail-generator", name: "Thumbnail Generator", tagline: "Create several click-worthy YouTube thumbnails at once and pick the winner.", group: "media", accent: "#34D399", status: "active", href: "/thumbnail-generator" },
  { key: "ai-voice-assistant", name: "AI Voice Assistant", tagline: "A voice agent that answers calls for your business around the clock.", group: "voice", accent: "#FB923C", status: "active", href: "/ai-voice-assistant" },
  { key: "ai-meeting", name: "AI Meeting", tagline: "An AI persona that joins your video calls, answers questions and sends the notes.", group: "voice", accent: "#6366F1", status: "active", href: "/ai-meeting" },
  { key: "whatsapp-automation", name: "WhatsApp Automation", tagline: "Run your WhatsApp: shared inbox, broadcasts and automatic replies, with every account kept separate.", group: "messaging", accent: "#22C55E", status: "active", href: "/whatsapp-automation" },
  { key: "ai-coding-agent", name: "AI Coding Agent", tagline: "Describe what you want built and an AI agent writes, fixes and ships the code for you.", group: "build", accent: "#14B8A6", status: "active", href: "/ai-coding-agent" },
];

/** The single rule for "can this tool be opened": it is live and has a page. False for any tool still marked "soon". */
export const isLibraryToolOpen = (t: LibraryTool): boolean => t.status === "active" && !!t.href;
export const groupName = (key: string): string => TOOL_GROUPS.find((g) => g.key === key)?.name ?? "";
