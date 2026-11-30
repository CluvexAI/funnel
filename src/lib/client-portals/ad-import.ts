// "Import Campaign" in Paid Ads: read the campaigns that already exist in the owner's linked ad account and show them in
// Launched Ads. These are the pure mappers (no network) so they can be tested on their own; the route
// (app/api/p/[slug]/ad-import) does the reading, with the owner's own grant.

export type ImportStatus = "active" | "paused" | "other";

export interface ImportableCampaign {
  id: string;
  name: string;
  status: ImportStatus;
  /** e.g. OUTCOME_TRAFFIC, or SEARCH for Google. */
  objective: string;
  /** Whole currency units per day; null when the platform doesn't report one. */
  dailyBudget: number | null;
}

/** Meta effective_status / status → what the table shows. */
export function metaStatus(status: string): ImportStatus {
  const s = status.toUpperCase();
  if (s === "ACTIVE") return "active";
  if (s === "PAUSED" || s === "CAMPAIGN_PAUSED" || s === "ADSET_PAUSED") return "paused";
  return "other";
}

export function googleStatus(status: string): ImportStatus {
  const s = status.toUpperCase();
  if (s === "ENABLED") return "active";
  if (s === "PAUSED") return "paused";
  return "other";
}

interface MetaLike {
  id: string;
  name: string;
  status: string;
  effectiveStatus: string;
  objective: string;
  dailyBudget: number | null;
}

/** Deleted / archived Meta campaigns aren't importable. */
export function fromMeta(list: MetaLike[]): ImportableCampaign[] {
  return list
    .filter((c) => c.id && !/^(DELETED|ARCHIVED)$/i.test(c.status) && !/^(DELETED|ARCHIVED)$/i.test(c.effectiveStatus))
    .map((c) => ({ id: c.id, name: c.name || `Campaign ${c.id}`, status: metaStatus(c.effectiveStatus || c.status), objective: c.objective, dailyBudget: c.dailyBudget }));
}

interface GoogleRow {
  campaign?: { id?: string | number; name?: string; status?: string; advertisingChannelType?: string };
  campaignBudget?: { amountMicros?: string | number };
}

export const GOOGLE_CAMPAIGN_QUERY =
  "SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, campaign_budget.amount_micros " +
  "FROM campaign WHERE campaign.status != 'REMOVED' ORDER BY campaign.id DESC LIMIT 200";

export function fromGoogle(rows: unknown[]): ImportableCampaign[] {
  const out: ImportableCampaign[] = [];
  for (const raw of rows as GoogleRow[]) {
    const id = raw.campaign?.id != null ? String(raw.campaign.id) : "";
    if (!id) continue;
    const micros = Number(raw.campaignBudget?.amountMicros);
    out.push({
      id,
      name: raw.campaign?.name || `Campaign ${id}`,
      status: googleStatus(raw.campaign?.status ?? ""),
      objective: raw.campaign?.advertisingChannelType ?? "SEARCH",
      dailyBudget: Number.isFinite(micros) && micros > 0 ? micros / 1_000_000 : null,
    });
  }
  return out;
}

/** Everything in `wanted` that exists in `available` and isn't already imported — never trusts ids from the browser. */
export function pickToImport(available: ImportableCampaign[], wanted: string[] | "all", already: Set<string>): ImportableCampaign[] {
  const want = wanted === "all" ? null : new Set(wanted);
  return available.filter((c) => (!want || want.has(c.id)) && !already.has(c.id));
}
