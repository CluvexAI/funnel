// Scoring. A check is worth 1 (pass), 0.5 (warn) or 0 (fail); an unknown check is left out. A category with nothing measured has no score. The GEO
// score is the six categories weighted 25 / 20 / 20 / 15 / 10 / 10 (the weights are renormalised over the categories that were measured).
// SEO and AEO are the same checks filtered by tag. The numbers are deterministic; no model is involved.

import { CATEGORY_WEIGHT, type Action, type Category, type Check, type Scores, type Tag, type Tier } from "./types";

const worth = (c: Check): number => (c.status === "pass" ? 1 : c.status === "warn" ? 0.5 : 0);
const measured = (c: Check): boolean => c.status !== "unknown";

/** Weighted mean of the measured checks, 0-100, or null when none were measured. */
export function scoreOf(checks: readonly Check[]): number | null {
  const m = checks.filter(measured);
  const w = m.reduce((s, c) => s + c.weight, 0);
  return w === 0 ? null : Math.round((m.reduce((s, c) => s + worth(c) * c.weight, 0) / w) * 100);
}

/** What each platform's readiness is made of. Inputs are the categories (citability here is the AI-visibility composite) and the crawler-access score. */
export const PLATFORM_WEIGHTS: Record<keyof Scores["platforms"], Partial<Record<Category | "crawler", number>>> = {
  googleAio: { citability: 0.4, technical: 0.3, eeat: 0.15, brand: 0.15 }, // content structure 40, source authority 30, technical 30
  chatgpt: { brand: 0.35, citability: 0.4, crawler: 0.25 }, // entity recognition 35, content 40, crawler access 25
  perplexity: { citability: 0.35, brand: 0.35, eeat: 0.3 },
  gemini: { schema: 0.3, brand: 0.25, crawler: 0.2, technical: 0.25 },
  copilot: { technical: 0.35, schema: 0.3, crawler: 0.2, eeat: 0.15 },
};

function blend(parts: Partial<Record<string, number | null>>, weights: Partial<Record<string, number>>): number | null {
  let sum = 0, w = 0;
  for (const [k, wt] of Object.entries(weights) as [string, number][]) { const v = parts[k]; if (typeof v === "number") { sum += v * wt; w += wt; } }
  return w === 0 ? null : Math.round(sum / w);
}

/** The skill's AI Visibility score: citability 35%, brand mentions 30%, crawler access 25%, llms.txt 10% (weights renormalised over what was measured). */
export const AI_VISIBILITY_WEIGHTS = { page: 0.35, brand: 0.3, crawler: 0.25, llms: 0.1 } as const;

/** The Brand Mention score from the evidence we can read: Wikidata (30 points, full scans), and a YouTube (15) or LinkedIn (10) profile the site links. A profile the site does not link is not counted against it. */
export function brandMention(sameAs: readonly string[], wikidata: "found" | "not-found" | "not-checked"): number | null {
  let earned = 0, max = 0;
  if (wikidata !== "not-checked") { max += 30; if (wikidata === "found") earned += 30; }
  if (sameAs.some((u) => /youtube\.com|youtu\.be/i.test(u))) { max += 15; earned += 15; }
  if (sameAs.some((u) => /linkedin\.com/i.test(u))) { max += 10; earned += 10; }
  return max === 0 ? null : Math.round((earned / max) * 100);
}

export interface VisibilityParts { page: number | null; brand: number | null; crawler: number | null; llms: number | null }

/** The six categories, SEO and AEO as views over the tags, the five platforms, and the GEO score. */
export function scoreAll(checks: readonly Check[], parts: VisibilityParts): Scores {
  const cats = {} as Record<Category, number | null>;
  for (const k of Object.keys(CATEGORY_WEIGHT) as Category[]) cats[k] = scoreOf(checks.filter((c) => c.category === k));
  // The first category is the skill's AI Visibility score, from the four measured numbers.
  const vis = blend(parts as unknown as Record<string, number | null>, AI_VISIBILITY_WEIGHTS);
  cats.citability = vis;
  const inputs = { ...cats, crawler: parts.crawler };
  const platforms = { googleAio: blend(inputs, PLATFORM_WEIGHTS.googleAio), chatgpt: blend(inputs, PLATFORM_WEIGHTS.chatgpt), perplexity: blend(inputs, PLATFORM_WEIGHTS.perplexity), gemini: blend(inputs, PLATFORM_WEIGHTS.gemini), copilot: blend(inputs, PLATFORM_WEIGHTS.copilot) };
  const known = Object.values(platforms).filter((v): v is number => v !== null);
  cats.platform = known.length ? Math.round(known.reduce((a, b) => a + b, 0) / known.length) : null;
  const view = (tag: Tag) => scoreOf(checks.filter((c) => c.tags.includes(tag)));
  return { geo: blend(cats, CATEGORY_WEIGHT), seo: view("seo"), aeo: view("aeo"), categories: cats, platforms };
}

const tierOf = (c: Check): Tier => (c.status === "fail" && c.impact >= 5 ? "critical" : c.impact >= 4 ? "high" : c.impact >= 3 ? "medium" : "low");
const TIER_ORDER: Record<Tier, number> = { critical: 0, high: 1, medium: 2, low: 3 };

/** The plan: every failed or warned check, ranked by impact x (6 - effort), grouped in tiers, with quick wins flagged (effort 2 or less, impact 3 or more). */
export function buildActions(checks: readonly Check[]): Action[] {
  return checks.filter((c) => c.status === "fail" || c.status === "warn").map((c): Action => ({
    id: `act-${c.id}`, tier: c.status === "warn" && tierOf(c) === "critical" ? "high" : tierOf(c), title: c.label, why: c.detail, fix: c.fix, impact: c.impact, effort: c.effort, tags: c.tags, checkId: c.id,
    quickWin: c.effort <= 2 && c.impact >= 3, priority: c.impact * (6 - c.effort) * (c.status === "fail" ? 1 : 0.6),
  })).sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || b.priority - a.priority);
}

/** A written summary from the findings alone (no model), so a scan always has one. */
export function summarise(host: string, s: Scores, actions: readonly Action[]): { summary: string; topOpportunities: string[] } {
  const g = s.geo;
  const wins = actions.filter((a) => a.quickWin).slice(0, 5);
  const top = (wins.length ? wins : actions).slice(0, 5).map((a) => `${a.title}: ${a.fix}`);
  const level = g === null ? "could not be scored" : g >= 75 ? "is in good shape for search and AI answers" : g >= 60 ? "is fairly ready, with clear gaps" : g >= 40 ? "has real gaps that hold it back" : "is largely invisible to search and AI answers";
  const crit = actions.filter((a) => a.tier === "critical").length;
  return {
    summary: `${host} ${level}.${g !== null ? ` Its AI-search readiness score is ${g} out of 100.` : ""}${crit ? ` ${crit} critical issue${crit > 1 ? "s" : ""} should be fixed first.` : ""} This is a measure of readiness, not a promise of ranking or citations.`,
    topOpportunities: top,
  };
}
