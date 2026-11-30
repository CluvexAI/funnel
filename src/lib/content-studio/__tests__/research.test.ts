// Content Studio — research pipeline: schema validation, dedupe, scoring (plan §7, §16).
import { describe, expect, it } from "vitest";
import {
  dedupeIdeas,
  scoreIdea,
  similarity,
  tokenize,
  validateIdea,
  monthStamp,
  type ResearchIdeaShape,
} from "@/lib/content-studio/research";
import type { BrandProfile } from "@/lib/content-studio/types";

const brand: BrandProfile = {
  portalId: "p1",
  industry: "family dental clinic",
  audience: "young families in Berlin",
  voice: "warm, practical",
  bannedTopics: [],
  bannedClaims: [],
  hashtags: ["#dentalcare"],
  ctaDefaults: ["Book a consult"],
  languages: ["en"],
  learnings: [],
  updatedAt: 0,
};

function idea(overrides: Partial<ResearchIdeaShape> = {}): ResearchIdeaShape {
  return {
    topic: "How often should kids see a dentist?",
    audience_question: "How often should kids see a dentist?",
    why_now: "This week parents are asking about back-to-school checkups.",
    suggested_angle: "practical checklist",
    best_platforms: ["facebook", "instagram"],
    format_suggestion: "image",
    source_urls: ["https://example.com/survey"],
    ...overrides,
  };
}

describe("validateIdea", () => {
  it("accepts a well-formed idea and normalises platforms", () => {
    const parsed = validateIdea({
      topic: "Tooth fairy economics",
      audience_question: "What do parents ask?",
      why_now: "trending this week",
      suggested_angle: "myth vs reality",
      best_platforms: ["FB", "insta", "google"],
      format_suggestion: "carousel",
      source_urls: ["https://example.com/a"],
    });
    expect(parsed).not.toBeNull();
    expect(parsed!.best_platforms).toEqual(["facebook", "instagram", "gbp"]);
    expect(parsed!.format_suggestion).toBe("carousel");
  });

  it("rejects malformed rows (missing topic, wrong types)", () => {
    expect(validateIdea(null)).toBeNull();
    expect(validateIdea({})).toBeNull();
    expect(validateIdea({ topic: 123 })).toBeNull();
    expect(validateIdea({ topic: "x".repeat(400) })).toBeNull();
  });

  it("filters non-http source urls and falls back to valid platforms", () => {
    const parsed = validateIdea({
      topic: "Valid topic",
      source_urls: ["ftp://bad", "javascript:alert(1)", "https://ok.example"],
      best_platforms: ["tiktok", "pinterest"],
    });
    expect(parsed!.source_urls).toEqual(["https://ok.example"]);
    expect(parsed!.best_platforms).toEqual(["facebook", "instagram", "gbp"]);
    expect(parsed!.format_suggestion).toBe("image");
  });
});

describe("dedupeIdeas", () => {
  it("drops near-duplicates against history and within the batch", () => {
    const batch = [
      idea(),
      idea({ topic: "How often should kids see a dentist?", audience_question: "" }),
      idea({ topic: "Completely different: flossing water picks explained", audience_question: "" }),
    ];
    const kept = dedupeIdeas(batch, [{ topic: "How often should kids visit a dentist for checkups" }]);
    expect(kept).toHaveLength(1);
    expect(kept[0].topic).toContain("flossing");
  });

  it("keeps distinct topics", () => {
    const kept = dedupeIdeas(
      [idea(), idea({ topic: "Emergency toothache relief at home", audience_question: "" })],
      [],
    );
    expect(kept).toHaveLength(2);
  });
});

describe("scoring + tokens", () => {
  it("scores ideas with questions, citations and brand overlap higher", () => {
    const weak = scoreIdea(idea({ audience_question: "", source_urls: [], why_now: "", topic: "zzz generic" }), brand, []);
    const strong = scoreIdea(idea(), brand, ["dental checkups are a winner"]);
    expect(strong).toBeGreaterThan(weak);
    expect(strong).toBeGreaterThan(60);
  });

  it("tokenize drops stopwords and short tokens", () => {
    expect(tokenize("the best dental care tips")).toEqual(new Set(["dental", "care", "tips"]));
  });

  it("similarity is symmetric and bounded", () => {
    const a = "dental care tips for kids";
    const b = "dental tips for children";
    expect(similarity(a, b)).toBeCloseTo(similarity(b, a), 5);
    expect(similarity(a, b)).toBeGreaterThan(0.3);
    expect(similarity(a, "unrelated gardening")).toBe(0);
  });

  it("monthStamp formats YYYY-MM in UTC", () => {
    expect(monthStamp(Date.UTC(2026, 10, 3))).toBe("2026-11");
  });
});
