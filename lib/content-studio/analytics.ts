// Content Studio — analytics & feedback loop (plan §11). Insights sync at 24h / 72h / 7d
// after publish (FB/IG Insights, GBP performance; deterministic simulation in sandbox),
// post tagging (topic, hook type, format, platform, time slot), a weekly analysis job that
// writes learnings back into the brand profile context (fed into the next research and
// generation prompts), and per-client scorecards.

import { mutateCsDb, getCsDb, findSettings, defaultSettings, uid, listMetrics } from "./store";
import { pushAudit } from "./audit";
import { getPublisher } from "./publishers";
import { zonedParts } from "./slots";
import type { BrandProfile, MetricWindow, Platform, PostMetric, PostVariant } from "./types";

const WINDOWS: { key: MetricWindow; afterMs: number }[] = [
  { key: "24h", afterMs: 24 * 3600 * 1000 },
  { key: "72h", afterMs: 72 * 3600 * 1000 },
  { key: "7d", afterMs: 7 * 24 * 3600 * 1000 },
];

/** Pull metrics for every published variant whose window has elapsed (plan §11). */
export async function syncMetrics(portalId: string, now = Date.now()): Promise<number> {
  const targets: { variant: PostVariant; window: MetricWindow }[] = [];
  mutateCsDb((db) => {
    for (const variant of db.variants) {
      if (variant.portalId !== portalId || variant.status !== "published" || !variant.publishedAt || !variant.externalPostId) continue;
      for (const w of WINDOWS) {
        if (now - variant.publishedAt < w.afterMs) continue;
        const existing = db.metrics.find((m) => m.postVariantId === variant.id && m.window === w.key);
        if (existing) continue;
        targets.push({ variant, window: w.key });
      }
    }
  });

  let synced = 0;
  for (const target of targets) {
    const connection = getCsDb().connections.find(
      (c) => c.portalId === portalId && (c.id === target.variant.connectionId || c.platform === target.variant.platform),
    );
    const publisher = getPublisher(target.variant.platform, connection);
    try {
      const m = await publisher.fetchMetrics(connection ?? ({ platform: target.variant.platform } as never), target.variant.externalPostId!, target.window);
      mutateCsDb((db) => {
        if (db.metrics.some((x) => x.postVariantId === target.variant.id && x.window === target.window)) return;
        const row: PostMetric = {
          id: uid("met"),
          postVariantId: target.variant.id,
          portalId,
          capturedAt: now,
          window: target.window,
          ...m,
        };
        db.metrics.push(row);
      });
      synced++;
    } catch {
      /* transient insights failure — retried next tick */
    }
  }
  if (synced > 0) {
    mutateCsDb((db) => {
      pushAudit(db, {
        portalId,
        actor: "system:analytics",
        actorType: "system",
        action: "analytics.synced",
        entity: portalId,
        after: { synced },
        now,
      });
    });
  }
  return synced;
}

// ─── Tagging + performance aggregation ──────────────────────────────────────

export interface PerfRow {
  variantId: string;
  topic: string;
  platform: Platform;
  format: string;
  hookType: string;
  hour: number;
  engagement: number;
  reach: number;
  window: MetricWindow;
}

export function performanceRows(portalId: string): PerfRow[] {
  const db = getCsDb();
  const settings = findSettings(db, portalId) ?? defaultSettings(portalId);
  const rows: PerfRow[] = [];
  for (const metric of db.metrics.filter((m) => m.portalId === portalId)) {
    const variant = db.variants.find((v) => v.id === metric.postVariantId);
    const item = variant ? db.calendarItems.find((i) => i.id === variant.calendarItemId) : null;
    if (!variant) continue;
    rows.push({
      variantId: variant.id,
      topic: item?.title ?? "",
      platform: variant.platform,
      format: variant.format,
      hookType: variant.extra.hookType ?? "n/a",
      hour: item ? zonedParts(item.scheduledAt, settings.timezone).hour : 0,
      engagement: metric.engagement,
      reach: metric.reach,
      window: metric.window,
    });
  }
  return rows;
}

export interface Scorecard {
  totals: { reach: number; impressions: number; engagement: number; clicks: number; videoViews: number; shares: number };
  byPlatform: Record<string, { reach: number; engagement: number; posts: number }>;
  bestFormat: string | null;
  bestHour: number | null;
  topTopics: { topic: string; engagement: number }[];
  bottomTopics: { topic: string; engagement: number }[];
  posts: {
    variantId: string;
    title: string;
    platform: Platform;
    permalink: string | null;
    publishedAt: number | null;
    reach: number;
    engagement: number;
  }[];
}

export function scorecard(portalId: string): Scorecard {
  const db = getCsDb();
  const rows = performanceRows(portalId).filter((r) => r.window === "7d" || r.window === "72h" || r.window === "24h");
  const totals = { reach: 0, impressions: 0, engagement: 0, clicks: 0, videoViews: 0, shares: 0 };
  for (const m of db.metrics.filter((x) => x.portalId === portalId)) {
    totals.reach += m.reach;
    totals.impressions += m.impressions;
    totals.engagement += m.engagement;
    totals.clicks += m.clicks;
    totals.videoViews += m.videoViews;
    totals.shares += m.shares;
  }

  const byPlatform: Record<string, { reach: number; engagement: number; posts: number }> = {};
  const byFormat: Record<string, number> = {};
  const byHour: Record<number, number> = {};
  const byTopic: Record<string, number> = {};
  const seenVariants = new Set<string>();
  for (const r of rows) {
    if (!seenVariants.has(r.variantId)) {
      seenVariants.add(r.variantId);
      const p = (byPlatform[r.platform] ??= { reach: 0, engagement: 0, posts: 0 });
      p.reach += r.reach;
      p.engagement += r.engagement;
      p.posts += 1;
    }
    byFormat[r.format] = (byFormat[r.format] ?? 0) + r.engagement;
    byHour[r.hour] = (byHour[r.hour] ?? 0) + r.engagement;
    if (r.topic) byTopic[r.topic] = (byTopic[r.topic] ?? 0) + r.engagement;
  }

  const bestFormat = Object.entries(byFormat).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const bestHour = Object.entries(byHour).sort((a, b) => b[1] - a[1])[0]?.[0];
  const topics = Object.entries(byTopic).sort((a, b) => b[1] - a[1]);

  return {
    totals,
    byPlatform,
    bestFormat,
    bestHour: bestHour != null ? Number(bestHour) : null,
    topTopics: topics.slice(0, 3).map(([topic, engagement]) => ({ topic, engagement })),
    bottomTopics: topics.slice(-3).reverse().map(([topic, engagement]) => ({ topic, engagement })),
    posts: db.variants
      .filter((v) => v.portalId === portalId && v.publishedAt != null)
      .map((v) => {
        const item = db.calendarItems.find((i) => i.id === v.calendarItemId);
        const best = db.metrics
          .filter((m) => m.postVariantId === v.id)
          .sort((a, b) => b.capturedAt - a.capturedAt)[0];
        return {
          variantId: v.id,
          title: item?.title ?? "",
          platform: v.platform,
          permalink: v.permalink,
          publishedAt: v.publishedAt,
          reach: best?.reach ?? 0,
          engagement: best?.engagement ?? 0,
        };
      })
      .sort((a, b) => b.engagement - a.engagement),
  };
}

// ─── Weekly learnings loop (plan §11) ───────────────────────────────────────

/** Summarise winners/losers and write learnings into the brand profile context. */
export function weeklyLearnings(portalId: string, now = Date.now()): string[] {
  const card = scorecard(portalId);
  const learnings: string[] = [];
  if (card.bestFormat) learnings.push(`Best performing format lately: ${card.bestFormat}.`);
  if (card.bestHour != null) learnings.push(`Posts around ${card.bestHour}:00 local get the most engagement.`);
  for (const t of card.topTopics) learnings.push(`Topic "${t.topic}" is a winner (${t.engagement} engagements).`);
  for (const t of card.bottomTopics) learnings.push(`Topic "${t.topic}" underperforms — angle it differently or drop it.`);
  if (learnings.length === 0) return [];

  mutateCsDb((db) => {
    const brand = db.brandProfiles.find((b) => b.portalId === portalId);
    if (!brand) return;
    const existing = new Set(brand.learnings.map((l) => l.text));
    for (const text of learnings) {
      if (existing.has(text)) continue;
      brand.learnings.push({ createdAt: now, text, source: "weekly" });
    }
    // Keep the context bounded: newest 20 learnings.
    brand.learnings = brand.learnings.sort((a, b) => b.createdAt - a.createdAt).slice(0, 20);
    brand.updatedAt = now;
    pushAudit(db, {
      portalId,
      actor: "system:analytics",
      actorType: "system",
      action: "learnings.updated",
      entity: portalId,
      after: { added: learnings.length },
      now,
    });
  });
  return learnings;
}

/** Preferred hours for smart slots — derived from engagement by posting hour. */
export function preferredHours(portalId: string, fallback: number[] = []): number[] {
  const byHour: Record<number, number> = {};
  for (const r of performanceRows(portalId)) {
    byHour[r.hour] = (byHour[r.hour] ?? 0) + r.engagement;
  }
  const sorted = Object.entries(byHour)
    .sort((a, b) => b[1] - a[1])
    .map(([h]) => Number(h))
    .filter((h) => h >= 0 && h <= 23);
  return sorted.slice(0, 3).length > 0 ? sorted.slice(0, 3) : fallback;
}

/** Monthly exportable client report (plan §11). */
export function monthlyReport(portalId: string, now = Date.now()): Record<string, unknown> {
  const card = scorecard(portalId);
  const db = getCsDb();
  const monthStart = new Date(now);
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const published = db.variants.filter((v) => v.portalId === portalId && v.publishedAt != null && v.publishedAt >= monthStart.getTime());
  return {
    month: `${monthStart.getUTCFullYear()}-${String(monthStart.getUTCMonth() + 1).padStart(2, "0")}`,
    publishedPosts: published.length,
    byPlatform: published.reduce<Record<string, number>>((acc, v) => {
      acc[v.platform] = (acc[v.platform] ?? 0) + 1;
      return acc;
    }, {}),
    totals: card.totals,
    topTopics: card.topTopics,
    bestFormat: card.bestFormat,
    bestHour: card.bestHour,
    generatedAt: now,
  };
}
