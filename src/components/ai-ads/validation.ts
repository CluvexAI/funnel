// AI Ads Portal — launch engine pre-flight (plan §5.3 LC-2 validate, §5.1 estimates,
// LC-4 approvals, §5.2 safe defaults). Pure functions over a CampaignPlan + context.

import { GOAL_META, buildCampaignName, type LaunchPreset } from "./catalog";
import type { AdAccount, CampaignPlan, Platform } from "./types";

export interface Issue {
  level: "error" | "warning";
  field: string;
  message: string;
}

export interface Estimate {
  reach: [number, number];
  impressionsPerDay: [number, number];
  clicksPerDay: [number, number];
  leadsPerDay: [number, number];
  cpl: [number, number];
  monthlySpend: number;
}

export interface ApprovalCheck {
  required: boolean;
  reasons: string[];
}

const MIN_DAILY_BUDGET: Record<string, number> = { meta: 300, google: 400 };
const APPROVAL_BUDGET_THRESHOLD = 5000;

export function validatePlan(
  plan: CampaignPlan,
  ctx: { accounts: AdAccount[]; dailyCap: number; maxBudgetChangePct: number },
): Issue[] {
  const issues: Issue[] = [];

  if (!plan.platforms.length) {
    issues.push({ level: "error", field: "platforms", message: "Choose at least one platform." });
  }

  for (const p of plan.platforms) {
    const selected = plan.accountIds
      .map((id) => ctx.accounts.find((a) => a.id === id))
      .filter((a): a is AdAccount => !!a && a.platform === p);
    if (!selected.length) {
      issues.push({
        level: "error",
        field: "accountIds",
        message: `Select an ad account for ${p === "meta" ? "Facebook/Instagram" : "Google"}.`,
      });
      continue;
    }
    for (const acc of selected) {
      if (!acc.billingOk) {
        issues.push({
          level: "error",
          field: "accountIds",
          message: `Billing is not verified on ${acc.name} — fix it before launching.`,
        });
      }
      if (acc.status !== "active") {
        issues.push({ level: "error", field: "accountIds", message: `${acc.name} is ${acc.status}.` });
      }
      const min = MIN_DAILY_BUDGET[p] ?? 300;
      if (plan.budget.daily > 0 && plan.budget.daily < min) {
        issues.push({
          level: "warning",
          field: "budget.daily",
          message: `Daily budget below ${min} on ${acc.name} will limit delivery (learning phase).`,
        });
      }
    }
  }

  if (!plan.budget.daily || plan.budget.daily <= 0) {
    issues.push({ level: "error", field: "budget.daily", message: "Set a daily budget." });
  } else if (ctx.dailyCap > 0 && plan.budget.daily > ctx.dailyCap) {
    issues.push({
      level: "error",
      field: "budget.daily",
      message: `Daily budget exceeds the spend guardrail cap (₹${ctx.dailyCap.toLocaleString("en-IN")}). Raise the cap in Guardrails first.`,
    });
  } else if (ctx.dailyCap > 0 && plan.budget.daily > ctx.dailyCap * 0.8) {
    issues.push({
      level: "warning",
      field: "budget.daily",
      message: "Daily budget is within 20% of the spend cap — pacing alerts will fire.",
    });
  }

  if (plan.budget.endAt && plan.budget.endAt <= plan.budget.startAt) {
    issues.push({ level: "error", field: "budget.endAt", message: "End date must be after the start date." });
  }

  if (!plan.targeting.locations.length) {
    issues.push({ level: "error", field: "targeting.locations", message: "Add at least one location." });
  }

  if (plan.platforms.includes("google")) {
    const live = plan.targeting.keywords.filter((k) => k.text.trim());
    if (!live.length) {
      issues.push({
        level: "warning",
        field: "targeting.keywords",
        message: "Google Search campaigns need keywords — add a few or use the AI keyword ideas.",
      });
    }
    for (const k of live) {
      if (k.text.trim().length > 80) {
        issues.push({
          level: "error",
          field: "targeting.keywords",
          message: `Keyword “${k.text.slice(0, 30)}…” exceeds 80 characters.`,
        });
      }
    }
    if (plan.creative.headlines.filter((h) => h.trim()).length < 3) {
      issues.push({
        level: "warning",
        field: "creative.headlines",
        message: "Responsive search ads perform best with ≥ 3 headlines.",
      });
    }
    for (const h of plan.creative.headlines) {
      if (h.length > 30) {
        issues.push({
          level: "warning",
          field: "creative.headlines",
          message: `Headline “${h.slice(0, 25)}…” is over 30 characters and may be truncated.`,
        });
      }
    }
  }

  if (!plan.creative.primaryText.trim()) {
    issues.push({ level: "error", field: "creative.primaryText", message: "Primary text is required." });
  }
  if (!plan.creative.headlines.filter((h) => h.trim()).length) {
    issues.push({ level: "error", field: "creative.headlines", message: "At least one headline is required." });
  }

  if (plan.goal === "leads" && plan.destination.kind === "instant_form" && plan.platforms.includes("google")) {
    issues.push({
      level: "warning",
      field: "destination.kind",
      message: "Instant forms are Meta-only — Google will use the landing page destination.",
    });
  }
  if (plan.destination.kind === "url" && plan.destination.url && !/^https:\/\//i.test(plan.destination.url)) {
    issues.push({ level: "error", field: "destination.url", message: "Destination URL must start with https://." });
  }

  return issues;
}

/**
 * Estimated results card (plan §5.1 step 5) — benchmark ranges, deterministic
 * (never random: the same plan always yields the same estimate).
 *
 * The ranges derive from the plan, not just the budget. Modelled parameters:
 * daily budget · goal benchmarks · platform mix · ad-account capacity ·
 * targeting breadth (age range, locations, languages, interests, keywords) ·
 * destination kind · delivery schedule. Narrower audiences trade volume for
 * efficiency (less waste → stronger CTR/CVR → lower CPL); broader ones buy
 * more volume at a weaker rate.
 */

/** Delivery economics relative to Meta, blended across the selected platforms. */
const PLATFORM_DELIVERY: Record<Platform, { cpm: number; ctr: number; cvr: number }> = {
  meta: { cpm: 1, ctr: 1, cvr: 1 },
  google: { cpm: 1.3, ctr: 1.25, cvr: 1.5 }, // search intent: pricier, converts harder
};

/** On-platform forms convert better than an off-platform landing page. */
const DESTINATION_CVR: Record<CampaignPlan["destination"]["kind"], number> = {
  instant_form: 1.35,
  lead_magnet: 1.15,
  url: 1,
};

/** Ads that only run in business hours compete in warmer windows. */
const SCHEDULE_FACTOR = {
  always: { cpm: 1, ctr: 1, cvr: 1 },
  business_hours: { cpm: 1.08, ctr: 1.12, cvr: 1.15 },
} as const;

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** 1 ≈ typical audience; >1 broader (more inventory, weaker rates), <1 narrower. */
function targetingBreadth(plan: CampaignPlan): number {
  const t = plan.targeting;
  const ageWidth = Math.max(0, t.ageRange[1] - t.ageRange[0]);
  const age = clamp(0.8 + ageWidth / 100, 0.8, 1.2);
  const locations = clamp(0.9 + 0.05 * Math.max(0, t.locations.length - 1), 0.9, 1.15);
  const languages = clamp(1 + 0.02 * Math.max(0, t.languages.length - 1), 1, 1.08);
  // Interests are a Meta lever, keywords a Google lever — don't double count.
  const interests = plan.platforms.includes("meta")
    ? clamp(1 + 0.03 * t.interests.length, 1, 1.12)
    : 1;
  const keywords = plan.platforms.includes("google")
    ? clamp(1 + 0.04 * t.keywords.length, 1, 1.2)
    : 1;
  return age * locations * languages * interests * keywords;
}

function platformDelivery(platforms: Platform[]): { cpm: number; ctr: number; cvr: number } {
  const list: Platform[] = platforms.length ? platforms : ["meta"];
  const sum = list.reduce(
    (acc, p) => ({
      cpm: acc.cpm + PLATFORM_DELIVERY[p].cpm,
      ctr: acc.ctr + PLATFORM_DELIVERY[p].ctr,
      cvr: acc.cvr + PLATFORM_DELIVERY[p].cvr,
    }),
    { cpm: 0, ctr: 0, cvr: 0 },
  );
  return { cpm: sum.cpm / list.length, ctr: sum.ctr / list.length, cvr: sum.cvr / list.length };
}

export function estimateResults(plan: CampaignPlan): Estimate {
  const goal = GOAL_META[plan.goal];
  const budget = Math.max(plan.budget.daily, 0);
  const accounts = Math.max(plan.accountIds.length, 1);
  const delivery = platformDelivery(plan.platforms);
  const breadth = targetingBreadth(plan);
  const schedule = SCHEDULE_FACTOR[plan.budget.schedule];

  const cpm = goal.benchmark.cpm * delivery.cpm * schedule.cpm;
  const ctr = goal.benchmark.ctr * delivery.ctr * schedule.ctr * Math.pow(breadth, -0.5);
  const cvr =
    goal.benchmark.cvr *
    delivery.cvr *
    schedule.cvr *
    DESTINATION_CVR[plan.destination.kind] *
    Math.pow(breadth, -0.75);

  // Extra ad accounts widen auction access, but the budget stays the same —
  // a diminishing lift, not a ×N.
  const capacity = 1 + 0.15 * (accounts - 1);
  const impressions = (budget / cpm) * 1000 * capacity * 0.9 * breadth;
  const clicks = impressions * ctr;
  const leads = clicks * cvr;
  return {
    reach: [Math.round(impressions * 0.7 * 0.6), Math.round(impressions * 1.3 * 0.6)],
    impressionsPerDay: [Math.round(impressions * 0.8), Math.round(impressions * 1.2)],
    clicksPerDay: [Math.round(clicks * 0.7), Math.round(clicks * 1.35)],
    leadsPerDay: [Math.max(0, Math.round(leads * 0.6)), Math.round(leads * 1.45)],
    cpl: [Math.round(budget / Math.max(leads * 1.45, 0.5)), Math.round(budget / Math.max(leads * 0.6, 0.4))],
    monthlySpend: budget * 30,
  };
}

/** Approval routing (plan §5.3 LC-4): first launch, budgets above thresholds, AI creatives. */
export function needsApproval(
  plan: CampaignPlan,
  ctx: { firstLaunchOnAccount: boolean; existingCampaignNames: string[] },
): ApprovalCheck {
  const reasons: string[] = [];
  if (ctx.firstLaunchOnAccount) reasons.push("First launch on this ad account");
  if (plan.budget.daily > APPROVAL_BUDGET_THRESHOLD) {
    reasons.push(`Daily budget above ₹${APPROVAL_BUDGET_THRESHOLD.toLocaleString("en-IN")}`);
  }
  if (plan.creative.aiGenerated) reasons.push("AI-generated creative (not pre-approved)");
  if (plan.launchMode === "active") reasons.push("Launching directly as Active");
  if (ctx.existingCampaignNames.some((n) => n === buildCampaignName(plan))) {
    reasons.push("A campaign with this generated name already exists");
  }
  return { required: reasons.length > 0, reasons };
}

/** What differs from the preset defaults — shown on the review step (plan §5.1 step 5). */
export function diffVsDefaults(plan: CampaignPlan, preset: LaunchPreset | null): string[] {
  if (!preset) return ["Custom plan (no preset applied)"];
  const diffs: string[] = [];
  const p = preset.plan;
  if (p.goal && p.goal !== plan.goal) diffs.push(`Goal: ${p.goal} → ${plan.goal}`);
  if (p.budget?.daily && p.budget.daily !== plan.budget.daily) {
    diffs.push(`Daily budget: ₹${p.budget.daily} → ₹${plan.budget.daily}`);
  }
  if (p.launchMode && p.launchMode !== plan.launchMode) {
    diffs.push(`Launch mode: ${p.launchMode} → ${plan.launchMode}`);
  }
  const presetKeywords = (p.targeting?.keywords ?? []).map((k) => k.text).sort().join("|");
  const planKeywords = plan.targeting.keywords.map((k) => k.text).sort().join("|");
  if (presetKeywords !== planKeywords) diffs.push("Keywords changed");
  const presetLocs = (p.targeting?.locations ?? []).join("|");
  if (presetLocs !== plan.targeting.locations.join("|")) diffs.push("Locations changed");
  return diffs.length ? diffs : ["No changes vs preset defaults"];
}

export function estimateLabel(n: number): string {
  if (n >= 10000000) return `${(n / 10000000).toFixed(1)} Cr`;
  if (n >= 100000) return `${(n / 100000).toFixed(1)} L`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}
