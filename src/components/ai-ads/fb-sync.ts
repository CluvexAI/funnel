// AI Ads Portal — Meta data sync helpers shared by the connect panel and the sign-in
// gate: objective/status mapping and an idempotent "existing campaigns" importer so the
// Campaigns tab reflects what Ad Manager shows. No mocks — real Graph data only.

import { fetchConnectData, type FbSyncCampaign } from "./fb-auth";
import { getAdsState, reconcileMetaCampaigns, type MetaSyncSummary, type SyncCampaignOption } from "./store";

/** Meta objective → console Goal (pure; tested). */
export function metaObjectiveToGoal(objective: string): "leads" | "traffic" | "calls" | "sales" {
  const o = objective.toUpperCase();
  if (o.includes("LEAD")) return "leads";
  if (o.includes("SALES") || o.includes("CONVERSION") || o.includes("CATALOG")) return "sales";
  if (o.includes("CALL") || o.includes("STORE_TRAFFIC")) return "calls";
  return "traffic";
}

/**
 * Which ad account the sync picker should show first: the first one that actually has
 * campaigns (so "already running" campaigns are visible immediately), else the first.
 */
export function pickDefaultAccount(accounts: { id: string }[], counts: Record<string, number>): string | null {
  const withCampaigns = accounts.find((a) => (counts[a.id] ?? 0) > 0);
  return (withCampaigns ?? accounts[0])?.id ?? null;
}

/** Graph campaign → store sync option. */
export function toSyncCampaign(c: FbSyncCampaign): SyncCampaignOption {
  return {
    externalId: c.id,
    name: c.name,
    status: c.status,
    effectiveStatus: c.effectiveStatus,
    objective: metaObjectiveToGoal(c.objective),
    dailyBudget: c.dailyBudget,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

/** True when the campaign exists on Meta (numeric external id). Portal-local campaigns
 *  (seed fixtures, clones without a Meta id) are managed in the portal only. */
export function isRealMetaCampaign(c: { externalId: string }): boolean {
  return /^\d+$/.test(c.externalId);
}

export interface MetaCampaignAction {
  action: "status" | "update" | "delete" | "clone";
  campaignId: string;
  accountId: string;
  status?: "ACTIVE" | "PAUSED";
  name?: string;
  dailyBudgetMinor?: number;
}

export type MetaActionResult =
  | { ok: true; campaignId?: string; adSetCount?: number; adCount?: number }
  | { ok: false; reason: string };

/**
 * Run one campaign action against the Marketing API (POST /api/facebook/campaign-action).
 * Callers update the local store only when this returns ok — the portal never claims a
 * change that Meta did not accept.
 */
export async function runMetaCampaignAction(body: MetaCampaignAction): Promise<MetaActionResult> {
  try {
    const res = await fetch("/api/facebook/campaign-action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as {
      error?: string;
      campaignId?: string;
      adSetCount?: number;
      adCount?: number;
    };
    if (!res.ok) return { ok: false, reason: json.error ?? `Facebook returned status ${res.status}.` };
    return { ok: true, campaignId: json.campaignId, adSetCount: json.adSetCount, adCount: json.adCount };
  } catch {
    return { ok: false, reason: "Could not reach the Facebook action endpoint." };
  }
}

export type MetaSyncResult = MetaSyncSummary & { ok: boolean; at: number };

/**
 * Reconcile the store against the Marketing API listing for the given accounts. Each
 * account's listing is authoritative ONLY when present in `campaignsByAccount`: a
 * missing key means the server-side fetch failed ("unknown"), and that account is
 * skipped entirely — a transient error must never be read as "no campaigns" and delete
 * rows that still exist on Meta. Returns the totals across reconciled accounts.
 */
export function applyConnectCampaigns(
  accounts: { id: string; externalId: string }[],
  campaignsByAccount: Record<string, FbSyncCampaign[]>,
): MetaSyncSummary {
  const total: MetaSyncSummary = { added: 0, updated: 0, removed: 0 };
  for (const account of accounts) {
    const list = campaignsByAccount[account.externalId];
    if (!list) continue;
    const diff = reconcileMetaCampaigns(account.id, list.map(toSyncCampaign));
    total.added += diff.added;
    total.updated += diff.updated;
    total.removed += diff.removed;
  }
  return total;
}

/**
 * Refresh the store from the Marketing API for every connected Meta account, using the
 * single connect-data request (one round trip — "connect once to fetch all details").
 * Reconciling, so it is safe at any cadence: Ads Manager-side renames, pause/resume,
 * budget edits and deletes flow into the portal (see applyConnectCampaigns for the
 * per-account safety contract). Silent unless asked to report.
 */
export async function syncMetaCampaigns(): Promise<MetaSyncResult> {
  const metaAccounts = getAdsState().accounts.filter((a) => a.platform === "meta");
  if (!metaAccounts.length) return { ok: true, added: 0, updated: 0, removed: 0, at: Date.now() };
  const res = await fetchConnectData();
  if (!res.ok) return { ok: false, added: 0, updated: 0, removed: 0, at: Date.now() };
  return { ok: true, ...applyConnectCampaigns(metaAccounts, res.data.campaigns), at: Date.now() };
}
