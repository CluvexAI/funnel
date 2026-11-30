// Google Ads launch writes (REST mutate calls) — the "Launch + conversion
// action" flow: on launch we first create the conversion action exactly as the
// product spec's "Create a new conversion" dialog ("campaign conversion <ts>",
// source Converted lead, Many per click, same value 1, 90-day click-through
// window), then the search-campaign structure (daily budget → campaign → geo/age
// criteria → ad group → keywords → responsive search ad). Safe by default:
// campaigns are created PAUSED unless the plan explicitly asks for active.

import { classifyGoogleError } from "./logic";
import { adsApiBase, adsHeaders, adsSearch, GoogleApiError, permissionHelp } from "./oauth";

export interface GoogleKeywordSpec {
  text: string;
  matchType: "exact" | "phrase" | "broad";
}

export interface GoogleLaunchSpec {
  customerId: string;
  campaignName: string;
  /** Daily budget in whole currency units (converted to micros on the wire). */
  dailyBudget: number;
  destinationUrl: string;
  headlines: string[];
  descriptions: string[];
  locations: string[];
  ageRange: [number, number];
  keywords: GoogleKeywordSpec[];
  status: "ENABLED" | "PAUSED";
  /** Defaults: "campaign conversion <timestamp>" and value 1 (per spec). */
  conversionName?: string;
  conversionValue?: number;
}

export interface GoogleCreatedObject {
  conversionAction: string;
  campaignBudget: string;
  campaign: string;
  adGroup: string;
  ad: string;
  warnings: string[];
}

const MAX_KEYWORDS = 10;

/** "campaign conversion 28/10/2026, 18:40:17" — the spec's auto conversion name. */
export function defaultConversionName(now: number): string {
  const d = new Date(now);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `campaign conversion ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** The "Create a new conversion" form as a ConversionAction resource (v26 field names
 *  and enum values — "LEAD"/"WEB_PAGE" no longer exist in the v26 enums). */
export function conversionActionSpec(conversionName: string, value: number): Record<string, unknown> {
  return {
    name: conversionName,
    // "Conversion source: Converted lead" (v26 category CONVERTED_LEAD)
    category: "CONVERTED_LEAD",
    // a website conversion ("Webpage" in the v26 type enum)
    type: "WEBPAGE",
    status: "ENABLED",
    // "Count: Many per click" (the API field is counting_type, not count)
    countingType: "MANY_PER_CLICK",
    // "Click through conversion window: 90 days" (int64 on the wire; the API
    // field is click_through_lookback_window_days, not clickThroughWindow)
    clickThroughLookbackWindowDays: "90",
    // "Value: Use same value for each conversion"
    valueSettings: { alwaysUseDefaultValue: true, defaultValue: value },
  };
}

/** Ad-group age targeting buckets overlapping [min, max] (Google's fixed ranges). */
export function ageRangeBuckets(min: number, max: number): string[] {
  const buckets: { lo: number; hi: number; type: string }[] = [
    { lo: 18, hi: 24, type: "AGE_RANGE_18_24" },
    { lo: 25, hi: 34, type: "AGE_RANGE_25_34" },
    { lo: 35, hi: 44, type: "AGE_RANGE_35_44" },
    { lo: 45, hi: 54, type: "AGE_RANGE_45_54" },
    { lo: 55, hi: 64, type: "AGE_RANGE_55_64" },
    { lo: 65, hi: 200, type: "AGE_RANGE_65_UP" },
  ];
  return buckets.filter((b) => b.lo <= max && b.hi >= min).map((b) => b.type);
}

const KEYWORD_MATCH: Record<GoogleKeywordSpec["matchType"], string> = {
  exact: "EXACT",
  phrase: "PHRASE",
  broad: "BROAD",
};

/** One create-mutate against <resource>:mutate — returns the new resource name.
 *  Retries with `login-customer-id` when access is manager-mediated. */
async function mutate(
  accessToken: string,
  customerId: string,
  resource: string,
  create: Record<string, unknown>,
  loginCandidates: string[] = [],
): Promise<string> {
  let lastRes: Response | null = null;
  let lastBody: { results?: { resourceName?: string }[]; error?: unknown } = {};
  for (const login of [null as string | null, ...loginCandidates]) {
    const res = await fetch(`${adsApiBase()}/customers/${customerId}/${resource}:mutate`, {
      method: "POST",
      headers: { ...adsHeaders(accessToken, login), "Content-Type": "application/json" },
      body: JSON.stringify({ operations: [{ create }] }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      results?: { resourceName?: string }[];
      error?: unknown;
    };
    if (res.ok) return body.results?.[0]?.resourceName ?? "";
    lastRes = res;
    lastBody = body;
    if (!classifyGoogleError(res.status, body).permissionLost) break;
  }
  const res = lastRes as Response;
  const body = lastBody;
  const info = classifyGoogleError(res.status, body);
  const generic = !body || typeof body !== "object" || !("error" in (body as object));
  const message =
    res.status === 404 && generic
      ? `Google Ads ${resource}:mutate returned HTTP 404 — check GOOGLE_ADS_API_VERSION (current release: v26).`
      : generic
        ? `Google Ads ${resource}:mutate failed (HTTP ${res.status}).`
        : info.permissionLost
          ? permissionHelp(info.message)
          : info.message;
  throw new GoogleApiError({ ...info, message });
}

/** Location names ("Kolkata, West Bengal", "India") → geoTargetConstants (best effort). */
export async function resolveGeoTargets(
  accessToken: string,
  customerId: string,
  locations: string[],
  loginCandidates: string[] = [],
): Promise<{ resolved: string[]; warnings: string[] }> {
  const resolved: string[] = [];
  const warnings: string[] = [];
  for (const raw of locations) {
    const name = raw.split(",")[0].trim();
    if (!name) continue;
    try {
      const rows = (await adsSearch(
        accessToken,
        customerId,
        `SELECT geo_target_constant.resource_name FROM geo_target_constant WHERE geo_target_constant.name = '${name.replace(/'/g, "\\'")}'`,
        loginCandidates,
      )) as { geoTargetConstant?: { resourceName?: string } }[];
      const resourceName = rows[0]?.geoTargetConstant?.resourceName;
      if (resourceName) resolved.push(resourceName);
      else warnings.push(`Location "${raw}" did not match a Google geo target — add geo targeting manually.`);
    } catch {
      warnings.push(`Location "${raw}" could not be resolved — add geo targeting manually.`);
    }
  }
  return { resolved, warnings };
}

/**
 * Full launch: conversion action first (tracking), then the search campaign.
 * Idempotency is not built in — every call creates a fresh structure.
 */
export async function createGoogleLaunch(
  accessToken: string,
  spec: GoogleLaunchSpec,
  now: number = Date.now(),
  loginCandidates: string[] = [],
): Promise<GoogleCreatedObject> {
  const warnings: string[] = [];
  const status = spec.status;
  // Every write below may need login-customer-id when access is manager-mediated.
  const write = (resource: string, create: Record<string, unknown>) =>
    mutate(accessToken, spec.customerId, resource, create, loginCandidates);

  // 1. Conversion action — "Create a new conversion" (per product spec).
  const conversionAction = await write(
    "conversionActions",
    conversionActionSpec(spec.conversionName ?? defaultConversionName(now), spec.conversionValue ?? 1),
  );

  // 2. Daily budget (int64 micros, canonical decimal string on the wire).
  const campaignBudget = await write("campaignBudgets", {
    name: `${spec.campaignName} budget`,
    amountMicros: String(Math.round(Math.max(0, spec.dailyBudget) * 1_000_000)),
    deliveryMethod: "STANDARD",
  });

  // 3. Search campaign — PAUSED unless the plan asked for active. The bidding
  // strategy is set through the manualCpc oneof (bidding_strategy_type is
  // output-only — sending it trips a VALIDATION_ERROR).
  const campaign = await write("campaigns", {
    name: spec.campaignName,
    advertisingChannelType: "SEARCH",
    status,
    campaignBudget,
    manualCpc: { enhancedCpcEnabled: false },
    networkSettings: {
      targetGoogleSearch: true,
      targetSearchNetwork: true,
      targetContentNetwork: false,
    },
  });

  // 4. Geo + age criteria (geo is best effort — resolution is name-based).
  const geo = await resolveGeoTargets(accessToken, spec.customerId, spec.locations, loginCandidates);
  warnings.push(...geo.warnings);
  for (const geoTargetConstant of geo.resolved) {
    await write("campaignCriteria", {
      campaign,
      locationInfo: { geoTargetConstant },
    });
  }
  for (const type of ageRangeBuckets(spec.ageRange[0], spec.ageRange[1])) {
    await write("campaignCriteria", {
      campaign,
      ageRange: { type },
    });
  }

  // 5. Ad group + keywords.
  const adGroup = await write("adGroups", {
    campaign,
    name: "Ad group 1",
    status,
    type: "SEARCH_STANDARD",
  });

  const keywords = spec.keywords.slice(0, MAX_KEYWORDS);
  if (spec.keywords.length > MAX_KEYWORDS) {
    warnings.push(`Only the first ${MAX_KEYWORDS} keywords were added.`);
  }
  for (const kw of keywords) {
    const text = kw.text.trim();
    if (!text) continue;
    await write("adGroupCriteria", {
      adGroup,
      status,
      keyword: { text, matchType: KEYWORD_MATCH[kw.matchType] ?? "BROAD" },
    });
  }

  // 6. Responsive search ad (Google requires ≥3 headlines, ≥2 descriptions).
  const headlines = spec.headlines.map((h) => h.trim()).filter(Boolean).slice(0, 15).map((h) => h.slice(0, 30));
  if (headlines.length < 3) {
    while (headlines.length < 3) headlines.push(spec.campaignName.slice(0, 30) || "Grow with Cluvex");
    warnings.push("Padded the responsive search ad to Google's 3-headline minimum.");
  }
  const descriptions = spec.descriptions.map((d) => d.trim()).filter(Boolean).slice(0, 4).map((d) => d.slice(0, 90));
  if (descriptions.length < 2) {
    while (descriptions.length < 2) descriptions.push("Book a free strategy call with Cluvex today.");
    warnings.push("Padded the responsive search ad to Google's 2-description minimum.");
  }

  const ad = await write("adGroupAds", {
    adGroup,
    status,
    ad: {
      finalUrls: [spec.destinationUrl],
      responsiveSearchAd: {
        headlines: headlines.map((text) => ({ text })),
        descriptions: descriptions.map((text) => ({ text })),
      },
    },
  });

  return { conversionAction, campaignBudget, campaign, adGroup, ad, warnings };
}
