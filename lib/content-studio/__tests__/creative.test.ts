// Content Studio — flyer + viral reel on the draft's topic (creative.ts / creative-gen.ts).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildBrief, flyerSvg, reelScenes, wrap } from "@/lib/content-studio/creative";
import { generateCreativesForItem, markCreativeWorking } from "@/lib/content-studio/creative-gen";
import { draftFromIdea } from "@/lib/content-studio/generation";
import { defaultBrandProfile, defaultSettings, listItemVariants, mutateCsDb, uid } from "@/lib/content-studio/store";
import { validateMediaSpec } from "@/lib/content-studio/media";
import type { ContentIdea } from "@/lib/content-studio/types";

let dir: string;
const saved: Record<string, string | undefined> = {};
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "cs-creative-"));
  for (const k of ["CONTENT_STUDIO_STORE_PATH", "UPLOAD_DIR", "PORTALS_STORE_PATH"]) saved[k] = process.env[k];
  process.env.CONTENT_STUDIO_STORE_PATH = path.join(dir, "store.json");
  process.env.PORTALS_STORE_PATH = path.join(dir, "portals.json");
  process.env.UPLOAD_DIR = path.join(dir, "uploads");
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  rmSync(dir, { recursive: true, force: true });
});

const TOPIC = "What should I ask before hiring a Salon & Beauty provider?";

describe("creative direction (pure)", () => {
  const brief = buildBrief({
    businessName: "New Look Beauty Parlor",
    topic: TOPIC,
    caption: "Most people get this wrong.\n\npractical checklist — Ongoing demand in this niche this week.\n\nAlways ask about patch tests before colour services.",
    angle: "Hygiene and product brands matter",
    city: "Murshidabad",
    phone: "+91 98300 11111",
  });

  it("puts the topic on the flyer and drops draft boilerplate", () => {
    expect(brief.headline).toMatch(/Salon & Beauty Provider\?$/);
    expect(brief.points.join(" ")).not.toMatch(/ongoing demand|practical checklist|most people/i);
    expect(brief.points).toContain("Hygiene and product brands matter");
    expect(brief.points.length).toBeGreaterThanOrEqual(2);
  });

  it("escapes text and keeps the flyer valid SVG at the feed and GBP sizes", () => {
    const svg = flyerSvg({ ...brief, businessName: "Tom & <Jerry>" }, 1080, 1350);
    expect(svg).toContain("TOM &amp; &lt;JERRY&gt;");
    expect(svg).toContain('width="1080" height="1350"');
    expect(flyerSvg(brief, 1200, 900)).toContain('viewBox="0 0 1200 900"');
  });

  it("builds a hook → points → CTA reel in 9:16 of reasonable length", () => {
    const scenes = reelScenes(brief);
    expect(scenes).toHaveLength(2 + brief.points.length);
    expect(scenes[0].svg).toContain("Salon");
    expect(scenes.at(-1)!.svg).toContain("WhatsApp");
    const secs = scenes.reduce((n, s) => n + s.seconds, 0);
    expect(secs).toBeGreaterThanOrEqual(8);
    expect(secs).toBeLessThanOrEqual(30);
  });

  it("wraps long headlines within the line limit", () => {
    const lines = wrap("one two three four five six seven eight nine ten eleven twelve", 60, 500, 3);
    expect(lines.length).toBeLessThanOrEqual(3);
  });

  it("accepts 9:16 video but still rejects a 9:16 image on Instagram", () => {
    expect(validateMediaSpec({ type: "video", bytes: 1e6, width: 1080, height: 1920, durationMs: 12000 }, "instagram").ok).toBe(true);
    expect(validateMediaSpec({ type: "image", bytes: 1e6, width: 1080, height: 1920, durationMs: null }, "instagram").ok).toBe(false);
  });
});

describe("generateCreativesForItem", () => {
  function seed(): { itemId: string } {
    const idea = mutateCsDb((db) => {
      db.settings.push(defaultSettings("p1"));
      db.brandProfiles.push({ ...defaultBrandProfile("p1"), ctaDefaults: ["Message us on WhatsApp"] });
      const i: ContentIdea = { id: uid("idea"), researchRunId: null, portalId: "p1", lens: "audience_questions", topic: TOPIC, audienceQuestion: TOPIC, whyNow: "", angle: "Ask about hygiene", sourceUrls: [], bestPlatforms: ["facebook", "instagram", "gbp", "linkedin"], formatSuggestion: "image", score: 80, status: "new", createdAt: Date.now() };
      db.ideas.push(i);
      return i;
    });
    return { itemId: idea.id };
  }
  const fakePng = async (_s: string, w: number, h: number) => Buffer.from(`PNG${w}x${h}`);
  const fakeMp4 = async () => ({ bytes: Buffer.from("MP4"), width: 1080, height: 1920, durationMs: 12000 });

  it("gives Facebook and Instagram the reel only, and flyers to Google Business and LinkedIn", async () => {
    const { itemId: ideaId } = seed();
    const r = await draftFromIdea("p1", ideaId, { platforms: ["facebook", "instagram", "gbp", "linkedin"] });
    if (!r.ok || !r.item) throw new Error("draft failed");
    const out = await generateCreativesForItem("p1", r.item.id, { renderers: { png: fakePng as never, mp4: fakeMp4 as never } });
    expect(out).toMatchObject({ flyers: 2, video: true });
    const vs = mutateCsDb((db) => listItemVariants(db, r.item!.id, "p1"));
    const media = mutateCsDb((db) => db.media);
    for (const v of vs) {
      const types = v.mediaIds.map((id) => media.find((m) => m.id === id)!.type);
      const social = v.platform === "facebook" || v.platform === "instagram";
      expect(types.includes("image")).toBe(!social);
      expect(types.includes("video")).toBe(social);
      expect(v.extra.creative?.status).toBe("ready");
    }
    expect(vs.find((v) => v.platform === "instagram")!.format).toBe("reel");
    expect(vs.find((v) => v.platform === "facebook")!.format).toBe("reel");
    expect(media.every((m) => m.source === "generated")).toBe(true);
  });

  it("records why when the reel engine is missing (Facebook never falls back to a flyer)", async () => {
    const { itemId: ideaId } = seed();
    const r = await draftFromIdea("p1", ideaId, { platforms: ["facebook"] });
    if (!r.ok || !r.item) throw new Error("draft failed");
    const out = await generateCreativesForItem("p1", r.item.id, {
      renderers: { png: fakePng as never, mp4: (async () => { throw new Error("boom"); }) as never },
    });
    expect(out.video).toBe(false);
    const v = mutateCsDb((db) => listItemVariants(db, r.item!.id, "p1"))[0];
    expect(v.mediaIds).toHaveLength(0);
    expect(v.extra.creative?.note).toMatch(/Video/);
  });

  it("does not start a second run while one is in flight", async () => {
    const { itemId: ideaId } = seed();
    const r = await draftFromIdea("p1", ideaId, { platforms: ["facebook"] });
    if (!r.ok || !r.item) throw new Error("draft failed");
    expect(markCreativeWorking("p1", r.item.id)).toBe(true);
    expect(markCreativeWorking("p1", r.item.id)).toBe(false);
  });
});
