// Content Studio — Policy Guard (plan §8). Runs at draft time and again before publish.
// Pure functions only: brand-profile rules (banned topics/claims), regulated-industry
// claim checks, link safety, per-platform caption/hashtag limits, and AI-content
// labelling. Failing items go to pending_approval with the reason — never straight to
// publish.

import type { BrandProfile, Platform, PostVariant, PolicyStatus } from "./types";

export interface PolicyIssue {
  severity: "warn" | "error";
  rule: string;
  message: string;
}

export interface PolicyResult {
  status: PolicyStatus;
  issues: PolicyIssue[];
  reasons: string[];
}

/** Platform hard limits (plan §5, §5.2 — verify against current docs at build). */
export const PLATFORM_LIMITS: Record<Platform, { captionMax: number; hashtagMax: number; captionMin: number }> = {
  facebook: { captionMax: 63206, hashtagMax: 30, captionMin: 1 },
  instagram: { captionMax: 2200, hashtagMax: 30, captionMin: 1 },
  gbp: { captionMax: 1500, hashtagMax: 10, captionMin: 1 },
  linkedin: { captionMax: 3000, hashtagMax: 5, captionMin: 1 },
};

/** Claims that trip regulated-industry / advertising rules when used as absolutes. */
const RISKY_CLAIMS = [
  "guaranteed",
  "guarantee",
  "100% effective",
  "risk-free",
  "risk free",
  "no side effects",
  "cure",
  "cures",
  "miracle",
  "instant results",
  "best in the world",
  "#1 in",
  "no. 1 in",
  "completely safe",
  "medical grade",
  "fda approved",
  "clinically proven",
];

const URL_RE = /(https?:\/\/[^\s)]+)|(www\.[^\s)]+)/gi;

const UNSAFE_TLDS = [".ru", ".top", ".xyz", ".click", ".gq", ".tk", ".ml"];

export function findLinks(text: string): string[] {
  return text.match(URL_RE) ?? [];
}

function normalize(s: string): string {
  return s.toLowerCase();
}

export function runPolicyGuard(input: {
  variant: Pick<PostVariant, "caption" | "hashtags" | "platform" | "format" | "cta" | "extra">;
  brand: BrandProfile;
  /** True when media attached to the variant was AI-generated. */
  generatedMedia?: boolean;
}): PolicyResult {
  const { variant, brand } = input;
  const issues: PolicyIssue[] = [];
  const caption = variant.caption ?? "";
  const lower = normalize(caption);
  const limits = PLATFORM_LIMITS[variant.platform];

  // 1. Banned topics and claims from the brand profile.
  for (const topic of brand.bannedTopics) {
    const t = topic.trim();
    if (t && lower.includes(normalize(t))) {
      issues.push({ severity: "error", rule: "banned_topic", message: `Banned topic "${t}" appears in the caption.` });
    }
  }
  for (const claim of brand.bannedClaims) {
    const c = claim.trim();
    if (c && lower.includes(normalize(c))) {
      issues.push({ severity: "error", rule: "banned_claim", message: `Banned claim "${c}" appears in the caption.` });
    }
  }

  // 2. Regulated claim absolutes (always checked, in addition to the brand's own list).
  for (const claim of RISKY_CLAIMS) {
    if (lower.includes(claim)) {
      issues.push({
        severity: "warn",
        rule: "risky_claim",
        message: `Absolute/regulated claim "${claim}" — soften or qualify it before approval.`,
      });
    }
  }

  // 3. Caption limits per platform.
  if (caption.trim().length < limits.captionMin) {
    issues.push({ severity: "error", rule: "caption_empty", message: `${variant.platform} caption is empty.` });
  }
  if (caption.length > limits.captionMax) {
    issues.push({
      severity: "error",
      rule: "caption_too_long",
      message: `Caption ${caption.length} chars exceeds the ${variant.platform} limit of ${limits.captionMax}.`,
    });
  }

  // 4. Hashtag rules.
  const tags = variant.hashtags ?? [];
  if (tags.length > limits.hashtagMax) {
    issues.push({
      severity: "error",
      rule: "too_many_hashtags",
      message: `${tags.length} hashtags exceeds the ${variant.platform} limit of ${limits.hashtagMax}.`,
    });
  }
  for (const tag of tags) {
    if (!/^#[\p{L}\p{N}_]+$/u.test(tag)) {
      issues.push({ severity: "warn", rule: "hashtag_format", message: `Hashtag "${tag}" is not a plain hashtag.` });
    }
    if (brand.bannedTopics.some((t) => t && normalize(tag).includes(normalize(t)))) {
      issues.push({ severity: "error", rule: "banned_topic", message: `Hashtag "${tag}" touches a banned topic.` });
    }
  }

  // 5. Link safety.
  for (const link of findLinks(caption)) {
    const lowerLink = link.toLowerCase();
    if (lowerLink.startsWith("http://") && !lowerLink.startsWith("http://localhost")) {
      issues.push({ severity: "warn", rule: "insecure_link", message: `Link "${link}" is not https.` });
    }
    if (UNSAFE_TLDS.some((tld) => lowerLink.includes(tld))) {
      issues.push({ severity: "error", rule: "unsafe_link", message: `Link "${link}" uses a high-risk TLD.` });
    }
    if (variant.extra?.linkUrl && !/^https:\/\//i.test(variant.extra.linkUrl)) {
      issues.push({ severity: "error", rule: "unsafe_link", message: `CTA link "${variant.extra.linkUrl}" must be https.` });
    }
  }

  // 6. Platform-specific requirements.
  if (variant.platform === "gbp") {
    if (!variant.cta && !variant.extra?.ctaButton) {
      issues.push({ severity: "warn", rule: "gbp_no_cta", message: "GBP posts perform best with a CTA button." });
    }
  }
  if ((variant.platform === "facebook" || variant.platform === "instagram") && variant.format !== "video" && variant.format !== "reel") {
    issues.push({ severity: "error", rule: "video_required", message: `${variant.platform === "facebook" ? "Facebook" : "Instagram"} posts must be a video or reel.` });
  }
  if (variant.platform === "instagram" && variant.format === "image" && !variant.extra?.altText) {
    issues.push({ severity: "warn", rule: "missing_alt_text", message: "Instagram image is missing alt text." });
  }

  // 7. AI-content labelling where media is generated (plan §8).
  if (input.generatedMedia && !/ai.generated|ai-generated|#aimade|generated with ai/i.test(caption)) {
    issues.push({
      severity: "warn",
      rule: "ai_label",
      message: "Media is AI-generated — add an AI-content label to the caption where required.",
    });
  }

  const hasError = issues.some((i) => i.severity === "error");
  const hasWarn = issues.some((i) => i.severity === "warn");
  const status: PolicyStatus = hasError ? "failed" : hasWarn ? "flagged" : "pass";
  return {
    status,
    issues,
    reasons: issues.map((i) => `${i.severity}: ${i.message}`),
  };
}

/** Gate used by the publish worker: only `pass` and `flagged` (owner-approved) may go out. */
export function policyAllowsPublish(result: PolicyResult): boolean {
  return result.status !== "failed";
}
