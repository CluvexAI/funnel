// AI Ads Portal — static registries (plan §5.1 presets, §5.2 structures, §14 visual spec,
// §7.2 stage → conversion mapping). Pure data + tiny pure helpers; no state.

import type { CampaignPlan, Goal, LaunchMode, Platform, RiskTier } from "./types";

export const PLATFORM_META: Record<
  Platform,
  {
    name: string;
    short: string;
    color: string;
    glyph: string;
    oauthScopes: { scope: string; desc: string }[];
    authNote: string;
  }
> = {
  meta: {
    name: "Facebook & Instagram Ads",
    short: "Meta",
    color: "#1877F2",
    glyph: "ⓕ",
    oauthScopes: [
      { scope: "ads_management", desc: "Create, edit and manage ad campaigns" },
      { scope: "ads_read", desc: "Read insights and reporting data" },
      { scope: "business_management", desc: "Read Business Manager asset assignments" },
      { scope: "pages_show_list", desc: "Select the Facebook Page for ad identity" },
      { scope: "leads_retrieval", desc: "Retrieve leads from instant forms" },
    ],
    authNote:
      "Sign-in happens on facebook.com via Facebook Login for Business — we never see your platform password. Until our app has Advanced access, only app testers can connect (Development mode).",
  },
  google: {
    name: "Google Ads",
    short: "Google",
    color: "#34A853",
    glyph: "G",
    oauthScopes: [
      { scope: "adwords", desc: "Full Google Ads API access (read + write — the only scope)" },
    ],
    authNote:
      "Sign-in happens on accounts.google.com. Least privilege is enforced through your Google Ads role and our read-only mode. Refresh tokens require 2-Step Verification on your Google account. Agencies can instead accept a manager (MCC) link request — no personal login shared.",
  },
};

export const GOAL_META: Record<
  Goal,
  {
    label: string;
    metaObjective: string;
    googleObjective: string;
    blurb: string;
    // benchmarks used by the estimator (plan §5.1 "estimated results")
    benchmark: { cpm: number; ctr: number; cvr: number };
  }
> = {
  leads: {
    label: "Leads",
    metaObjective: "Leads (instant forms / conversions)",
    googleObjective: "Search — Maximize conversions",
    blurb: "Lead generation for a business — forms, calls or landing pages.",
    benchmark: { cpm: 120, ctr: 0.014, cvr: 0.11 },
  },
  traffic: {
    label: "Website traffic",
    metaObjective: "Traffic",
    googleObjective: "Search — Maximize clicks",
    blurb: "Send qualified visitors to a page or funnel.",
    benchmark: { cpm: 90, ctr: 0.018, cvr: 0.04 },
  },
  calls: {
    label: "Calls / WhatsApp",
    metaObjective: "Leads (calls)",
    googleObjective: "Search — Maximize conversions (calls)",
    blurb: "Drive phone or WhatsApp enquiries.",
    benchmark: { cpm: 140, ctr: 0.012, cvr: 0.09 },
  },
  sales: {
    label: "Sales",
    metaObjective: "Sales (conversions)",
    googleObjective: "Search — Target ROAS",
    blurb: "Optimise for purchases with revenue tracking.",
    benchmark: { cpm: 160, ctr: 0.011, cvr: 0.03 },
  },
};

export interface LaunchPreset {
  id: string;
  name: string;
  description: string;
  glyph: string;
  plan: Partial<CampaignPlan>;
}

/** Quick-launch presets (plan §5.1) — each fixes goal, optimisation and sensible guardrails. */
export const PRESETS: LaunchPreset[] = [
  {
    id: "local-leads",
    name: "Lead generation for a local business",
    description: "Leads · local radius · instant form + landing page · conservative budget",
    glyph: "📍",
    plan: {
      goal: "leads",
      platforms: ["meta"],
      targeting: {
        locations: ["Kolkata, West Bengal"],
        languages: ["English", "Bengali", "Hindi"],
        interests: ["Small business", "Local services"],
        keywords: [],
        ageRange: [25, 55],
      },
      budget: {
        daily: 500,
        startAt: Date.now(),
        schedule: "business_hours",
      },
      launchMode: "paused",
    },
  },
  {
    id: "webinar",
    name: "Webinar / demo registrations",
    description: "Leads · broad + retargeting · registration page · reminder window",
    glyph: "🎥",
    plan: {
      goal: "leads",
      platforms: ["meta", "google"],
      targeting: {
        locations: ["India"],
        languages: ["English"],
        interests: ["Marketing", "Entrepreneurship"],
        keywords: [{ text: "free webinar", matchType: "phrase" }, { text: "product demo", matchType: "phrase" }],
        ageRange: [22, 60],
      },
      budget: { daily: 800, startAt: Date.now(), schedule: "always" },
      launchMode: "paused",
    },
  },
  {
    id: "agency-clients",
    name: "Agency client acquisition",
    description: "Leads · lookalike + search intent · lead magnet · higher intent keywords",
    glyph: "🤝",
    plan: {
      goal: "leads",
      platforms: ["google"],
      targeting: {
        locations: ["India"],
        languages: ["English"],
        interests: [],
        keywords: [
          { text: "hire digital marketing agency", matchType: "phrase" },
          { text: "facebook ads management", matchType: "phrase" },
          { text: "google ads agency", matchType: "exact" },
        ],
        ageRange: [25, 65],
      },
      budget: { daily: 1000, startAt: Date.now(), schedule: "always" },
      launchMode: "paused",
    },
  },
  {
    id: "retarget",
    name: "Retarget website visitors",
    description: "Traffic/sales · pixel audiences · small budget · frequency capped",
    glyph: "🔁",
    plan: {
      goal: "sales",
      platforms: ["meta"],
      targeting: {
        locations: ["India"],
        languages: ["English"],
        interests: ["Website visitors (30d)"],
        keywords: [],
        ageRange: [18, 65],
      },
      budget: { daily: 300, startAt: Date.now(), schedule: "always" },
      launchMode: "paused",
    },
  },
  {
    id: "brand",
    name: "Brand awareness",
    description: "Traffic · broad reach · low daily cap · brand-safe placements",
    glyph: "📣",
    plan: {
      goal: "traffic",
      platforms: ["meta", "google"],
      targeting: {
        locations: ["India"],
        languages: ["English"],
        interests: ["Broad"],
        keywords: [{ text: "cluvex", matchType: "exact" }],
        ageRange: [18, 65],
      },
      budget: { daily: 400, startAt: Date.now(), schedule: "always" },
      launchMode: "paused",
    },
  },
];

/** Capability matrix driving which UI features appear per platform (plan §10). */
export const CAPABILITIES: Record<Platform, string[]> = {
  meta: ["instant_forms", "placements", "audiences", "lead_webhooks", "conversions_api"],
  google: ["keywords", "negative_keywords", "search_terms", "responsive_search_ads", "offline_conversions"],
};

export function hasCapability(platform: Platform, cap: string): boolean {
  return CAPABILITIES[platform].includes(cap);
}

/** Health badge catalogue (plan §6.1). */
export const HEALTH_BADGES: Record<string, { label: string; tone: "success" | "warning" | "danger" | "neutral" }> = {
  ok: { label: "Delivering", tone: "success" },
  learning: { label: "Learning limited", tone: "warning" },
  disapproved: { label: "Disapproved", tone: "danger" },
  budget_limited: { label: "Budget limited", tone: "warning" },
  low_delivery: { label: "Low delivery", tone: "neutral" },
  billing_issue: { label: "Billing issue", tone: "danger" },
  tracking_broken: { label: "Tracking broken", tone: "warning" },
  imported: { label: "Imported · not adopted", tone: "neutral" },
};

/** CRM stage → conversion event defaults (plan §7.2). */
export const STAGE_EVENT_DEFAULTS: Record<string, string> = {
  Lead: "Lead",
  Qualified: "QualifiedLead",
  Won: "Purchase",
};

export const RISK_TIER_META: Record<RiskTier, { label: string; policy: string; tone: "success" | "warning" | "danger" | "neutral" }> = {
  R0: { label: "R0 · Read/analyze", policy: "Automatic", tone: "neutral" },
  R1: { label: "R1 · Low risk, reversible", policy: "Auto-apply only via an enabled rule", tone: "success" },
  R2: { label: "R2 · Medium", policy: "Approval required (batchable)", tone: "warning" },
  R3: { label: "R3 · High", policy: "Approval + role check", tone: "danger" },
  R4: { label: "R4 · Blocked", policy: "Never executed by AI", tone: "danger" },
};

export const LAUNCH_MODE_LABEL: Record<LaunchMode, string> = {
  draft: "Draft (not sent to the platform)",
  paused: "Paused (safe — activate manually)",
  active: "Active (starts spending after review)",
};

export const CTA_OPTIONS = ["Learn more", "Sign up", "Get quote", "Call now", "Send message", "Book now"];

/** Standard naming convention (plan §6.2): {platform}_{goal}_{audience}_{date}. */
export function buildCampaignName(plan: CampaignPlan, at: number = Date.now()): string {
  const date = new Date(at).toISOString().slice(0, 10).replace(/-/g, "");
  const audience =
    plan.targeting.locations[0]?.split(",")[0]?.toLowerCase().replace(/\s+/g, "-") || "broad";
  return `${plan.platforms[0] ?? "meta"}_${plan.goal}_${audience}_${date}`;
}

/** Auto-applied UTM template (plan §5.1 step 2 / §5.2 Google final URL). */
export function buildUtmTemplate(): string {
  return "utm_source={platform}&utm_medium=paid&utm_campaign={campaign}&utm_content={ad}&utm_term={keyword}";
}

export function defaultPlan(): CampaignPlan {
  return {
    goal: "leads",
    platforms: ["meta"],
    accountIds: [],
    destination: { kind: "lead_magnet", ref: "Lead Magnet — Growth Checklist", consentText: "I agree to be contacted about this offer.", privacyUrl: "https://cluvex.com/privacy" },
    assets: {},
    targeting: {
      locations: ["Kolkata, West Bengal"],
      languages: ["English"],
      interests: ["Small business"],
      keywords: [],
      ageRange: [25, 55],
    },
    budget: { daily: 500, startAt: Date.now(), schedule: "always" },
    creative: {
      headlines: ["Grow your business with Cluvex", "Book a free strategy call"],
      primaryText: "Struggling to get consistent leads? Cluvex builds marketing systems that bring you qualified enquiries every week. Book a free strategy call today.",
      descriptions: ["Free 30-minute consultation", "No lock-in contracts"],
      cta: "Learn more",
      language: "English",
      aiGenerated: false,
    },
    tracking: { utmTemplate: buildUtmTemplate(), autoTagging: true },
    launchMode: "paused",
  };
}
