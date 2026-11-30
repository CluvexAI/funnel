// AI Ads Portal — insights aggregation for dashboards (plan §7): pure selectors over
// the stored InsightRow grain. No state access, no rendering.

import type { AdsState, InsightRow } from "./types";

export interface Totals {
  impressions: number;
  clicks: number;
  spend: number;
  leads: number;
  qualified: number;
  won: number;
  revenue: number;
}

export const ZERO_TOTALS: Totals = {
  impressions: 0,
  clicks: 0,
  spend: 0,
  leads: 0,
  qualified: 0,
  won: 0,
  revenue: 0,
};

export function dateRangeKeys(days: number, endOffset = 0, from: number = Date.now()): string[] {
  const keys: string[] = [];
  for (let d = endOffset + days - 1; d >= endOffset; d--) {
    keys.push(new Date(from - d * 86_400_000).toISOString().slice(0, 10));
  }
  return keys;
}

export function rowsInRange(
  state: AdsState,
  opts: { accountId?: string | null; days: number; endOffset?: number },
): InsightRow[] {
  // The server snapshot is always empty — bail out before any Date.now() so prerender
  // is never blocked by clock access during SSR (block-prerender-current-time-client).
  if (!state.insights.length) return [];
  const keys = new Set(dateRangeKeys(opts.days, opts.endOffset ?? 0));
  return state.insights.filter(
    (r) => keys.has(r.date) && (!opts.accountId || r.accountId === opts.accountId),
  );
}

export function totalsFor(rows: InsightRow[]): Totals {
  return rows.reduce<Totals>(
    (acc, r) => ({
      impressions: acc.impressions + r.impressions,
      clicks: acc.clicks + r.clicks,
      spend: acc.spend + r.spend,
      leads: acc.leads + r.leads,
      qualified: acc.qualified + r.qualified,
      won: acc.won + r.won,
      revenue: acc.revenue + r.revenue,
    }),
    { ...ZERO_TOTALS },
  );
}

export function byCampaign(rows: InsightRow[]): Map<string, Totals> {
  const map = new Map<string, Totals>();
  for (const r of rows) {
    const cur = map.get(r.campaignId) ?? { ...ZERO_TOTALS };
    map.set(r.campaignId, {
      impressions: cur.impressions + r.impressions,
      clicks: cur.clicks + r.clicks,
      spend: cur.spend + r.spend,
      leads: cur.leads + r.leads,
      qualified: cur.qualified + r.qualified,
      won: cur.won + r.won,
      revenue: cur.revenue + r.revenue,
    });
  }
  return map;
}

export function byDay(rows: InsightRow[]): { date: string; spend: number; leads: number }[] {
  const map = new Map<string, { date: string; spend: number; leads: number }>();
  for (const r of rows) {
    const cur = map.get(r.date) ?? { date: r.date, spend: 0, leads: 0 };
    cur.spend += r.spend;
    cur.leads += r.leads;
    map.set(r.date, cur);
  }
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function safeDiv(n: number, d: number): number {
  return d > 0 ? n / d : 0;
}

/** CRM-attributed cost metrics (plan §7.1 CRM-attributed dashboard). */
export function crmMetrics(t: Totals): { cpl: number; cpql: number; cpw: number; roas: number; ctr: number } {
  return {
    cpl: safeDiv(t.spend, t.leads),
    cpql: safeDiv(t.spend, t.qualified),
    cpw: safeDiv(t.spend, t.won),
    roas: safeDiv(t.revenue, t.spend),
    ctr: safeDiv(t.clicks, t.impressions),
  };
}
