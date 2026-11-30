// Client Portals — the Snapshot Templates gallery (Select Snapshot Template,
// Template.png): Blank Snapshot + the 123 business templates.

import { describe, expect, it } from "vitest";
import { BLANK_SNAPSHOT_ID, SYSTEM_SNAPSHOTS, validateSnapshot } from "@/lib/client-portals/snapshots";
import { TEMPLATE_SEEDS, VIBE_PRESETS } from "@/lib/client-portals/templates";

describe("Snapshot Templates gallery", () => {
  it("is Blank Snapshot + 123 templates, in gallery order", () => {
    expect(SYSTEM_SNAPSHOTS[0].id).toBe(BLANK_SNAPSHOT_ID);
    expect(TEMPLATE_SEEDS).toHaveLength(123);
    expect(SYSTEM_SNAPSHOTS).toHaveLength(124);
  });

  it("keeps the blank snapshot sample-data free with its + artwork", () => {
    const blank = SYSTEM_SNAPSHOTS[0];
    expect(blank.name).toBe("Blank Snapshot");
    expect(blank.configJson.catalog).toBeUndefined();
    expect(blank.thumbnailUrl).toBe("/snapshot-thumbs/blank.png");
  });

  it("names every template exactly as the reference sheet, in order and unique", () => {
    const names = TEMPLATE_SEEDS.map((s) => s.name);
    expect(new Set(names).size).toBe(123);
    expect(names[0]).toBe("Accounting Firm");
    expect(names[9]).toBe("Bakery");
    expect(names[122]).toBe("Yoga");
  });

  it("gives every template a stable id and its cropped gallery artwork", () => {
    SYSTEM_SNAPSHOTS.slice(1).forEach((s, i) => {
      const n = String(i + 1).padStart(3, "0");
      expect(s.id).toBe(`snap_tpl_${n}`);
      expect(s.thumbnailUrl).toBe(`/snapshot-thumbs/tpl-${n}.png`);
      expect(s.configJson.thumbnail).toBe(s.thumbnailUrl);
    });
  });

  it("uses only the reference chip vocabulary (glitches normalized)", () => {
    const chips = [...new Set(TEMPLATE_SEEDS.map((s) => s.chip))].sort();
    expect(chips).toEqual([
      "Automotive",
      "Beauty & Fashion",
      "Business Coaching & Consulting",
      "Creative",
      "Finance",
      "Health & Wellness",
      "Home Services",
      "Insurance",
      "Legal",
      "Marketing Agency",
      "Medical",
      "Other",
      "Real Estate",
      "Restaurant & Bar",
      "Travel & Hospitality",
    ]);
  });

  it("every generated config passes snapshot validation", () => {
    for (const s of SYSTEM_SNAPSHOTS) {
      const result = validateSnapshot(s.configJson);
      expect(result.ok, `${s.name} should validate`).toBe(true);
    }
  });

  it("seeds each template with sample data, a WhatsApp greeting and {{business_name}}", () => {
    for (const s of SYSTEM_SNAPSHOTS.slice(1)) {
      expect(s.configJson.catalog?.categories.length).toBeGreaterThan(0);
      expect(s.configJson.catalog?.categories.every((c) => c.items.length > 0)).toBe(true);
      expect(s.configJson.whatsapp.greeting).toContain("{{business_name}}");
      expect(s.configJson.app.name).toBe("{{business_name}}");
    }
  });

  it("references only known vibes", () => {
    for (const seed of TEMPLATE_SEEDS) expect(VIBE_PRESETS[seed.vibe]).toBeTruthy();
  });
});
