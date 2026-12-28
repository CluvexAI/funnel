// What the market-data provider cost, per workspace (ambientDoc): one line per paid call, so the credits charged can be compared with the real cost (margin).
// Costs are the provider's own US-dollar figures. This is for the owner and admin only: it is never part of a public report.

import { ambientDoc } from "@/lib/workspace-context";

export interface UsageLine { at: number; tool: string; units: number; usd: number; note: string }
interface Db { version: 1; lines: UsageLine[] }

const io = ambientDoc("seo-geo-usage", "SEO_GEO_USAGE_PATH", "seo-geo-usage.json");
export const MAX_USAGE_LINES = 1000;

const read = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, lines: Array.isArray(raw?.lines) ? raw!.lines.filter((l) => l && typeof l.tool === "string" && Number.isFinite(l.usd)) : [] };
};

export function recordUsage(tool: string, units: number, usd: number, note = "", now = Date.now()): void {
  if (!(usd >= 0)) return;
  const db = read();
  db.lines.push({ at: now, tool, units: Math.max(1, Math.floor(units)), usd: Math.round(usd * 1e6) / 1e6, note: note.slice(0, 120) });
  db.lines = db.lines.slice(-MAX_USAGE_LINES);
  io.write(db);
}

/** Spend per tool since `since` (default: the last 30 days). */
export function usageSummary(since = Date.now() - 30 * 86_400_000): { tool: string; calls: number; units: number; usd: number }[] {
  const by = new Map<string, { tool: string; calls: number; units: number; usd: number }>();
  for (const l of read().lines) {
    if (l.at < since) continue;
    const row = by.get(l.tool) ?? { tool: l.tool, calls: 0, units: 0, usd: 0 };
    row.calls++; row.units += l.units; row.usd = Math.round((row.usd + l.usd) * 1e6) / 1e6;
    by.set(l.tool, row);
  }
  return [...by.values()].sort((a, b) => b.usd - a.usd);
}
