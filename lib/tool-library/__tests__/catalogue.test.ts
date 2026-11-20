// The Tool Library Tools tab: seven tools, all locked, none openable.
import { describe, expect, it } from "vitest";
import { LIBRARY_TOOLS, TOOL_GROUPS, groupName, isLibraryToolOpen } from "../catalogue";

describe("Tool Library catalogue", () => {
  it("has exactly the seven tools, in order, with unique keys", () => {
    expect(LIBRARY_TOOLS.map((t) => t.key)).toEqual(["website-builder", "logo-maker", "seo-aeo-geo", "ai-video", "short-video-reels", "thumbnail-generator", "ai-voice-assistant"]);
    expect(new Set(LIBRARY_TOOLS.map((t) => t.key)).size).toBe(7);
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
    const LIVE = ["website-builder", "logo-maker", "seo-aeo-geo"];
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
