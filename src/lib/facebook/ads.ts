// Facebook re-auth — Marketing API launch adapter (plan §5.2 safe-by-default: every object
// is created PAUSED and only activated after the approve step). Pure payload builders are
// exported for tests; the mutation helper classifies 190/102 so callers can clear the token
// and reopen the re-auth popup.
import { classifyGraphError } from "./logic";
import { FacebookApiError, graphBase, graphGet } from "./graph";

export type MetaGoal = "leads" | "traffic" | "calls" | "sales";

export interface MetaCampaignSummary {
  id: string;
  name: string;
  status: string;
  effectiveStatus: string;
  objective: string;
  dailyBudget: number | null;
  /** Meta created_time / updated_time, epoch ms (null when absent). */
  createdAt: number | null;
  updatedAt: number | null;
}

/** GET /act_<id>/campaigns — the account's existing campaigns (the "which campaigns to
 *  sync" picker). Read-only; nothing is created or modified. Follows paging (capped at
 *  20 pages / 2000) so the listing is COMPLETE — callers treat it as the authoritative
 *  "what exists on Meta" set and drop campaigns missing from it. */
const toMs = (v: unknown): number | null => {
  if (typeof v === "number") return v * 1000;
  if (typeof v === "string") {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : t;
  }
  return null;
};

export async function fetchCampaigns(token: string, accountId: string): Promise<MetaCampaignSummary[]> {
  const path = `/act_${accountId.replace(/^act_/, "")}/campaigns`;
  const out: MetaCampaignSummary[] = [];
  const seen = new Set<string>();
  let after: string | null = null;
  for (let page = 0; page < 20; page++) {
    const url = new URL(`${graphBase()}${path}`);
    url.searchParams.set("access_token", token);
    url.searchParams.set("fields", "id,name,status,effective_status,objective,daily_budget,created_time,updated_time");
    url.searchParams.set("limit", "100");
    if (after) url.searchParams.set("after", after);
    const res = await fetch(url.toString(), { method: "GET" });
    const body: unknown = await res.json().catch(() => ({}));
    if (!res.ok) throw new FacebookApiError(classifyGraphError(res.status, body));
    const json = body as {
      data?: Record<string, unknown>[];
      paging?: { next?: string; cursors?: { after?: string } };
    };
    for (const c of json.data ?? []) {
      const id = String(c.id ?? "");
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push({
        id,
        name: String(c.name ?? ""),
        status: String(c.status ?? ""),
        effectiveStatus: String(c.effective_status ?? c.status ?? ""),
        objective: String(c.objective ?? ""),
        dailyBudget: c.daily_budget != null ? Number(c.daily_budget) / 100 : null,
        createdAt: toMs(c.created_time),
        updatedAt: toMs(c.updated_time),
      });
    }
    const nextCursor = json.paging?.cursors?.after;
    if (!json.paging?.next || !nextCursor || nextCursor === after) break;
    after = nextCursor;
  }
  return out;
}

export interface MetaLaunchRequest {
  name: string;
  goal: MetaGoal;
  /** Whole currency units per day (e.g. rupees). Converted to minor units for the API. */
  dailyBudget: number;
  destinationUrl: string;
  headline: string;
  primaryText: string;
  cta: string;
  locations: string[];
  ageRange: [number, number];
  /** act_… ids chosen by the user; the server intersects them with the stored grants. */
  accounts?: string[];
  /** Base64 (no data: prefix) PNG/JPEG of the ad image; uploaded to each ad account's image library. */
  imageBase64?: string;
}

export interface MetaLaunchSpec {
  accountId: string; // act_…
  campaignName: string;
  objective: string;
  dailyBudgetMinor: number;
  adSetName: string;
  targeting: Record<string, unknown>;
  link: string;
  message: string;
  headline: string;
  ctaType: string;
  imageBase64?: string;
  /** Set after the image upload (Meta's image hash). */
  imageHash?: string;
  /** Facebook Page the ad posts as — required by object_story_spec. Resolved by the launch route. */
  pageId?: string;
}

const OBJECTIVE_BY_GOAL: Record<MetaGoal, string> = {
  leads: "OUTCOME_LEADS",
  traffic: "OUTCOME_TRAFFIC",
  calls: "OUTCOME_LEADS",
  sales: "OUTCOME_SALES",
};

const CTA_TYPES: Record<string, string> = {
  "Learn more": "LEARN_MORE",
  "Sign up": "SIGN_UP",
  "Get quote": "GET_QUOTE",
  "Call now": "CALL_NOW",
  "Send message": "MESSAGE_PAGE",
  "Book now": "BOOK_TRAVEL",
};

/** About 3 MB of base64 (a ~2.2 MB picture) — enough for a 1200px ad image, small enough for a JSON request. */
export const MAX_IMAGE_BASE64 = 3_000_000;

export const MAX_DAILY_BUDGET = () => Number(process.env.FB_MAX_DAILY_BUDGET || 5000);

/** Request validation — everything from the client is untrusted (plan §8.3). */
export function sanitizeLaunchRequest(body: unknown): { ok: true; request: MetaLaunchRequest } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Invalid payload." };
  const b = body as Record<string, unknown>;
  const name = typeof b.name === "string" ? b.name.trim() : "";
  const goal = b.goal;
  const dailyBudget = Number(b.dailyBudget);
  const destinationUrl = typeof b.destinationUrl === "string" ? b.destinationUrl.trim() : "";
  const headline = typeof b.headline === "string" ? b.headline.trim() : "";
  const primaryText = typeof b.primaryText === "string" ? b.primaryText.trim() : "";
  const cta = typeof b.cta === "string" ? b.cta : "Learn more";
  const locations = Array.isArray(b.locations) ? b.locations.filter((l): l is string => typeof l === "string").slice(0, 20) : [];
  const rawAge = Array.isArray(b.ageRange) ? b.ageRange.map(Number) : [18, 65];
  const ageRange: [number, number] = [rawAge[0] || 18, rawAge[1] || 65];
  const accounts = Array.isArray(b.accounts)
    ? b.accounts.filter((a): a is string => typeof a === "string" && /^act_\d+$/.test(a)).slice(0, 10)
    : [];

  if (!name || name.length > 200) return { ok: false, error: "Campaign name is required (max 200 characters)." };
  if (!["leads", "traffic", "calls", "sales"].includes(goal as MetaGoal)) return { ok: false, error: "Unknown campaign goal." };
  if (!Number.isFinite(dailyBudget) || dailyBudget <= 0) return { ok: false, error: "Daily budget must be positive." };
  if (dailyBudget > MAX_DAILY_BUDGET()) return { ok: false, error: `Daily budget exceeds the server cap of ${MAX_DAILY_BUDGET()}.` };
  if (!/^https:\/\//i.test(destinationUrl)) return { ok: false, error: "Destination must be an https:// URL." };
  if (!headline || headline.length > 100) return { ok: false, error: "Headline is required (max 100 characters)." };
  if (!primaryText || primaryText.length > 1000) return { ok: false, error: "Primary text is required (max 1000 characters)." };
  const rawImage = typeof b.imageBase64 === "string" ? b.imageBase64.trim() : "";
  if (rawImage && (rawImage.length > MAX_IMAGE_BASE64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(rawImage))) return { ok: false, error: "The ad image is invalid or too large (max about 2 MB)." };

  return {
    ok: true,
    request: {
      name,
      goal: goal as MetaGoal,
      dailyBudget,
      destinationUrl,
      headline,
      primaryText,
      cta,
      locations,
      ageRange,
      accounts,
      ...(rawImage ? { imageBase64: rawImage } : {}),
    },
  };
}

export function buildSpecs(request: MetaLaunchRequest, accountIds: string[]): MetaLaunchSpec[] {
  return accountIds.map((accountId) => ({
    accountId,
    campaignName: request.name,
    objective: OBJECTIVE_BY_GOAL[request.goal],
    dailyBudgetMinor: Math.round(request.dailyBudget * 100),
    adSetName: `${request.locations[0] ?? "broad"} · ${request.goal}`,
    // Region mapping to Meta geo ids requires the adlocation search endpoint; v1 targets
    // the country of the account with age/gender brackets (plan §5.1 step 3).
    targeting: {
      geo_locations: { countries: ["IN"] },
      age_min: Math.max(13, request.ageRange[0]),
      age_max: Math.min(65, request.ageRange[1]),
      // Meta now requires the Advantage audience flag to be stated explicitly on every ad set
      // (0 = off, keeps our manual age/geo targeting exactly as specified).
      targeting_automation: { advantage_audience: 0 },
    },
    link: request.destinationUrl,
    message: request.primaryText,
    headline: request.headline,
    ctaType: CTA_TYPES[request.cta] ?? "LEARN_MORE",
    ...(request.imageBase64 ? { imageBase64: request.imageBase64 } : {}),
  }));
}

export function buildCampaignPayload(spec: MetaLaunchSpec): Record<string, string> {
  return {
    name: spec.campaignName,
    objective: spec.objective,
    status: "PAUSED",
    special_ad_categories: "[]",
    // v26.0: bidding is a campaign-level knob — without it Meta defaults the campaign to
    // a bid-requiring strategy and rejects its ad sets with "Bid amount required".
    bid_strategy: "LOWEST_COST_WITHOUT_CAP",
    // The launch flow budgets per ad set (no campaign budget), which v26.0 requires to be
    // declared explicitly.
    is_adset_budget_sharing_enabled: "true",
  };
}

export function buildAdSetPayload(spec: MetaLaunchSpec, campaignId: string): Record<string, unknown> {
  return {
    name: spec.adSetName,
    campaign_id: campaignId,
    daily_budget: spec.dailyBudgetMinor,
    billing_event: "IMPRESSIONS",
    optimization_goal: "LINK_CLICKS",
    targeting: spec.targeting,
    status: "PAUSED",
  };
}

export function buildCreativePayload(spec: MetaLaunchSpec): Record<string, unknown> {
  return {
    name: spec.headline.slice(0, 40),
    object_story_spec: {
      ...(spec.pageId ? { page_id: spec.pageId } : {}),
      link_data: {
        message: spec.message,
        name: spec.headline,
        link: spec.link,
        ...(spec.imageHash ? { image_hash: spec.imageHash } : {}),
        call_to_action: { type: spec.ctaType, value: { link: spec.link } },
      },
    },
  };
}

export function buildAdPayload(spec: MetaLaunchSpec, adSetId: string, creativeId: string): Record<string, string> {
  return {
    name: spec.headline.slice(0, 40),
    adset_id: adSetId,
    creative: JSON.stringify({ creative_id: creativeId }),
    status: "PAUSED",
  };
}

async function graphPost(token: string, pathname: string, params: Record<string, unknown>): Promise<{ id: string }> {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) body.set(k, typeof v === "string" ? v : JSON.stringify(v));
  body.set("access_token", token);
  const res = await fetch(`${graphBase()}${pathname}`, { method: "POST", body });
  const json: unknown = await res.json().catch(() => ({}));
  if (!res.ok) throw new FacebookApiError(classifyGraphError(res.status, json));
  return json as { id: string };
}

/** Pause/resume a real Meta campaign: POST /<campaign_id> {status}. */export async function setMetaCampaignStatus(token: string, campaignId: string, status: "ACTIVE" | "PAUSED"): Promise<void> {
  await graphPost(token, `/${campaignId.replace(/^\//, "")}`, { status });
}

/**
 * Edit a real Meta campaign. Objective cannot change after creation on Meta, so only
 * name and daily budget (campaign-level, minor units) are updatable here.
 */
export async function updateMetaCampaign(
  token: string,
  campaignId: string,
  patch: { name?: string; dailyBudgetMinor?: number },
): Promise<void> {
  const params: Record<string, unknown> = {};
  if (patch.name !== undefined) params.name = patch.name;
  if (patch.dailyBudgetMinor !== undefined) params.daily_budget = patch.dailyBudgetMinor;
  if (Object.keys(params).length) await graphPost(token, `/${campaignId.replace(/^\//, "")}`, params);
}

/** Delete a real Meta campaign. Meta rejects a plain DELETE on the campaign node with
 *  "(#100) Invalid parameter" on current API versions — the documented deletion is an
 *  update that sets status=DELETED (cascades to the campaign's ad sets and ads). */
export async function deleteMetaCampaign(token: string, campaignId: string): Promise<void> {
  await graphPost(token, `/${campaignId.replace(/^\//, "")}`, { status: "DELETED" });
}

export interface MetaCloneResult {
  campaignId: string;
  adSetCount: number;
  adCount: number;
}

/** Bid strategies that require a bid_amount (cap or target cost). */
const NEEDS_BID = new Set(["LOWEST_COST_WITH_BID_CAP", "TARGET_COST", "COST_CAP"]);

/**
 * Campaign payload for a clone. Verified against the live v26.0 API: `bid_strategy` is a
 * CAMPAIGN-level knob — omitting it makes Meta default the copy to a bid-requiring
 * strategy and reject every ad set with "Bid amount required". A campaign without its own
 * budget must declare `is_adset_budget_sharing_enabled` (ad sets then carry their budgets).
 */
export function buildCampaignClonePayload(source: Record<string, unknown>): Record<string, unknown> {
  const p: Record<string, unknown> = {
    name: `${typeof source.name === "string" && source.name ? source.name : "Campaign"} (copy)`,
    objective: source.objective,
    status: "PAUSED",
    special_ad_categories: JSON.stringify(source.special_ad_categories ?? []),
    bid_strategy:
      typeof source.bid_strategy === "string" && source.bid_strategy ? source.bid_strategy : "LOWEST_COST_WITHOUT_CAP",
  };
  if (source.daily_budget) p.daily_budget = source.daily_budget;
  if (source.lifetime_budget) p.lifetime_budget = source.lifetime_budget;
  if (!source.daily_budget && !source.lifetime_budget) {
    p.is_adset_budget_sharing_enabled = "true";
  }
  return p;
}

/**
 * Ad-set payload for a clone. On v26.0 the campaign's `bid_strategy` governs bidding and
 * an ad-set-level `bid_strategy` is ignored; `bid_amount` is accepted (and required) only
 * when that strategy is a bid cap/target — under LOWEST_COST_WITHOUT_CAP Meta rejects it
 * outright ("Bid amount can't be set For LOWEST_COST_WITHOUT_CAP bid strategy").
 */
/** Copies of old ad sets may lack the explicit Advantage audience flag Meta now requires. */
function withAdvantageAudienceFlag(targeting: unknown): Record<string, unknown> {
  const t = (targeting && typeof targeting === "object" ? targeting : {}) as Record<string, unknown>;
  const auto = (t.targeting_automation && typeof t.targeting_automation === "object" ? t.targeting_automation : {}) as Record<string, unknown>;
  if (auto.advantage_audience === 0 || auto.advantage_audience === 1) return t;
  return { ...t, targeting_automation: { ...auto, advantage_audience: 0 } };
}

export function buildAdSetClonePayload(
  source: Record<string, unknown>,
  campaignId: string,
  campaignStrategy?: string,
): Record<string, unknown> {
  const p: Record<string, unknown> = {
    name: source.name,
    campaign_id: campaignId,
    status: "PAUSED",
    targeting: withAdvantageAudienceFlag(source.targeting),
    billing_event: source.billing_event,
    optimization_goal: source.optimization_goal,
  };
  if (source.daily_budget) p.daily_budget = source.daily_budget;
  if (source.lifetime_budget) p.lifetime_budget = source.lifetime_budget;
  if (source.promoted_object) p.promoted_object = source.promoted_object;
  const raw = source.bid_amount;
  const bidAmount = raw != null && Number(raw) > 0 ? raw : undefined;
  if (bidAmount && campaignStrategy && NEEDS_BID.has(campaignStrategy)) p.bid_amount = bidAmount;
  return p;
}

/**
 * Clone a real Meta campaign as a paused copy: the campaign plus its ad sets and ads
 * (creatives are reused by id). Never leaves a half-copied campaign behind — if any step
 * fails, the partial copy is deleted before the error is raised. Returns the new campaign
 * id and how much was copied.
 */
export async function cloneMetaCampaign(token: string, accountId: string, campaignId: string): Promise<MetaCloneResult> {
  const bare = accountId.replace(/^act_/, "");
  const srcId = campaignId.replace(/^\//, "");
  const src = (await graphGet(`/${srcId}`, {
    access_token: token,
    fields: "name,objective,special_ad_categories,daily_budget,lifetime_budget,bid_strategy",
  })) as { name?: string; objective?: string; special_ad_categories?: unknown; daily_budget?: string; lifetime_budget?: string; bid_strategy?: string };

  const payload = buildCampaignClonePayload(src);
  const campaignStrategy = typeof payload.bid_strategy === "string" ? payload.bid_strategy : undefined;
  const created = await graphPost(token, `/act_${bare}/campaigns`, payload);

  try {
    const adSets = (await graphGet(`/${srcId}/adsets`, {
      access_token: token,
      fields: "name,targeting,billing_event,optimization_goal,bid_amount,daily_budget,lifetime_budget,promoted_object",
      limit: "100",
    })) as { data?: Record<string, unknown>[] };

    const adSetIdMap = new Map<string, string>();
    let adSetCount = 0;
    for (const s of adSets.data ?? []) {
      const newAdSet = await graphPost(token, `/act_${bare}/adsets`, buildAdSetClonePayload(s, created.id, campaignStrategy));
      adSetIdMap.set(String(s.id), newAdSet.id);
      adSetCount++;
    }

    const ads = (await graphGet(`/${srcId}/ads`, {
      access_token: token,
      fields: "name,creative,adset_id",
      limit: "100",
    })) as { data?: { id?: string; name?: string; creative?: { id?: string }; adset_id?: string }[] };

    let adCount = 0;
    for (const a of ads.data ?? []) {
      const newAdSetId = a.adset_id ? adSetIdMap.get(a.adset_id) : undefined;
      if (!a.creative?.id || !newAdSetId) continue;
      await graphPost(token, `/act_${bare}/ads`, {
        name: a.name,
        campaign_id: created.id,
        adset_id: newAdSetId,
        creative: { creative_id: a.creative.id },
        status: "PAUSED",
      });
      adCount++;
    }

    return { campaignId: created.id, adSetCount, adCount };
  } catch (e) {
    // Never leave a half-copied campaign behind on Meta.
    await deleteMetaCampaign(token, created.id).catch(() => undefined);
    throw e;
  }
}

// ── Datasets (Meta Pixel) — the "Datasets & Pixel" section ──────────────────────
// A Facebook Dataset is the Meta Pixel / Conversions API event collector shown in
// Events Manager as "Dataset name · Dataset ID · Pixel code". On the API these are
// AdsPixel nodes; one dataset per ad account (#6200 when one exists), and Business
// portfolios own the shareable ones (creation there is Events Manager-only).

export interface MetaDatasetSummary {
  id: string;
  name: string;
  /** Pixel snippet ("Pixel code → Copy code"); only when explicitly requested. */
  code: string | null;
  createdAt: number | null;
  lastFiredAt: number | null;
}

export interface MetaDatasetSource {
  kind: "account" | "business";
  externalId: string;
  label: string;
}

const DATASET_FIELDS = "id,name,creation_time,last_fired_time";
const DATASET_FIELDS_WITH_CODE = "id,name,code,creation_time,last_fired_time";

function mapDataset(c: Record<string, unknown>): MetaDatasetSummary {
  return {
    id: String(c.id ?? ""),
    name: String(c.name ?? ""),
    code: typeof c.code === "string" ? c.code : null,
    createdAt: toMs(c.creation_time),
    lastFiredAt: toMs(c.last_fired_time),
  };
}

/** GET /act_<id>/adspixels — datasets assigned to one ad account. */
export async function fetchAccountDatasets(token: string, accountId: string, withCode = false): Promise<MetaDatasetSummary[]> {
  const body = (await graphGet(`/act_${accountId.replace(/^act_/, "")}/adspixels`, {
    access_token: token,
    fields: withCode ? DATASET_FIELDS_WITH_CODE : DATASET_FIELDS,
    limit: "100",
  })) as { data?: Record<string, unknown>[] };
  return (body.data ?? []).map(mapDataset);
}

/** GET /<business_id>/owned_pixels — datasets owned by a Business portfolio. */
export async function fetchBusinessDatasets(token: string, businessId: string, withCode = false): Promise<MetaDatasetSummary[]> {
  const body = (await graphGet(`/${businessId.replace(/^\//, "")}/owned_pixels`, {
    access_token: token,
    fields: withCode ? DATASET_FIELDS_WITH_CODE : DATASET_FIELDS,
    limit: "100",
  })) as { data?: Record<string, unknown>[] };
  return (body.data ?? []).map(mapDataset);
}

/** GET /<dataset_id> — one dataset with its pixel code (the "Copy code" snippet). */
export async function fetchDataset(token: string, datasetId: string): Promise<MetaDatasetSummary> {
  const c = (await graphGet(`/${datasetId.replace(/^\//, "")}`, {
    access_token: token,
    fields: DATASET_FIELDS_WITH_CODE,
  })) as Record<string, unknown>;
  return mapDataset(c);
}

/**
 * POST /act_<id>/adspixels — create a dataset (Meta Pixel) on an ad account.
 * Meta enforces one dataset per ad account: a second create fails with
 * `(#6200) A pixel already exists for this account` — callers should surface that and
 * point at the existing dataset instead of retrying.
 */
export async function createMetaDataset(token: string, accountId: string, name: string): Promise<{ id: string; name: string }> {
  const clean = typeof name === "string" ? name.trim() : "";
  if (!clean) {
    throw new FacebookApiError({ tokenDead: false, permissionLost: false, message: "Dataset name is required." });
  }
  const created = await graphPost(token, `/act_${accountId.replace(/^act_/, "")}/adspixels`, { name: clean });
  return { id: String(created.id ?? ""), name: clean };
}

/**
 * Merge per-source dataset listings (accounts + business portfolios) into one list,
 * deduped by id — a business-owned dataset assigned to several accounts appears once,
 * with every source recorded.
 */
export function mergeDatasetLists(
  entries: { source: MetaDatasetSource; datasets: MetaDatasetSummary[] }[],
): (MetaDatasetSummary & { sources: MetaDatasetSource[] })[] {
  const byId = new Map<string, MetaDatasetSummary & { sources: MetaDatasetSource[] }>();
  for (const { source, datasets } of entries) {
    for (const d of datasets) {
      const existing = byId.get(d.id);
      if (existing) {
        if (!existing.sources.some((s) => s.kind === source.kind && s.externalId === source.externalId)) {
          existing.sources.push(source);
        }
        if (!existing.code && d.code) existing.code = d.code;
        continue;
      }
      byId.set(d.id, { ...d, sources: [source] });
    }
  }
  return [...byId.values()];
}

export interface MetaCreatedObject {
  accountId: string;
  campaignId: string;
  adSetId: string;
  creativeId: string;
  adId: string;
}

/** Create campaign → ad set → creative → ad for one account, all PAUSED. */
/** POST /act_<id>/adimages — upload the ad picture and return Meta's image hash. */
export async function uploadAdImage(token: string, accountId: string, imageBase64: string): Promise<string> {
  const body = new URLSearchParams();
  body.set("bytes", imageBase64);
  body.set("access_token", token);
  const res = await fetch(`${graphBase()}/act_${accountId.replace(/^act_/, "")}/adimages`, { method: "POST", body });
  const json: unknown = await res.json().catch(() => ({}));
  if (!res.ok) throw new FacebookApiError(classifyGraphError(res.status, json));
  const images = (json as { images?: Record<string, { hash?: string }> }).images ?? {};
  const hash = Object.values(images)[0]?.hash;
  if (!hash) throw new Error("Meta did not return an image hash for the upload.");
  return hash;
}

export async function createMetaLaunch(token: string, spec: MetaLaunchSpec): Promise<MetaCreatedObject> {
  // The picture goes up first, so a bad image fails the launch before any campaign object is created.
  if (spec.imageBase64) spec = { ...spec, imageHash: await uploadAdImage(token, spec.accountId, spec.imageBase64) };
  const campaign = await graphPost(token, `/act_${spec.accountId.replace(/^act_/, "")}/campaigns`, buildCampaignPayload(spec));
  const adSet = await graphPost(token, `/act_${spec.accountId.replace(/^act_/, "")}/adsets`, buildAdSetPayload(spec, campaign.id));
  const creative = await graphPost(token, `/act_${spec.accountId.replace(/^act_/, "")}/adcreatives`, buildCreativePayload(spec));
  const ad = await graphPost(token, `/act_${spec.accountId.replace(/^act_/, "")}/ads`, buildAdPayload(spec, adSet.id, creative.id));
  return { accountId: spec.accountId, campaignId: campaign.id, adSetId: adSet.id, creativeId: creative.id, adId: ad.id };
}
