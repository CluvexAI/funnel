/**
 * meta-ads-actions.mjs — Facebook Marketing API campaign actions that ALWAYS affect
 * Ads Manager (Graph API v26.0). Zero dependencies: works in Node 18+, Deno, Bun and
 * edge runtimes (anything with `fetch` + `URLSearchParams`).
 *
 * ────────────────────────────────────────────────────────────────────────────────
 * THE ONE RULE EVERY CALLER MUST FOLLOW (this is the bug this module prevents):
 *
 *     META FIRST, YOUR DATABASE SECOND.
 *
 * Run the action here; only update your own records / show a success message AFTER
 * the Graph call resolves. If it throws, surface `err.message` (Meta's human-readable
 * text) and leave your UI state untouched. A "deleted!" toast while the campaign is
 * still live in Ads Manager is exactly what happens when the local row is removed
 * first — or when the Graph error is swallowed.
 * ────────────────────────────────────────────────────────────────────────────────
 *
 * Verified rules encoded here (each one was reproduced against a live ad account):
 *  1. Deleting a campaign is `POST /<id> {status:"DELETED"}` — a plain
 *     `DELETE /<id>` returns "(#100) Invalid parameter". Deletion cascades to the
 *     campaign's ad sets and ads.
 *  2. `bid_strategy` is a CAMPAIGN-level knob. Omit it at campaign creation and Meta
 *     defaults the copy to a bid-requiring strategy, then rejects every ad set with
 *     "Bid amount required".
 *  3. `bid_amount` on the ad set is accepted (and required) ONLY under the
 *     bid-capping strategies (LOWEST_COST_WITH_BID_CAP / TARGET_COST / COST_CAP).
 *     Under LOWEST_COST_WITHOUT_CAP Meta rejects it outright.
 *  4. A campaign without its own budget must declare `is_adset_budget_sharing_enabled`
 *     ("true"); ad sets then carry their own budgets.
 *  5. Campaign listings must follow paging — one page of 100 is not the account, and
 *     anything diffing against a partial listing will drop real campaigns.
 *
 * Money units: every budget this module ACCEPTS is whole currency (e.g. 600 = ₹600);
 * every budget Meta returns is converted back to whole currency. Meta itself stores
 * minor units (×100) — the conversion happens here.
 */

export const GRAPH_VERSION = "v26.0";

/** Bid strategies that require a bid_amount (cap or target cost). */
const NEEDS_BID = new Set(["LOWEST_COST_WITH_BID_CAP", "TARGET_COST", "COST_CAP"]);

/** Graph error with Meta's human-readable message plus machine-readable flags. */
export class MetaAdsError extends Error {
  constructor(message, info = {}) {
    super(message);
    this.name = "MetaAdsError";
    this.code = info.code ?? null;
    this.subcode = info.subcode ?? null;
    this.httpStatus = info.httpStatus ?? null;
    /** Token expired/revoked — clear it and make the user sign in again. */
    this.reauthRequired = info.reauthRequired ?? false;
    /** The token is valid but lacks a permission (e.g. ads_management). */
    this.permissionRequired = info.permissionRequired ?? false;
    /** The raw Graph error object, for logging. */
    this.raw = info.raw ?? null;
  }
}

// ── low-level Graph plumbing ────────────────────────────────────────────────────

function toForm(params) {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    body.set(k, typeof v === "string" ? v : JSON.stringify(v));
  }
  return body;
}

function toError(httpStatus, body) {
  const e = (body && typeof body === "object" ? body.error : null) ?? {};
  const code = e.code ?? httpStatus;
  const subcode = e.error_subcode ?? null;
  // Prefer Meta's human-readable text over the generic message ("Invalid parameter").
  const message = e.error_user_msg || e.error_user_title || e.message || `Graph API error (HTTP ${httpStatus})`;
  return new MetaAdsError(message, {
    code,
    subcode,
    httpStatus,
    raw: e,
    reauthRequired: code === 190 || code === 102 || code === 463 || code === 467,
    permissionRequired: code === 200 || (code === 10 && /permission/i.test(e.message ?? "")),
  });
}

async function graphCall(method, token, path, params, version) {
  const base = `https://graph.facebook.com/${version ?? GRAPH_VERSION}`;
  const res =
    method === "GET"
      ? await fetch(`${base}${path}?${toForm({ ...params, access_token: token })}`, { method: "GET" })
      : await fetch(`${base}${path}`, { method: "POST", body: toForm({ ...params, access_token: token }) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body?.error) throw toError(res.status, body);
  return body;
}

const graphGet = (token, path, params, version) => graphCall("GET", token, path, params, version);
const graphPost = (token, path, params, version) => graphCall("POST", token, path, params, version);

/** Follow paging (capped at 20 pages / 2000) and return every item exactly once (rule 5). */
async function listPaged(token, path, fields, version) {
  const items = [];
  const seen = new Set();
  let after = null;
  for (let page = 0; page < 20; page++) {
    const body = await graphGet(token, path, { fields, limit: "100", ...(after ? { after } : {}) }, version);
    for (const item of body.data ?? []) {
      const id = String(item.id ?? "");
      if (!id || seen.has(id)) continue;
      seen.add(id);
      items.push(item);
    }
    const next = body.paging?.cursors?.after;
    if (!body.paging?.next || !next || next === after) break;
    after = next;
  }
  return items;
}

const bareAccount = (accountId) => `/act_${String(accountId).replace(/^act_/, "")}`;
const bareId = (id) => `/${String(id).replace(/^\//, "")}`;
const toMs = (v) => {
  if (typeof v === "number") return v * 1000;
  if (typeof v === "string") {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : t;
  }
  return null;
};

// ── pure payload builders (exported for tests) ──────────────────────────────────

/** Campaign create — rules 2 & 4 above. `spec.dailyBudget` is whole currency. */
export function buildCampaignCreatePayload(spec) {
  const p = {
    name: spec.name,
    objective: spec.objective ?? "OUTCOME_LEADS",
    status: "PAUSED", // safe-by-default: nothing spends until you activate it
    special_ad_categories: JSON.stringify(spec.specialAdCategories ?? []),
    // Rule 2: bidding lives at the campaign level.
    bid_strategy: spec.bidStrategy ?? "LOWEST_COST_WITHOUT_CAP",
  };
  if (spec.dailyBudget != null) {
    p.daily_budget = Math.round(spec.dailyBudget * 100); // rule 4: campaign budgets
  } else if (spec.lifetimeBudget != null) {
    p.lifetime_budget = Math.round(spec.lifetimeBudget * 100);
  } else {
    // No campaign budget → the ad sets carry budgets; declare sharing (rule 4).
    p.is_adset_budget_sharing_enabled = "true";
  }
  return p;
}

/** Ad-set create — rule 3: never set bid_strategy/bid_amount here. */
export function buildAdSetCreatePayload(spec, campaignId) {
  const p = {
    name: spec.adSetName ?? `${spec.name} — ad set`,
    campaign_id: campaignId,
    status: "PAUSED",
    billing_event: "IMPRESSIONS",
    targeting: spec.targeting ?? { geo_locations: { countries: ["US"] } },
  };
  if (spec.pixelId) {
    p.optimization_goal = "OFFSITE_CONVERSIONS";
    p.promoted_object = {
      pixel_id: spec.pixelId,
      ...(spec.customEventType ? { custom_event_type: spec.customEventType } : {}),
    };
  } else {
    p.optimization_goal = "LINK_CLICKS";
  }
  if (spec.dailyBudget != null) p.daily_budget = Math.round(spec.dailyBudget * 100);
  if (spec.lifetimeBudget != null) p.lifetime_budget = Math.round(spec.lifetimeBudget * 100);
  return p;
}

/** Link creative (single-asset). */
export function buildCreativeCreatePayload(spec) {
  return {
    name: String(spec.headline ?? spec.name).slice(0, 40),
    object_story_spec: {
      link_data: {
        message: spec.primaryText ?? "",
        name: spec.headline ?? spec.name,
        link: spec.destinationUrl,
        call_to_action: { type: spec.ctaType ?? "LEARN_MORE", value: { link: spec.destinationUrl } },
      },
    },
  };
}

export function buildAdCreatePayload(spec, adSetId, creativeId) {
  return {
    name: String(spec.headline ?? spec.name).slice(0, 40),
    adset_id: adSetId,
    creative: JSON.stringify({ creative_id: creativeId }),
    status: "PAUSED",
  };
}

/**
 * Clone: campaign payload. Copies the source's campaign-level `bid_strategy` and
 * budgets; without the strategy the copy's ad sets fail with "Bid amount required".
 * With no campaign budget, declares ad-set budget sharing (rule 4).
 */
export function buildCampaignClonePayload(source) {
  const p = {
    name: `${source.name ?? "Campaign"} (copy)`,
    objective: source.objective,
    status: "PAUSED",
    special_ad_categories: JSON.stringify(source.special_ad_categories ?? []),
    bid_strategy:
      typeof source.bid_strategy === "string" && source.bid_strategy ? source.bid_strategy : "LOWEST_COST_WITHOUT_CAP",
  };
  if (source.daily_budget) p.daily_budget = source.daily_budget; // already minor units
  if (source.lifetime_budget) p.lifetime_budget = source.lifetime_budget;
  if (!source.daily_budget && !source.lifetime_budget) p.is_adset_budget_sharing_enabled = "true";
  return p;
}

/**
 * Clone: ad-set payload. The campaign's `bid_strategy` governs bidding (an ad-set-level
 * bid_strategy is ignored on v26.0); `bid_amount` is carried over ONLY when that
 * strategy is a bid cap/target — under auto-bid Meta rejects it (rule 3).
 */
export function buildAdSetClonePayload(source, campaignId, campaignStrategy) {
  const p = {
    name: source.name,
    campaign_id: campaignId,
    status: "PAUSED",
    targeting: source.targeting,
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

// ── READ (for sync — your table should show what Ads Manager shows) ─────────────

/**
 * GET /act_<id>/campaigns — the account's campaigns, following paging so the listing
 * is complete (rule 5). Whole-currency budgets, epoch-ms times.
 */
export async function listCampaigns(token, accountId, version) {
  const items = await listPaged(
    token,
    `${bareAccount(accountId)}/campaigns`,
    "id,name,status,effective_status,objective,daily_budget,lifetime_budget,bid_strategy,created_time,updated_time",
    version,
  );
  return items.map((c) => ({
    id: String(c.id),
    name: String(c.name ?? ""),
    status: String(c.status ?? ""), // ACTIVE / PAUSED / ARCHIVED / DELETED
    effectiveStatus: String(c.effective_status ?? c.status ?? ""),
    objective: String(c.objective ?? ""),
    dailyBudget: c.daily_budget != null ? Number(c.daily_budget) / 100 : null,
    lifetimeBudget: c.lifetime_budget != null ? Number(c.lifetime_budget) / 100 : null,
    bidStrategy: c.bid_strategy ?? null,
    createdAt: toMs(c.created_time),
    updatedAt: toMs(c.updated_time),
  }));
}

// ── DATASETS (Meta Pixel / Conversions API event collectors) ────────────────────
// In Events Manager these are the rows "Dataset name / Dataset ID / Pixel code".
// On the API they are AdsPixel nodes on the ad account (edge `adspixels`); the id is
// the `pixel_id` you pass to ad sets in `promoted_object`.

function mapDataset(c) {
  return {
    id: String(c.id ?? ""),
    name: String(c.name ?? ""),
    /** The pixel snippet ("Pixel code → Copy code" in Events Manager). */
    code: c.code ?? null,
    createdAt: toMs(c.creation_time),
    lastFiredAt: toMs(c.last_fired_time),
  };
}

/**
 * Create a Facebook Dataset (Meta Pixel) on an ad account. Returns the new dataset
 * `{id, name}` — store the id: it is the `pixel_id` for `promoted_object` and the id
 * shown in Events Manager.
 *
 * Meta enforces ONE dataset per ad account: if the account already has one, this
 * throws MetaAdsError `(#6200) A pixel already exists for this account`. In that case
 * reuse the existing dataset (`listDatasets`) instead of creating, or use a fresh ad
 * account. Business portfolios may own up to 100 datasets — but creation there is
 * Events Manager-only (`/{business}/owned_pixels` is read-only); list them with
 * `listBusinessDatasets`.
 */
export async function createDataset(token, accountId, name, version) {
  const clean = typeof name === "string" ? name.trim() : "";
  if (!clean) throw new MetaAdsError("Dataset name is required.");
  const created = await graphPost(token, `${bareAccount(accountId)}/adspixels`, { name: clean }, version);
  return { id: String(created.id ?? ""), name: clean };
}

/** Datasets on an ad account (paged). Set `includeCode` to fetch the pixel snippet. */
export async function listDatasets(token, accountId, { includeCode = false } = {}, version) {
  const items = await listPaged(
    token,
    `${bareAccount(accountId)}/adspixels`,
    includeCode ? "id,name,code,creation_time,last_fired_time" : "id,name,creation_time,last_fired_time",
    version,
  );
  return items.map(mapDataset);
}

/** Datasets owned by a Business portfolio — the Events Manager dataset list. */
export async function listBusinessDatasets(token, businessId, { includeCode = false } = {}, version) {
  const items = await listPaged(
    token,
    `${bareId(businessId)}/owned_pixels`,
    includeCode ? "id,name,code,creation_time,last_fired_time" : "id,name,creation_time,last_fired_time",
    version,
  );
  return items.map(mapDataset);
}

/** One dataset by id (works for any dataset the token can see). */
export async function getDataset(token, datasetId, { includeCode = true } = {}, version) {
  const c = await graphGet(
    token,
    bareId(datasetId),
    { fields: includeCode ? "id,name,code,creation_time,last_fired_time" : "id,name,creation_time,last_fired_time" },
    version,
  );
  return mapDataset(c);
}

// ── ACTIONS (every one of these changes Ads Manager) ────────────────────────────

/** Pause / resume / archive a real campaign: POST /<id> {status}. */
export async function setCampaignStatus(token, campaignId, status, version) {
  if (!["ACTIVE", "PAUSED", "ARCHIVED", "DELETED"].includes(status)) {
    throw new MetaAdsError(`Unknown campaign status: ${status}`);
  }
  return graphPost(token, bareId(campaignId), { status }, version);
}

export const pauseCampaign = (token, campaignId, version) =>
  setCampaignStatus(token, campaignId, "PAUSED", version);
export const resumeCampaign = (token, campaignId, version) =>
  setCampaignStatus(token, campaignId, "ACTIVE", version);

/**
 * Edit a real campaign. Meta does not allow changing the objective after creation —
 * only `name` and budget are updatable. Budgets are whole currency.
 */
export async function updateCampaign(token, campaignId, patch, version) {
  const params = {};
  if (patch.name != null && String(patch.name).trim()) params.name = String(patch.name).trim();
  if (patch.dailyBudget != null) params.daily_budget = Math.round(patch.dailyBudget * 100);
  else if (patch.lifetimeBudget != null) params.lifetime_budget = Math.round(patch.lifetimeBudget * 100);
  if (!Object.keys(params).length) return null; // nothing to do — and nothing to claim
  return graphPost(token, bareId(campaignId), params, version);
}

/**
 * Delete a real campaign PERMANENTLY (cascades to its ad sets and ads).
 * Rule 1: this is an UPDATE setting status=DELETED — never a DELETE request.
 */
export async function deleteCampaign(token, campaignId, version) {
  return graphPost(token, bareId(campaignId), { status: "DELETED" }, version);
}

/**
 * Create campaign → ad set → creative → ad for one account, EVERY object PAUSED.
 * If any step fails, the partial campaign is deleted so nothing lingers.
 * Returns the created ids — persist them so future actions can find the campaign.
 */
export async function createCampaign(token, accountId, spec, version) {
  const act = bareAccount(accountId);
  const campaign = await graphPost(token, `${act}/campaigns`, buildCampaignCreatePayload(spec), version);
  try {
    const adSet = await graphPost(token, `${act}/adsets`, buildAdSetCreatePayload(spec, campaign.id), version);
    const creative = await graphPost(token, `${act}/adcreatives`, buildCreativeCreatePayload(spec), version);
    const ad = await graphPost(token, `${act}/ads`, buildAdCreatePayload(spec, adSet.id, creative.id), version);
    return { campaignId: campaign.id, adSetId: adSet.id, creativeId: creative.id, adId: ad.id };
  } catch (e) {
    await deleteCampaign(token, campaign.id, version).catch(() => undefined);
    throw e;
  }
}

/**
 * Clone a real campaign as a paused copy: the campaign plus its ad sets and ads
 * (creatives are reused by id). Never leaves a half-copied campaign behind — the
 * partial copy is deleted before the error is raised. Returns the new campaign id.
 */
export async function cloneCampaign(token, accountId, campaignId, version) {
  const act = bareAccount(accountId);
  const srcId = bareId(campaignId).slice(1);
  const src = await graphGet(
    token,
    `/${srcId}`,
    { fields: "name,objective,special_ad_categories,daily_budget,lifetime_budget,bid_strategy" },
    version,
  );

  const payload = buildCampaignClonePayload(src);
  const created = await graphPost(token, `${act}/campaigns`, payload, version);
  try {
    const strategy = typeof payload.bid_strategy === "string" ? payload.bid_strategy : undefined;
    const adSets = await graphGet(
      token,
      `/${srcId}/adsets`,
      {
        fields: "name,targeting,billing_event,optimization_goal,bid_amount,daily_budget,lifetime_budget,promoted_object",
        limit: "100",
      },
      version,
    );

    const adSetIdMap = new Map();
    let adSetCount = 0;
    for (const s of adSets.data ?? []) {
      const newAdSet = await graphPost(
        token,
        `${act}/adsets`,
        buildAdSetClonePayload(s, created.id, strategy),
        version,
      );
      adSetIdMap.set(String(s.id), newAdSet.id);
      adSetCount++;
    }

    const ads = await graphGet(token, `/${srcId}/ads`, { fields: "name,creative,adset_id", limit: "100" }, version);
    let adCount = 0;
    for (const a of ads.data ?? []) {
      const newAdSetId = a.adset_id ? adSetIdMap.get(String(a.adset_id)) : undefined;
      if (!a.creative?.id || !newAdSetId) continue;
      await graphPost(
        token,
        `${act}/ads`,
        {
          name: a.name,
          campaign_id: created.id,
          adset_id: newAdSetId,
          creative: JSON.stringify({ creative_id: a.creative.id }),
          status: "PAUSED",
        },
        version,
      );
      adCount++;
    }
    return { campaignId: created.id, adSetCount, adCount };
  } catch (e) {
    await deleteCampaign(token, created.id, version).catch(() => undefined);
    throw e;
  }
}
