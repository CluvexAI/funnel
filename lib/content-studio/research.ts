// Content Studio — Perplexity research pipeline (plan §7). Weekly per client (plus
// on-demand): one prompt per research lens (audience questions, trending topics,
// competitor angles, local/seasonal hooks), structured JSON output validated per idea,
// dedupe against recent ideas/published posts, scoring, citations preserved for owner
// verification, and a per-client monthly spend cap. Deterministic builtin fallback keeps
// the Ideas Inbox working without a PERPLEXITY_API_KEY.

import { mutateCsDb, findIdea, listIdeas, uid, findSettings, defaultSettings, claimIdempotency } from "./store";
import { pushAudit } from "./audit";
import { generateStructured, extractJson, type LlmProvider } from "./llm";
import type { BrandProfile, ContentIdea, CsDb, CsSettings, Platform, ResearchRun } from "./types";

export const RESEARCH_PROMPT_VERSION = "cs-research-v1";

export type ResearchLens = "audience_questions" | "trending_topics" | "competitor_angles" | "local_seasonal";

export const RESEARCH_LENSES: ResearchLens[] = [
  "audience_questions",
  "trending_topics",
  "competitor_angles",
  "local_seasonal",
];

const LENS_QUESTION: Record<ResearchLens, string> = {
  audience_questions:
    "the specific questions people in this niche and market are asking RIGHT NOW (searches, forums, social comments)",
  trending_topics: "what is gaining attention in this niche THIS WEEK",
  competitor_angles: "what similar businesses are posting and what is getting engagement",
  local_seasonal: "local events, holidays, seasonal hooks and local news this business can ride on",
};

/** Rough per-call cost by model family so the monthly cap is meaningful (plan §7). */
const COST_PER_CALL_USD: Record<string, number> = {
  sonar: 0.006,
  "sonar-pro": 0.018,
  "sonar-reasoning": 0.012,
  default: 0.008,
};

export interface ResearchIdeaShape {
  topic: string;
  audience_question: string;
  why_now: string;
  suggested_angle: string;
  best_platforms: Platform[];
  format_suggestion: string;
  source_urls: string[];
}

const VALID_FORMATS = ["image", "video", "reel", "carousel", "text", "offer", "event"];

/** Plan §7 "reject or retry malformed responses" — validate, drop the bad rows only. */
export function validateIdea(raw: unknown): ResearchIdeaShape | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const topic = typeof r.topic === "string" ? r.topic.trim() : "";
  if (!topic || topic.length > 300) return null;
  const str = (v: unknown): string => (typeof v === "string" ? v.trim().slice(0, 600) : "");
  const urls = Array.isArray(r.source_urls)
    ? (r.source_urls as unknown[]).filter((u): u is string => typeof u === "string" && /^https?:\/\//i.test(u)).slice(0, 5)
    : [];
  const platforms = Array.isArray(r.best_platforms)
    ? (r.best_platforms as unknown[])
        .map((p) => String(p).toLowerCase())
        .map((p): Platform | null =>
          p.startsWith("fb") || p.startsWith("face") ? "facebook" : p.startsWith("ig") || p.startsWith("insta") ? "instagram" : p.startsWith("gbp") || p.startsWith("google") ? "gbp" : p.startsWith("li") ? "linkedin" : null,
        )
        .filter((p): p is Platform => p != null)
    : [];
  return {
    topic,
    audience_question: str(r.audience_question),
    why_now: str(r.why_now),
    suggested_angle: str(r.suggested_angle),
    best_platforms: platforms.length > 0 ? Array.from(new Set(platforms)) : ["facebook", "instagram", "gbp"],
    format_suggestion: VALID_FORMATS.includes(String(r.format_suggestion)) ? String(r.format_suggestion) : "image",
    source_urls: urls,
  };
}

// ─── Dedupe + scoring (plan §7 post-processing) ─────────────────────────────

const STOPWORDS = new Set(["the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with", "is", "are", "your", "you", "how", "why", "what", "when", "this", "that", "it", "its", "can", "do", "does", "best", "vs"]);

export function tokenize(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length > 2 && !STOPWORDS.has(t)),
  );
}

export function similarity(a: string, b: string): number {
  const ta = tokenize(a);
  const tb = tokenize(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / Math.min(ta.size, tb.size);
}

/** Drop ideas too close to the last N weeks of ideas or published posts (plan §7). */
export function dedupeIdeas(
  candidates: ResearchIdeaShape[],
  history: { topic: string; caption?: string }[],
  threshold = 0.55,
): ResearchIdeaShape[] {
  const kept: ResearchIdeaShape[] = [];
  const seenTexts = history.map((h) => `${h.topic} ${h.caption ?? ""}`);
  for (const idea of candidates) {
    const dup = seenTexts.some((s) => similarity(`${idea.topic} ${idea.audience_question}`, s) >= threshold);
    if (dup) continue;
    const intra = kept.some((k) => similarity(k.topic, idea.topic) >= threshold);
    if (intra) continue;
    kept.push(idea);
    seenTexts.push(`${idea.topic} ${idea.audience_question}`);
  }
  return kept;
}

const RECENCY_WORDS = ["this week", "trending", "this month", "now", "just", "holidays", "holiday", "launch", "season", "week"];

export function scoreIdea(idea: ResearchIdeaShape, brand: BrandProfile, learnings: string[]): number {
  let score = 45;
  if (idea.audience_question) score += 15;
  if (idea.source_urls.length > 0) score += 10;
  const why = idea.why_now.toLowerCase();
  if (RECENCY_WORDS.some((w) => why.includes(w))) score += 10;
  const brandText = `${brand.industry} ${brand.audience} ${brand.voice}`.toLowerCase();
  const ideaText = `${idea.topic} ${idea.suggested_angle}`.toLowerCase();
  let overlap = 0;
  for (const t of tokenize(brandText)) if (ideaText.includes(t)) overlap++;
  score += Math.min(15, overlap * 3);
  const learnText = learnings.join(" ").toLowerCase();
  if (learnText && tokenize(learnText).size > 0) {
    for (const t of tokenize(learnText)) {
      if (ideaText.includes(t)) {
        score += 10;
        break;
      }
    }
  }
  return Math.max(0, Math.min(100, score));
}

// ─── Perplexity calls ───────────────────────────────────────────────────────

export interface ResearchInputs {
  brand: BrandProfile;
  settings: CsSettings;
  /** Learnings from the analytics loop — fed into prompts (plan §11). */
  learnings: string[];
  competitors: string[];
  /** Recent topics/captions for dedupe. */
  history: { topic: string; caption?: string }[];
  now: number;
}

function lensPrompt(lens: ResearchLens, inputs: ResearchInputs): string {
  const { brand, settings, learnings, competitors } = inputs;
  const lines = [
    `Business: ${brand.industry || "local business"}${brand.audience ? ` serving ${brand.audience}` : ""}.`,
    `Market/locale: ${settings.timezone}. Voice: ${brand.voice || "friendly, practical"}.`,
    `Find 4 concrete content topics around: ${LENS_QUESTION[lens]}.`,
  ];
  if (competitors.length > 0) lines.push(`Competitor or niche handles to consider: ${competitors.join(", ")}.`);
  if (learnings.length > 0) lines.push(`What has worked before: ${learnings.slice(0, 5).join(" | ")}`);
  lines.push("Make every topic specific and question-driven, not generic industry filler.");
  return lines.join("\n");
}

const SCHEMA_HINT =
  '[{"topic": string, "audience_question": string, "why_now": string, "suggested_angle": string, "best_platforms": ["facebook"|"instagram"|"gbp"|"linkedin"], "format_suggestion": "image"|"video"|"reel"|"carousel"|"text"|"offer"|"event", "source_urls": [string]}]';

async function perplexityLens(lens: ResearchLens, inputs: ResearchInputs, apiKey: string): Promise<{ raw: string; ideas: ResearchIdeaShape[] }> {
  const res = await fetch("https://api.perplexity.ai/chat/completions", {
    method: "POST",
    signal: AbortSignal.timeout(45_000),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: inputs.settings.perplexityModel || "sonar",
      messages: [
        {
          role: "system",
          content:
            "You are a local-business content researcher. Answer with recent, verifiable findings and always cite source URLs. Respond with a JSON array only.",
        },
        { role: "user", content: `${lensPrompt(lens, inputs)}\n\nRespond with a JSON array matching: ${SCHEMA_HINT}` },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Perplexity HTTP ${res.status}`);
  const body = (await res.json()) as { choices?: { message?: { content?: string } }[]; citations?: string[] };
  const raw = body.choices?.[0]?.message?.content ?? "";
  const parsed = extractJson(raw);
  const rows = Array.isArray(parsed) ? parsed : [];
  const ideas = rows.map(validateIdea).filter((i): i is ResearchIdeaShape => i != null);
  // Attach platform citations when the response carries them separately.
  const citations = Array.isArray(body.citations) ? body.citations : [];
  for (const idea of ideas) {
    if (idea.source_urls.length === 0 && citations.length > 0) idea.source_urls = citations.slice(0, 2);
  }
  return { raw, ideas };
}

// ─── Builtin deterministic fallback ─────────────────────────────────────────

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedFrom(portalId: string, lens: string, now: number): number {
  const week = Math.floor(now / (7 * 24 * 3600 * 1000));
  let h = 0;
  const s = `${portalId}|${lens}|${week}`;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return h >>> 0;
}

const HOLIDAY_HOOKS = [
  { window: "january", hook: "New Year goal-setting" },
  { window: "february", hook: "Valentine's Day" },
  { window: "march", hook: "spring refresh" },
  { window: "may", hook: "Mother's Day" },
  { window: "june", hook: "start of summer" },
  { window: "july", hook: "midsummer deals" },
  { window: "september", hook: "back-to-routine season" },
  { window: "october", hook: "Halloween and autumn" },
  { window: "november", hook: "Black Friday shopping" },
  { month: 11, window: "december", hook: "holiday gifting" },
];

const BUILTIN_TEMPLATES: Record<ResearchLens, string[]> = {
  audience_questions: [
    "How do I choose the right {niche} service near me?",
    "What does {niche} actually cost in {market}?",
    "How long does {niche} take from start to finish?",
    "What should I ask before hiring a {niche} provider?",
    "What are the most common {niche} mistakes to avoid?",
  ],
  trending_topics: [
    "The {niche} trend everyone in {market} is talking about this week",
    "Why customers are switching to {niche} providers who explain pricing upfront",
    "Behind the scenes: how a {niche} project really runs day to day",
    "The one {niche} upgrade that makes the biggest difference",
  ],
  competitor_angles: [
    "What top {niche} businesses post that actually gets saved and shared",
    "Before/after: the proof format competitors use to win trust",
    "Answering the #1 question competitors leave unanswered",
    "Price transparency posts that outperform polished ads",
  ],
  local_seasonal: [
    "{hook}: a limited {niche} offer for {market}",
    "{hook}: what locals in {market} should book early",
    "Local spotlight: why {market} customers love {niche} right now",
    "{hook}: a quick checklist for {market}",
  ],
};

function builtinLens(lens: ResearchLens, inputs: ResearchInputs): ResearchIdeaShape[] {
  const rnd = mulberry32(seedFrom(inputs.brand.portalId, lens, inputs.now));
  const niche = inputs.brand.industry || inputs.brand.audience.split(" ")[0] || "local business";
  const market = inputs.settings.timezone.split("/").pop()?.replace(/_/g, " ") || "your area";
  const monthName = new Date(inputs.now).toLocaleString("en-US", { month: "long" }).toLowerCase();
  const hook = HOLIDAY_HOOKS.find((h) => h.window === monthName)?.hook || "this month's";
  const templates = BUILTIN_TEMPLATES[lens];
  const picks = [...templates].sort(() => rnd() - 0.5).slice(0, 4);
  return picks.map((t, idx) => {
    const topic = t.replace(/\{niche\}/g, niche).replace(/\{market\}/g, market).replace(/\{hook\}/g, hook);
    return {
      topic,
      audience_question: lens === "audience_questions" ? topic.replace(/^The /, "").replace(/\?*$/, "?") : `What do ${market} customers want to know about ${niche}?`,
      why_now: lens === "local_seasonal" ? `${hook} is coming up — seasonal relevance for ${market}.` : "Ongoing demand in this niche this week.",
      suggested_angle: ["practical checklist", "myth vs reality", "quick story with a lesson", "numbered tips"][idx % 4],
      best_platforms: lens === "local_seasonal" ? (["gbp", "facebook"] as Platform[]) : (["facebook", "instagram"] as Platform[]),
      format_suggestion: (["image", "carousel", "reel", "text"] as const)[idx % 4],
      source_urls: [],
    };
  });
}

// ─── Orchestration ──────────────────────────────────────────────────────────

export interface RunResearchResult {
  ok: boolean;
  run: ResearchRun | null;
  ideas: ContentIdea[];
  provider: LlmProvider | "perplexity";
  error?: string;
}

export function monthStamp(now: number): string {
  const d = new Date(now);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Run all four lenses, validate, dedupe, score, persist (plan §7). */
export async function runResearch(
  portalId: string,
  opts: { competitors?: string[]; now?: number } = {},
): Promise<RunResearchResult> {
  const now = opts.now ?? Date.now();
  const dbSnapshot = {
    brand: getBrand(portalId),
    settings: getSettings(portalId),
  };
  const brand = dbSnapshot.brand;
  const settings = dbSnapshot.settings;

  // Monthly spend cap (plan §7 "cap spend per client per month").
  const month = monthStamp(now);
  if (settings.researchSpendMonth !== month) {
    settings.researchSpendUsd = 0;
    settings.researchSpendMonth = month;
  }
  if (settings.researchSpendUsd >= settings.researchBudgetUsd) {
    return {
      ok: false,
      run: null,
      ideas: [],
      provider: "builtin",
      error: `Monthly research budget of $${settings.researchBudgetUsd} is exhausted.`,
    };
  }

  const learnings = brand.learnings.map((l) => l.text);
  const history = recentHistory(portalId, 8);
  const inputs: ResearchInputs = {
    brand,
    settings,
    learnings,
    competitors: opts.competitors ?? [],
    history,
    now,
  };

  const apiKey = process.env.PERPLEXITY_API_KEY?.trim();
  const allIdeas: ResearchIdeaShape[] = [];
  const citations: string[] = [];
  let rawAggregate: Record<string, unknown> = {};
  let provider: LlmProvider | "perplexity" = apiKey ? "perplexity" : "builtin";

  for (const lens of RESEARCH_LENSES) {
    let lensIdeas: ResearchIdeaShape[] = [];
    let lensRaw = "";
    if (apiKey) {
      try {
        const res = await perplexityLens(lens, inputs, apiKey);
        lensIdeas = res.ideas;
        lensRaw = res.raw;
      } catch {
        lensIdeas = [];
      }
    }
    if (lensIdeas.length === 0) {
      lensIdeas = builtinLens(lens, inputs);
      if (apiKey) provider = "builtin";
      else provider = "builtin";
    }
    for (const idea of lensIdeas) for (const u of idea.source_urls) if (!citations.includes(u)) citations.push(u);
    rawAggregate[lens] = lensRaw || lensIdeas;
    allIdeas.push(...lensIdeas);
  }

  const deduped = dedupeIdeas(allIdeas, history);
  const scored = deduped
    .map((idea) => ({ idea, score: scoreIdea(idea, brand, learnings) }))
    .sort((a, b) => b.score - a.score);

  const costUsd = apiKey ? (COST_PER_CALL_USD[settings.perplexityModel] ?? COST_PER_CALL_USD.default) * RESEARCH_LENSES.length : 0;

  let run!: ResearchRun;
  const createdIdeas: ContentIdea[] = [];
  mutateCsDb((db) => {
    // Idempotency: one research run per hour per portal (double-click safe).
    const key = `research:${portalId}:${Math.floor(now / 3600000)}`;
    if (!claimIdempotency(db, key)) {
      run = db.researchRuns.filter((r) => r.portalId === portalId).slice(-1)[0];
      return;
    }
    run = {
      id: uid("res"),
      portalId,
      promptVersion: RESEARCH_PROMPT_VERSION,
      model: apiKey ? settings.perplexityModel : "builtin",
      source: apiKey ? "perplexity" : "builtin",
      raw: rawAggregate,
      citations,
      ideaIds: [],
      costUsd,
      createdAt: now,
    };
    db.researchRuns.push(run);
    for (const { idea, score } of scored) {
      const row: ContentIdea = {
        id: uid("idea"),
        researchRunId: run.id,
        portalId,
        lens: guessLens(idea, rawAggregate),
        topic: idea.topic,
        audienceQuestion: idea.audience_question,
        whyNow: idea.why_now,
        angle: idea.suggested_angle,
        sourceUrls: idea.source_urls,
        bestPlatforms: idea.best_platforms,
        formatSuggestion: idea.format_suggestion,
        score,
        status: "new",
        createdAt: now,
      };
      db.ideas.push(row);
      createdIdeas.push(row);
      run.ideaIds.push(row.id);
    }
    const s = db.settings.find((x) => x.portalId === portalId);
    if (s) {
      s.researchSpendUsd = (s.researchSpendMonth === month ? s.researchSpendUsd : 0) + costUsd;
      s.researchSpendMonth = month;
      s.updatedAt = now;
    }
    pushAudit(db, {
      portalId,
      actor: "system:research",
      actorType: "system",
      action: "research.run",
      entity: run.id,
      after: { ideas: run.ideaIds.length, source: run.source, citations: citations.length },
      now,
    });
  });

  return { ok: true, run, ideas: createdIdeas, provider };
}

function guessLens(idea: ResearchIdeaShape, aggregate: Record<string, unknown>): string {
  for (const lens of RESEARCH_LENSES) {
    const raw = aggregate[lens];
    const text = typeof raw === "string" ? raw : JSON.stringify(raw ?? []);
    if (text.includes(idea.topic)) return lens;
  }
  return "audience_questions";
}

/** Ideas + published captions from the last `weeks` weeks, for dedupe (plan §7). */
export function recentHistory(portalId: string, weeks: number): { topic: string; caption?: string }[] {
  const cutoff = Date.now() - weeks * 7 * 24 * 3600 * 1000;
  return mutateCsDb((db) => {
    const ideas = db.ideas.filter((i) => i.portalId === portalId && i.createdAt >= cutoff).map((i) => ({ topic: i.topic }));
    const captions = db.variants
      .filter((v) => v.portalId === portalId && v.publishedAt != null && v.publishedAt >= cutoff)
      .map((v) => ({ topic: "", caption: v.caption.slice(0, 200) }));
    return [...ideas, ...captions];
  });
}

function getBrand(portalId: string): BrandProfile {
  return mutateCsDb((db) => {
    const existing = db.brandProfiles.find((b) => b.portalId === portalId);
    if (existing) return existing;
    const fresh: BrandProfile = {
      portalId,
      industry: "",
      audience: "",
      voice: "",
      bannedTopics: [],
      bannedClaims: [],
      hashtags: [],
      ctaDefaults: [],
      languages: ["en"],
      learnings: [],
      updatedAt: Date.now(),
    };
    db.brandProfiles.push(fresh);
    return fresh;
  });
}

function getSettings(portalId: string): CsSettings {
  return mutateCsDb((db) => {
    const existing = db.settings.find((s) => s.portalId === portalId);
    if (existing) return existing;
    const fresh = defaultSettings(portalId);
    db.settings.push(fresh);
    return fresh;
  });
}

/** Whether a weekly run is due for this client (plan §7 cadence). */
export function researchDue(db: CsDb, portalId: string, now = Date.now()): boolean {
  const settings = findSettings(db, portalId) ?? defaultSettings(portalId);
  const runs = db.researchRuns.filter((r) => r.portalId === portalId);
  const last = runs.length > 0 ? Math.max(...runs.map((r) => r.createdAt)) : 0;
  return now - last >= settings.researchCadenceDays * 24 * 3600 * 1000;
}

export { listIdeas, findIdea };
