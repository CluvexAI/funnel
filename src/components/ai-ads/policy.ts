// AI Ads Portal — Policy Guard (plan §5.1 LC-5, §8.1, §9): pure pre-checks on ad copy,
// claims and landing-page compliance. Flags name the offending phrase and offer a rewrite.

import type { CampaignPlan } from "./types";

export type FlagSeverity = "block" | "warn";

export interface PolicyFlag {
  ruleId: string;
  category: string;
  severity: FlagSeverity;
  field: string;
  phrase: string;
  message: string;
  suggestion: string;
}

interface PolicyPattern {
  id: string;
  category: string;
  severity: FlagSeverity;
  pattern: RegExp;
  message: string;
  /** Rewrite target — the matched phrase is replaced with this. */
  rewrite: string | ((phrase: string) => string);
}

const num = String.raw`(?:₹|rs\.?|\$|usd)?\s?[\d,]+(?:\.\d+)?\s?(?:k|lakh|lakhs|crore|crores|lakhs)?`;

export const POLICY_PATTERNS: PolicyPattern[] = [
  {
    id: "earnings-guarantee",
    category: "Earnings / income claims",
    severity: "block",
    pattern: new RegExp(String.raw`\b(?:guaranteed?|sure(?:shot)?|promise[d]?)\b[^.!?]{0,40}\b(?:income|revenue|profit|results?|returns?|earnings?)\b`, "i"),
    message: "Guaranteed income or results claims are prohibited by Meta and Google ad policies.",
    rewrite: "helps you grow your",
  },
  {
    id: "income-amount",
    category: "Earnings / income claims",
    severity: "block",
    pattern: new RegExp(String.raw`\b(?:make|earn|income of)\s+(?:up to\s+)?${num}\b`, "i"),
    message: "Specific income/earnings amounts are treated as misleading earnings claims.",
    rewrite: "grow your monthly revenue with",
  },
  {
    id: "get-rich",
    category: "Earnings / income claims",
    severity: "block",
    pattern: /\b(get rich|financial freedom|quit your job|passive income)\b/i,
    message: "“Get rich” style phrasing is a classic misleading-earnings pattern.",
    rewrite: "build a stronger business",
  },
  {
    id: "guaranteed-outcome",
    category: "Guaranteed outcomes",
    severity: "block",
    pattern: /\b(100\s*%\s*(?:guaranteed|results?|success)|risk[- ]free|guaranteed results?)\b/i,
    message: "Guaranteed outcomes or “risk-free” promises are not allowed.",
    rewrite: "designed to improve your results",
  },
  {
    id: "health-claim",
    category: "Health claims",
    severity: "block",
    pattern: /\b(cure[sd]?|treat(?:s|ment)? for|lose \d+ ?(?:kg|pounds|lbs)|weight loss (?:pill|cure|miracle))\b/i,
    message: "Health outcome claims require special categories and are usually disapproved.",
    rewrite: "supports a healthier routine",
  },
  {
    id: "financial-claim",
    category: "Financial products",
    severity: "warn",
    pattern: /\b(loan approval|credit score (?:fix|repair)|instant loan|no credit check)\b/i,
    message: "Financial-product language triggers the Credit special ad category and extra review.",
    rewrite: "compare financing options",
  },
  {
    id: "personal-attributes",
    category: "Personal attributes",
    severity: "block",
    pattern: /\byou(?:'re| are)\s+(?:broke|in debt|overweight|depressed|struggling|failing|too old|too fat)\b/i,
    message: "Addressing users by personal attributes is prohibited.",
    rewrite: "Many business owners",
  },
  {
    id: "misleading-urgency",
    category: "Misleading urgency",
    severity: "warn",
    pattern: /\b(?:only|last)\s+\d+\s+(?:spots?|hours?|seats?)\s+left\b|\btoday only\b|\bact now before it(?:'s| is) too late\b/i,
    message: "Artificial urgency is frequently flagged as misleading.",
    rewrite: "limited-time offer",
  },
  {
    id: "sensitive-category",
    category: "Restricted content",
    severity: "warn",
    pattern: /\b(casino|gambling|crypto (?:trading|pumps?)|adult)\b/i,
    message: "Restricted category — declare a special ad category and expect manual review.",
    rewrite: "",
  },
];

function scanText(text: string, field: string, flags: PolicyFlag[]): void {
  for (const rule of POLICY_PATTERNS) {
    const match = rule.pattern.exec(text);
    if (!match) continue;
    const phrase = match[0];
    const suggestion =
      typeof rule.rewrite === "function" ? rule.rewrite(phrase) : rule.rewrite;
    flags.push({
      ruleId: rule.id,
      category: rule.category,
      severity: rule.severity,
      field,
      phrase,
      message: rule.message,
      suggestion: suggestion || "Remove this phrase",
    });
  }
}

/** Run the Policy Guard over every creative field (plan §5.1 step 4 / LC-5). */
export function checkCreative(creative: CampaignPlan["creative"]): PolicyFlag[] {
  const flags: PolicyFlag[] = [];
  creative.headlines.forEach((h, i) => scanText(h, `headlines[${i}]`, flags));
  scanText(creative.primaryText, "primaryText", flags);
  creative.descriptions.forEach((d, i) => scanText(d, `descriptions[${i}]`, flags));
  return flags;
}

/** Landing page / consent checks (plan §5.1 LC-6, §9). */
export function checkDestination(plan: CampaignPlan): PolicyFlag[] {
  const flags: PolicyFlag[] = [];
  const d = plan.destination;
  if (d.kind === "url") {
    if (!d.url || !/^https:\/\//i.test(d.url)) {
      flags.push({
        ruleId: "page-https",
        category: "Landing page",
        severity: "block",
        field: "destination.url",
        phrase: d.url || "(empty)",
        message: "Destination must be a published https:// URL that loads on mobile.",
        suggestion: "https://",
      });
    }
  }
  if (plan.goal === "leads") {
    if (!d.consentText || d.consentText.trim().length < 8) {
      flags.push({
        ruleId: "consent-text",
        category: "Lead data consent",
        severity: "block",
        field: "destination.consentText",
        phrase: d.consentText || "(empty)",
        message: "Lead campaigns require a consent checkbox with clear consent text (DPDP/GDPR).",
        suggestion: "I agree to be contacted about this offer.",
      });
    }
    if (!d.privacyUrl || !/^https:\/\//i.test(d.privacyUrl)) {
      flags.push({
        ruleId: "privacy-link",
        category: "Lead data consent",
        severity: "block",
        field: "destination.privacyUrl",
        phrase: d.privacyUrl || "(empty)",
        message: "A privacy policy link is required on lead forms and landing pages.",
        suggestion: "https://cluvex.com/privacy",
      });
    }
  }
  return flags;
}

/** Replace one flagged phrase in-place with its compliant rewrite. */
export function applySuggestion(
  creative: CampaignPlan["creative"],
  flag: PolicyFlag,
): CampaignPlan["creative"] {
  const swap = (text: string): string =>
    flag.phrase && text.includes(flag.phrase) ? text.replace(flag.phrase, flag.suggestion) : text;
  if (flag.field === "primaryText") {
    return { ...creative, primaryText: swap(creative.primaryText) };
  }
  if (flag.field.startsWith("headlines[")) {
    const i = Number(flag.field.slice("headlines[".length, -1));
    const headlines = creative.headlines.slice();
    headlines[i] = swap(headlines[i] ?? "");
    return { ...creative, headlines };
  }
  if (flag.field.startsWith("descriptions[")) {
    const i = Number(flag.field.slice("descriptions[".length, -1));
    const descriptions = creative.descriptions.slice();
    descriptions[i] = swap(descriptions[i] ?? "");
    return { ...creative, descriptions };
  }
  return creative;
}

export function hasBlockingFlags(flags: PolicyFlag[]): boolean {
  return flags.some((f) => f.severity === "block");
}
