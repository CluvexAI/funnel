// The Tool Library Tools tab: ten tools; the ones that are live open, the rest say Coming soon.
import { describe, expect, it } from "vitest";
import { LIBRARY_TOOLS, TOOL_GROUPS, groupName, isLibraryToolOpen } from "../catalogue";

describe("Tool Library catalogue", () => {
  it("has exactly the ten tools, in order, with unique keys", () => {
    expect(LIBRARY_TOOLS.map((t) => t.key)).toEqual(["website-builder", "logo-maker", "seo-aeo-geo", "ai-video", "short-video-reels", "thumbnail-generator", "ai-voice-assistant", "ai-meeting", "whatsapp-automation", "ai-coding-agent"]);
    expect(new Set(LIBRARY_TOOLS.map((t) => t.key)).size).toBe(10);
  });
  it("gives every tool a name, a sub-heading and a real group", () => {
    for (const t of LIBRARY_TOOLS) {
      expect(t.name.length, t.key).toBeGreaterThan(2);
      expect(t.tagline.endsWith("."), t.key).toBe(true);
      expect(TOOL_GROUPS.some((g) => g.key === t.group), t.key).toBe(true);
      expect(groupName(t.group), t.key).not.toBe("");
    }
  });
  it("keeps every tool locked except the ones listed as live", () => {
    const LIVE = ["website-builder", "logo-maker", "seo-aeo-geo", "ai-video", "short-video-reels", "thumbnail-generator", "ai-voice-assistant", "ai-meeting", "whatsapp-automation", "ai-coding-agent"];
    for (const t of LIBRARY_TOOLS) {
      if (LIVE.includes(t.key)) {
        expect(t.status, t.key).toBe("active");
        expect(t.href, t.key).toBeTruthy();
        expect(isLibraryToolOpen(t), t.key).toBe(true);
      } else {
        expect(t.status, t.key).toBe("soon");
        expect(t.href, t.key).toBeUndefined();
        expect(isLibraryToolOpen(t), t.key).toBe(false);
      }
    }
  });
  it("a tool opens only when it is active and has a page", () => {
    const base = LIBRARY_TOOLS[0];
    expect(isLibraryToolOpen({ ...base, href: undefined, status: "active" })).toBe(false);
    expect(isLibraryToolOpen({ ...base, status: "active", href: "/x" })).toBe(true);
  });
});

describe("AI Coding Agent", () => {
  it("is live and opens its own page", () => {
    const t = LIBRARY_TOOLS.find((x) => x.key === "ai-coding-agent")!;
    expect(t).toMatchObject({ name: "AI Coding Agent", status: "active", group: "build", href: "/ai-coding-agent" });
    expect(isLibraryToolOpen(t)).toBe(true);
  });
  it("stays closed if the page link is ever removed", () => {
    const t = LIBRARY_TOOLS.find((x) => x.key === "ai-coding-agent")!;
    expect(isLibraryToolOpen({ ...t, href: undefined })).toBe(false);
  });
});

describe("AI Video Creation", () => {
  it("is live and opens the Open-Higgsfield page", () => {
    const t = LIBRARY_TOOLS.find((x) => x.key === "ai-video")!;
    expect(t).toMatchObject({ status: "active", href: "/ai-video", group: "media" });
    expect(isLibraryToolOpen(t)).toBe(true);
  });
});

describe("AI Video Creation card", () => {
  it("opens the AI Video Creation page in the app (same tab), and no tool opens in a new tab", () => {
    const t = LIBRARY_TOOLS.find((x) => x.key === "ai-video")!;
    expect(t.href).toBe("/ai-video");
    expect(t.newTab).toBeUndefined();
    expect(LIBRARY_TOOLS.filter((x) => x.newTab)).toEqual([]);
  });
});
