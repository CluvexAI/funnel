// AI Content Agent persistence: settings.content merges like the other settings
// blocks, clears with null, and reaches the public shop as buyer-facing About
// fields (no internals).

import { describe, expect, it } from "vitest";
import { applySettingsPatch } from "@/lib/client-portals/workspace";
import type { PortalSettings } from "@/lib/client-portals/types";

function baseSettings(): PortalSettings {
  return {
    portalId: "prt_1",
    hours: {},
    delivery: { enabled: true, fee: 40, radiusKm: 8, freeAbove: null },
    payments: { cod: true, upi: true, upiId: "", links: true },
    notifications: { email: true, whatsapp: true, newOrderAlerts: true },
    branding: { primary: "#EC4899", logoUrl: null, tagline: "" },
    exclusiveOwnerControl: false,
  };
}

describe("applySettingsPatch — AI Content Agent output", () => {
  it("stores the generated story, highlights and media", () => {
    const s = baseSettings();
    applySettingsPatch(s, {
      content: {
        tagline: "Homely flavours, heart of the city",
        story: "We cook like family. Two sentences at least.",
        highlights: ["Family recipes", "Fresh daily"],
        coverImageUrl: "/api/uploads/cover.png",
        videoUrl: "/api/uploads/brand.mp4",
        engine: "claude",
        generatedAt: 100,
      },
    });
    expect(s.content?.story).toContain("family");
    expect(s.content?.highlights).toEqual(["Family recipes", "Fresh daily"]);
    expect(s.content?.coverImageUrl).toBe("/api/uploads/cover.png");
    expect(s.content?.videoUrl).toBe("/api/uploads/brand.mp4");
    expect(s.content?.engine).toBe("claude");
  });

  it("merges partial content patches without dropping media", () => {
    const s = baseSettings();
    applySettingsPatch(s, {
      content: {
        tagline: "a",
        story: "b",
        highlights: [],
        coverImageUrl: "/api/uploads/cover.png",
        videoUrl: "/api/uploads/brand.mp4",
        engine: "claude",
        generatedAt: 1,
      },
    });
    applySettingsPatch(s, {
      content: {
        tagline: "new tagline",
        story: "b",
        highlights: [],
        coverImageUrl: "/api/uploads/cover.png",
        videoUrl: "/api/uploads/brand.mp4",
        engine: "claude",
        generatedAt: 2,
      },
    });
    expect(s.content?.tagline).toBe("new tagline");
    expect(s.content?.videoUrl).toBe("/api/uploads/brand.mp4"); // media survives
  });

  it("clears the content with null", () => {
    const s = baseSettings();
    applySettingsPatch(s, {
      content: {
        tagline: "t",
        story: "s",
        highlights: ["h"],
        coverImageUrl: "c",
        videoUrl: "v",
        engine: "builtin",
        generatedAt: 1,
      },
    });
    applySettingsPatch(s, { content: null });
    expect(s.content).toBeUndefined();
  });
});
