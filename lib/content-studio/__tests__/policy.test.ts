// Content Studio — Policy Guard (plan §8, §16): banned topics/claims, risky absolutes,
// platform limits, link safety, hashtag rules, AI-content labelling.
import { describe, expect, it } from "vitest";
import { PLATFORM_LIMITS, policyAllowsPublish, runPolicyGuard } from "@/lib/content-studio/policy";
import type { BrandProfile, PostVariant } from "@/lib/content-studio/types";

const brand: BrandProfile = {
  portalId: "p1",
  industry: "dental",
  audience: "families",
  voice: "warm",
  bannedTopics: ["politics"],
  bannedClaims: ["cheapest in town"],
  hashtags: ["#dental"],
  ctaDefaults: ["Book"],
  languages: ["en"],
  learnings: [],
  updatedAt: 0,
};

function variant(overrides: Partial<PostVariant> = {}): Pick<PostVariant, "caption" | "hashtags" | "platform" | "format" | "cta" | "extra"> {
  return {
    caption: "A friendly post about dental care with a soft ask.",
    hashtags: ["#dental", "#tips"],
    platform: "facebook",
    format: "image",
    cta: "Book a checkup",
    extra: {},
    ...overrides,
  };
}

describe("runPolicyGuard", () => {
  it("passes clean copy", () => {
    const result = runPolicyGuard({ variant: variant(), brand });
    expect(result.status).toBe("pass");
    expect(policyAllowsPublish(result)).toBe(true);
  });

  it("hard-fails banned topics and brand-banned claims", () => {
    const topic = runPolicyGuard({ variant: variant({ caption: "Our take on local politics and teeth" }), brand });
    expect(topic.status).toBe("failed");
    expect(topic.reasons.join(" ")).toContain("Banned topic");

    const claim = runPolicyGuard({ variant: variant({ caption: "We are the cheapest in town!" }), brand });
    expect(claim.status).toBe("failed");
  });

  it("flags risky absolute claims as warnings", () => {
    const result = runPolicyGuard({ variant: variant({ caption: "This treatment is guaranteed to work, 100% effective!" }), brand });
    expect(result.status).toBe("flagged");
    expect(result.issues.some((i) => i.rule === "risky_claim")).toBe(true);
    expect(policyAllowsPublish(result)).toBe(true); // flagged may publish after approval
  });

  it("enforces per-platform caption and hashtag limits", () => {
    const long = runPolicyGuard({
      variant: variant({ platform: "gbp", caption: "x".repeat(1600), hashtags: [], cta: "Learn more" }),
      brand,
    });
    expect(long.status).toBe("failed");
    expect(long.issues.some((i) => i.rule === "caption_too_long")).toBe(true);

    const manyTags = runPolicyGuard({
      variant: variant({ platform: "instagram", hashtags: Array.from({ length: PLATFORM_LIMITS.instagram.hashtagMax + 1 }, (_, i) => `#tag${i}`) }),
      brand,
    });
    expect(manyTags.status).toBe("failed");
    expect(manyTags.issues.some((i) => i.rule === "too_many_hashtags")).toBe(true);
  });

  it("checks link safety (https + high-risk TLDs)", () => {
    const insecure = runPolicyGuard({ variant: variant({ caption: "See http://example.com for details" }), brand });
    expect(insecure.issues.some((i) => i.rule === "insecure_link")).toBe(true);

    const risky = runPolicyGuard({ variant: variant({ caption: "Claim your prize at https://spam.example.click now" }), brand });
    expect(risky.status).toBe("failed");
    expect(risky.issues.some((i) => i.rule === "unsafe_link")).toBe(true);
  });

  it("requires media-driven niceties on Instagram and CTAs on GBP", () => {
    const ig = runPolicyGuard({ variant: variant({ platform: "instagram", format: "image", extra: {} }), brand });
    expect(ig.issues.some((i) => i.rule === "missing_alt_text")).toBe(true);

    const gbp = runPolicyGuard({ variant: variant({ platform: "gbp", cta: "", extra: {} }), brand });
    expect(gbp.issues.some((i) => i.rule === "gbp_no_cta")).toBe(true);
  });

  it("flags missing AI labels for generated media", () => {
    const unlabelled = runPolicyGuard({ variant: variant(), brand, generatedMedia: true });
    expect(unlabelled.issues.some((i) => i.rule === "ai_label")).toBe(true);

    const labelled = runPolicyGuard({ variant: variant({ caption: "Great smiles! (AI-generated image)" }), brand, generatedMedia: true });
    expect(labelled.issues.some((i) => i.rule === "ai_label")).toBe(false);
  });

  it("policyAllowsPublish blocks failed, allows pass and flagged", () => {
    expect(policyAllowsPublish({ status: "failed", issues: [], reasons: [] })).toBe(false);
    expect(policyAllowsPublish({ status: "flagged", issues: [], reasons: [] })).toBe(true);
    expect(policyAllowsPublish({ status: "pass", issues: [], reasons: [] })).toBe(true);
  });
});
