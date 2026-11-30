// Instant publish — the one-click "Publish" of the Instant Ad Builder. Meta and
// Google stay fully separate systems with their own parameter sets, endpoints
// and launch engines (as required): Google gets RSA headlines/descriptions/
// keywords + a conversion action, Meta gets headline/primaryText/cta creative.

import { buildCampaignName, buildUtmTemplate, defaultPlan } from "./catalog";
import { launchDraft, saveDraft, uid } from "./store";
import type { CampaignDraft, CampaignPlan, Goal, KeywordSpec, Platform } from "./types";
import type { PlanSeed } from "./niches";

export interface InstantPublishInput {
  name: string;
  goal: Goal;
  dailyBudget: number;
  destinationUrl: string;
  /** RSA-safe (≤30 chars) for Google; Meta reuses the first as the headline. */
  headlines: string[];
  descriptions: string[];
  primaryText: string;
  cta: string;
  keywords: KeywordSpec[];
  locations: string[];
  ageRange: [number, number];
  launchMode: "draft" | "paused" | "active";
  /** Base64 (no data: prefix) PNG/JPEG for Meta's ad creative. Google search ads have no image. */
  imageBase64?: string;
}

export interface PublishResult {
  platform: Platform;
  account: string;
  ok: boolean;
  message: string;
  warnings: string[];
}

/** The full wizard plan + draft for local bookkeeping (Campaigns tab, approvals). */
export function instantPlan(
  input: InstantPublishInput,
  accountIds: string[],
  seed?: PlanSeed,
): CampaignPlan {
  const base = defaultPlan();
  return {
    ...base,
    ...(seed ?? {}),
    goal: input.goal,
    accountIds,
    targeting: {
      ...base.targeting,
      ...(seed?.targeting ?? {}),
      locations: input.locations,
      ageRange: input.ageRange,
      keywords: input.keywords,
    },
    budget: { ...base.budget, ...(seed?.budget ?? {}), daily: input.dailyBudget },
    creative: {
      ...base.creative,
      ...(seed?.creative ?? {}),
      headlines: input.headlines,
      descriptions: input.descriptions,
      primaryText: input.primaryText,
      cta: input.cta,
      aiGenerated: true,
    },
    launchMode: input.launchMode,
    tracking: { utmTemplate: buildUtmTemplate(), autoTagging: true },
  };
}

/** Record the launch locally so the Campaigns tab reflects the publish. */
export function recordLocalLaunch(
  plan: CampaignPlan,
  mode: "draft" | "paused" | "active",
): { ok: boolean; error?: string } {
  const draft: CampaignDraft = {
    id: uid("draft"),
    name: buildCampaignName(plan),
    plan,
    status: "draft",
    createdBy: "u_admin",
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  saveDraft(draft);
  try {
    const res = launchDraft(draft.id, { mode, approvedBy: "u_admin" });
    return res.ok ? { ok: true } : { ok: false, error: res.error ?? "Launch failed" };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Launch failed" };
  }
}

/** Google Ads publish — conversion action + search campaign (Google parameters). */
export async function publishGoogleAd(
  accountName: string,
  customerId: string,
  input: InstantPublishInput,
): Promise<PublishResult> {
  try {
    const res = await fetch("/api/google/launch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customerId,
        name: input.name,
        dailyBudget: input.dailyBudget,
        destinationUrl: input.destinationUrl,
        headlines: input.headlines,
        descriptions: input.descriptions,
        locations: input.locations,
        ageRange: input.ageRange,
        keywords: input.keywords,
        launchMode: input.launchMode,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      created?: { warnings?: string[] };
    };
    return {
      platform: "google",
      account: accountName,
      ok: res.ok,
      message: res.ok
        ? "Conversion action + search campaign created"
        : (body.error ?? "Google Ads rejected the publish"),
      warnings: body.created?.warnings ?? [],
    };
  } catch {
    return { platform: "google", account: accountName, ok: false, message: "Could not reach the Google launch endpoint.", warnings: [] };
  }
}

/** Meta publish — campaign → ad set → creative → ad (Meta parameters). */
export async function publishMetaAds(
  accountName: string,
  accountExternalId: string,
  input: InstantPublishInput,
): Promise<PublishResult> {
  try {
    const res = await fetch("/api/facebook/launch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: input.name,
        goal: input.goal,
        dailyBudget: input.dailyBudget,
        destinationUrl: input.destinationUrl,
        headline: input.headlines[0] ?? "Cluvex",
        primaryText: input.primaryText,
        cta: input.cta,
        locations: input.locations,
        ageRange: input.ageRange,
        accounts: [accountExternalId],
        ...(input.imageBase64 ? { imageBase64: input.imageBase64 } : {}),
      }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string; created?: unknown[] };
    return {
      platform: "meta",
      account: accountName,
      ok: res.ok,
      message: res.ok
        ? `Created ${body.created?.length ?? 1} campaign structure(s) — paused pending review`
        : (body.error ?? "Facebook rejected the publish"),
      warnings: [],
    };
  } catch {
    return { platform: "meta", account: accountName, ok: false, message: "Could not reach the Facebook launch endpoint.", warnings: [] };
  }
}
