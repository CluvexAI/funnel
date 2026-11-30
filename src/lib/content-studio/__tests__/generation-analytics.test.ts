// Content Studio — generation (plan §8), analytics loop (plan §11) and smart slots
// (plan §9). Uses the store env seam and the deterministic builtin engines.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { draftFromIdea, statusAfterDraft } from "@/lib/content-studio/generation";
import { mutateCsDb, getCsDb, defaultSettings, defaultBrandProfile, uid, listItemVariants, findItem } from "@/lib/content-studio/store";
import { scorecard, weeklyLearnings, preferredHours, monthlyReport } from "@/lib/content-studio/analytics";
import { nextSlots, zonedParts, formatInTz, slotLabel } from "@/lib/content-studio/slots";
import type { ContentIdea, PostMetric, PostVariant } from "@/lib/content-studio/types";

let dir: string;
let previous: string | undefined;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "cs-gen-"));
  previous = process.env.CONTENT_STUDIO_STORE_PATH;
  process.env.CONTENT_STUDIO_STORE_PATH = path.join(dir, "store.json");
});

afterEach(() => {
  if (previous === undefined) delete process.env.CONTENT_STUDIO_STORE_PATH;
  else process.env.CONTENT_STUDIO_STORE_PATH = previous;
  rmSync(dir, { recursive: true, force: true });
});

function seedIdea(portalId = "p1"): ContentIdea {
  return mutateCsDb((db) => {
    db.settings.push({ ...defaultSettings(portalId), timezone: "Europe/Berlin" });
    db.brandProfiles.push({
      ...defaultBrandProfile(portalId),
      industry: "family dental clinic",
      audience: "young families",
      hashtags: ["#dentalcare", "#berlin"],
      ctaDefaults: ["Book a checkup"],
    });
    const idea: ContentIdea = {
      id: uid("idea"),
      researchRunId: null,
      portalId,
      lens: "audience_questions",
      topic: "How often should kids see a dentist?",
      audienceQuestion: "How often should kids see a dentist?",
      whyNow: "Back-to-school season is here.",
      angle: "practical checklist for parents",
      sourceUrls: ["https://example.com"],
      bestPlatforms: ["facebook", "instagram", "gbp"],
      formatSuggestion: "image",
      score: 80,
      status: "new",
      createdAt: Date.now(),
    };
    db.ideas.push(idea);
    return idea;
  });
}

describe("statusAfterDraft (autonomy handling)", () => {
  it("holds failed policy and never auto-approves under approve_then_publish", () => {
    expect(statusAfterDraft(false, "autonomous")).toBe("pending_approval");
    expect(statusAfterDraft(true, "autonomous")).toBe("approved");
    expect(statusAfterDraft(true, "approve_then_publish")).toBe("pending_approval");
    expect(statusAfterDraft(true, "draft_only")).toBe("drafted");
  });
});

describe("draftFromIdea", () => {
  it("fans one idea out into platform-native variants with policy verdicts", async () => {
    const idea = seedIdea();
    const result = await draftFromIdea("p1", idea.id, { platforms: ["facebook", "instagram", "gbp"] });
    expect(result.ok).toBe(true);
    expect(result.item).not.toBeNull();
    expect(result.variants).toHaveLength(3);

    const platforms = result.variants.map((v) => v.platform).sort();
    expect(platforms).toEqual(["facebook", "gbp", "instagram"]);

    const ig = result.variants.find((v) => v.platform === "instagram")!;
    expect(ig.caption.length).toBeGreaterThan(20);
    expect(ig.hashtags.length).toBeGreaterThan(0);
    expect(ig.extra.altText).toBeTruthy();
    expect(ig.extra.reelScript?.shots.length).toBeGreaterThan(0);

    const gbp = result.variants.find((v) => v.platform === "gbp")!;
    expect(gbp.caption.length).toBeLessThanOrEqual(1500);
    expect(gbp.extra.gbpPostType).toBeTruthy();

    const fb = result.variants.find((v) => v.platform === "facebook")!;
    expect(fb.caption).toContain("?"); // question hook

    // Item rolled up to the strictest variant status (pending approval here).
    expect(result.item!.status).toBe("pending_approval");
    // Idea marked as drafted.
    expect(getCsDb().ideas.find((i) => i.id === idea.id)?.status).toBe("drafted");
  });

  it("is idempotent — drafting the same idea twice does not duplicate the item", async () => {
    const idea = seedIdea();
    const first = await draftFromIdea("p1", idea.id);
    const second = await draftFromIdea("p1", idea.id);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(getCsDb().calendarItems.filter((i) => i.ideaId === idea.id)).toHaveLength(1);
  });

  it("scopes by tenant — a foreign portal cannot draft someone else's idea", async () => {
    const idea = seedIdea();
    const result = await draftFromIdea("p2", idea.id);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("not found");
  });
});

describe("analytics loop (plan §11)", () => {
  function seedMetrics(portalId: string) {
    mutateCsDb((db) => {
      if (!db.brandProfiles.some((b) => b.portalId === portalId)) db.brandProfiles.push(defaultBrandProfile(portalId));
      if (!db.settings.some((s) => s.portalId === portalId)) db.settings.push(defaultSettings(portalId));
      const item = {
        id: uid("cal"),
        portalId,
        ideaId: null,
        title: "Kids dental checklist",
        scheduledAt: Date.UTC(2026, 10, 2, 9, 0),
        status: "published" as const,
        autonomyLevel: "approve_then_publish" as const,
        campaign: "",
        notes: "",
        createdBy: "owner",
        createdAt: 1,
        updatedAt: 1,
      };
      db.calendarItems.push(item);
      const variant: PostVariant = {
        id: uid("pv"),
        calendarItemId: item.id,
        portalId,
        platform: "instagram",
        connectionId: null,
        format: "carousel",
        caption: "Kids dental checklist",
        hashtags: [],
        cta: "",
        mediaIds: [],
        policyStatus: "pass",
        policyReasons: [],
        status: "published",
        externalPostId: "sandbox_instagram_1",
        permalink: "https://x",
        error: "",
        publishedAt: Date.UTC(2026, 10, 2, 9, 0),
        extra: { hookType: "curiosity" },
        updatedAt: 1,
      };
      db.variants.push(variant);
      const metric: PostMetric = {
        id: uid("met"),
        postVariantId: variant.id,
        portalId,
        capturedAt: Date.now(),
        window: "7d",
        reach: 1200,
        impressions: 1800,
        engagement: 220,
        clicks: 40,
        videoViews: 10,
        shares: 12,
        saves: 30,
        calls: 0,
        directionRequests: 0,
      };
      db.metrics.push(metric);
    });
  }

  it("scorecard aggregates totals and highlights winners", () => {
    seedMetrics("p1");
    const card = scorecard("p1");
    expect(card.totals.reach).toBe(1200);
    expect(card.bestFormat).toBe("carousel");
    expect(card.byPlatform.instagram.posts).toBe(1);
    expect(card.posts[0].title).toBe("Kids dental checklist");
    expect(card.bestHour).not.toBeNull();
  });

  it("weekly learnings write back into the brand profile (fed to prompts)", () => {
    seedMetrics("p1");
    const learnings = weeklyLearnings("p1");
    expect(learnings.length).toBeGreaterThan(0);
    const brand = getCsDb().brandProfiles.find((b) => b.portalId === "p1")!;
    expect(brand.learnings.length).toBeGreaterThan(0);
    expect(brand.learnings[0].source).toBe("weekly");
  });

  it("preferredHours derives from engagement and falls back cleanly", () => {
    expect(preferredHours("empty-portal", [9, 13])).toEqual([9, 13]);
    seedMetrics("p1");
    expect(preferredHours("p1")).toContain(9);
  });

  it("monthly report summarises published posts", () => {
    seedMetrics("p1");
    const report = monthlyReport("p1", Date.UTC(2026, 10, 15));
    expect(report.publishedPosts).toBe(1);
    expect((report.byPlatform as Record<string, number>).instagram).toBe(1);
  });
});

describe("smart slots + timezone handling (plan §9)", () => {
  it("produces slots inside the window on allowed days", () => {
    const window = { days: [1, 2, 3, 4, 5], startHour: 9, endHour: 18 };
    const from = Date.UTC(2026, 10, 2, 8, 0); // Monday
    const slots = nextSlots(from, window, "Europe/Berlin", 3, [10, 15]);
    expect(slots).toHaveLength(3);
    for (const slot of slots) {
      const { hour, weekday } = zonedParts(slot, "Europe/Berlin");
      expect([10, 15]).toContain(hour);
      expect([1, 2, 3, 4, 5]).toContain(weekday);
    }
    expect(slots[0]).toBeGreaterThan(from);
  });

  it("formats and labels times in the requested timezone", () => {
    const at = Date.UTC(2026, 10, 3, 12, 0);
    expect(formatInTz(at, "Asia/Kolkata")).toContain("17:30");
    expect(slotLabel(at, "UTC")).toMatch(/\d{2}:\d{2}/);
    expect(zonedParts(at, "UTC").hour).toBe(12);
    expect(zonedParts(at, "Asia/Kolkata").hour).toBe(17);
  });
});
