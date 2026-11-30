// Social Media AI: the pure rules of the "Social Media AI Employee": what a company, product and ideal customer profile (ICP) are allowed to contain, the voice card and the tone-match
// score, freshness of a trend, the opportunity score, the hard fails that block a draft, the hook types, the critic and rewrite loop, and the overperformance ratio.
// No storage, no network, no model: everything here is checked by tests. The employee's pipeline (lib/social-ai/ai.ts) calls these between its model steps.
//
// Honest framing: nothing here promises a post will go viral. The score is called "predicted engagement potential" and carries a confidence label.

import { isPlatform, type PlatformKey } from "@/lib/social/shared";

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown, max: number, each: number): string[] => (Array.isArray(v) ? v : typeof v === "string" ? v.split(/\n|;/) : []).map((x) => text(x, each)).filter(Boolean).slice(0, max);

// ─── Company, product, ICP ──────────────────────────────────────────────────

export const LIMITS_AI = { name: 100, company: 100, description: 5000, features: 5000, benefits: 5000, industry: 200, location: 200, jobTitle: 200, companySize: 200, painPoints: 500, other: 500, icps: 12 } as const;

export interface CompanyProfile { brandId: string; productName: string; companyName: string; companyDescription: string; websiteUrl: string; language: string; updatedAt: number }
export interface ProductDetails { brandId: string; description: string; features: string; benefits: string; updatedAt: number }

type Cleaned<T> = { ok: true; value: T } | { ok: false; error: string };
const web = (v: unknown): string => { const s = text(v, 500); try { const u = new URL(s); return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password ? u.toString() : ""; } catch { return ""; } };

export function cleanCompany(input: unknown): Cleaned<Omit<CompanyProfile, "brandId" | "updatedAt">> {
  const c = (input ?? {}) as Record<string, unknown>;
  const productName = text(c.productName, LIMITS_AI.name), companyName = text(c.companyName, LIMITS_AI.company), companyDescription = text(c.companyDescription, LIMITS_AI.description);
  if (!productName) return { ok: false, error: "Enter the product or service name." };
  if (!companyName) return { ok: false, error: "Enter the company name." };
  if (!companyDescription) return { ok: false, error: "Describe the company. The more, the better: it helps the AI write tailored profiles and posts." };
  if (c.websiteUrl && !web(c.websiteUrl)) return { ok: false, error: "The website must be a web address starting with http:// or https://." };
  const language = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(String(c.language ?? "")) ? String(c.language) : "en";
  return { ok: true, value: { productName, companyName, companyDescription, websiteUrl: web(c.websiteUrl), language } };
}

export function cleanProduct(input: unknown): Cleaned<Omit<ProductDetails, "brandId" | "updatedAt">> {
  const p = (input ?? {}) as Record<string, unknown>;
  const description = text(p.description, LIMITS_AI.description);
  if (!description) return { ok: false, error: "Describe the product or service." };
  return { ok: true, value: { description, features: text(p.features, LIMITS_AI.features), benefits: text(p.benefits, LIMITS_AI.benefits) } };
}

export type IcpType = "b2b" | "b2c";
export interface Icp {
  id: string; brandId: string; type: IcpType; name: string; industry: string; location: string; jobTitle: string; companySize: string;
  /** B2C. */ ageRange: string; interests: string; buyingTriggers: string;
  painPoints: string; goals: string; objections: string; platforms: PlatformKey[]; language: string;
  source: "ai" | "manual"; primary: boolean; status: "active" | "archived"; createdAt: number;
}

/** An ICP as the form of the reference: Name, Industry, Location and Pain points always; Job title and Company size for B2B; Age range, Interests and Buying triggers are offered for B2C. */
export function cleanIcp(input: unknown, source: "ai" | "manual" = "manual"): Cleaned<Omit<Icp, "id" | "brandId" | "createdAt" | "primary" | "status">> {
  const i = (input ?? {}) as Record<string, unknown>;
  const type: IcpType = i.type === "b2c" ? "b2c" : "b2b";
  const name = text(i.name, LIMITS_AI.name), industry = text(i.industry, LIMITS_AI.industry), location = text(i.location, LIMITS_AI.location);
  const painPoints = Array.isArray(i.painPoints) ? list(i.painPoints, 8, 200).join("\n").slice(0, LIMITS_AI.painPoints) : text(i.painPoints, LIMITS_AI.painPoints);
  if (!name) return { ok: false, error: "Give the profile a name." };
  if (!industry) return { ok: false, error: "Enter the industry." };
  if (!location) return { ok: false, error: "Enter the location." };
  if (!painPoints) return { ok: false, error: "Enter at least one pain point: it is what the posts are built from." };
  const jobTitle = text(i.jobTitle, LIMITS_AI.jobTitle), companySize = text(i.companySize, LIMITS_AI.companySize);
  if (type === "b2b" && !jobTitle) return { ok: false, error: "Enter the job title of this customer (or choose Consumer)." };
  if (type === "b2b" && !companySize) return { ok: false, error: "Enter the company size (or choose Consumer)." };
  const flat = (v: unknown) => (Array.isArray(v) ? list(v, 8, 200).join("\n") : text(v, LIMITS_AI.other)).slice(0, LIMITS_AI.other);
  const platforms = (Array.isArray(i.platforms) ? i.platforms : []).filter(isPlatform).slice(0, 9) as PlatformKey[];
  const language = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(String(i.language ?? "")) ? String(i.language) : "en";
  return { ok: true, value: { type, name, industry, location, jobTitle, companySize, ageRange: text(i.ageRange, 100), interests: flat(i.interests), buyingTriggers: flat(i.buyingTriggers), painPoints, goals: flat(i.goals), objections: flat(i.objections), platforms, language, source } };
}

/** Is this ICP the same audience as one already saved? (same name, or same industry, location and first pain point) */
export const sameIcp = (a: Pick<Icp, "name" | "industry" | "location" | "painPoints">, b: Pick<Icp, "name" | "industry" | "location" | "painPoints">): boolean => {
  const n = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  return n(a.name) === n(b.name) || (n(a.industry) === n(b.industry) && n(a.location) === n(b.location) && n(a.painPoints.split("\n")[0]) === n(b.painPoints.split("\n")[0]));
};

// ─── Voice ──────────────────────────────────────────────────────────────────

export interface VoiceProfile {
  brandId: string; language: string; toneWords: string[]; formality: number; humour: number; pov: "we" | "I" | "you";
  avgSentenceLen: number; emojiRate: number; hashtagAvg: number; ctaStyle: string; always: string[]; never: string[]; phrases: string[]; anchors: string[];
  approvedAt: number | null; drift: { score: number; updatedAt: number } | null; updatedAt: number;
}

const EMOJI = /\p{Extended_Pictographic}/gu;

export interface Features { words: number; avgSentenceLen: number; emojiPer100: number; hashtags: number; exclaim: number }

/** What can be measured in a text: used to learn the voice from real posts and to compare a draft with it. */
export function voiceFeatures(t: string): Features {
  const clean = t.replace(/https?:\/\/\S+/g, " ").trim();
  const words = clean.split(/\s+/).filter(Boolean);
  const sentences = clean.split(/[.!?\n]+/).map((s) => s.trim()).filter((s) => s.split(/\s+/).length >= 1 && s.length > 0);
  const emoji = (clean.match(EMOJI) ?? []).length;
  return {
    words: words.length,
    avgSentenceLen: sentences.length ? Math.round((words.length / sentences.length) * 10) / 10 : 0,
    emojiPer100: words.length ? Math.round((emoji / words.length) * 1000) / 10 : 0,
    hashtags: (clean.match(/#[\p{L}\p{N}_]{2,}/gu) ?? []).length,
    exclaim: (clean.match(/!/g) ?? []).length,
  };
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** The measurable part of a voice card, from the brand's own posts. */
export function learnVoiceFromPosts(posts: readonly string[]): Pick<VoiceProfile, "avgSentenceLen" | "emojiRate" | "hashtagAvg" | "anchors"> {
  const clean = posts.map((p) => p.trim()).filter((p) => p.length >= 20).slice(0, 50);
  const f = clean.map(voiceFeatures);
  return {
    avgSentenceLen: Math.round(avg(f.map((x) => x.avgSentenceLen)) * 10) / 10, emojiRate: Math.round(avg(f.map((x) => x.emojiPer100)) * 10) / 10, hashtagAvg: Math.round(avg(f.map((x) => x.hashtags)) * 10) / 10,
    // the anchors a draft is written against: real posts of a typical length
    anchors: [...clean].sort((a, b) => Math.abs(a.length - 280) - Math.abs(b.length - 280)).slice(0, 5),
  };
}

export function cleanVoice(input: unknown): Cleaned<Omit<VoiceProfile, "brandId" | "approvedAt" | "drift" | "updatedAt">> {
  const v = (input ?? {}) as Record<string, unknown>;
  const num = (x: unknown, lo: number, hi: number, d: number) => { const n = Number(x); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  const pov = v.pov === "I" || v.pov === "you" ? v.pov : "we";
  return {
    ok: true,
    value: {
      language: /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(String(v.language ?? "")) ? String(v.language) : "en", toneWords: list(v.toneWords, 8, 40), formality: Math.round(num(v.formality, 1, 5, 3)), humour: Math.round(num(v.humour, 0, 5, 1)), pov,
      avgSentenceLen: num(v.avgSentenceLen, 0, 60, 0), emojiRate: num(v.emojiRate, 0, 50, 0), hashtagAvg: num(v.hashtagAvg, 0, 30, 0), ctaStyle: text(v.ctaStyle, 200),
      always: list(v.always, 20, 80), never: list(v.never, 30, 80), phrases: list(v.phrases, 12, 120), anchors: list(v.anchors, 5, 1500),
    },
  };
}

export interface ToneCheck { score: number; parts: { length: number; emoji: number; hashtags: number; never: number; phrases: number }; violations: string[] }

const closeness = (value: number, target: number, scale: number) => Math.max(0, 1 - Math.abs(value - target) / Math.max(scale, 0.0001));

/**
 * How well a text matches the voice card, 0 to 100: sentence length (30), emoji rate (20), hashtag count (15), none of the "never say" words (20), the signature phrases or "always say"
 * words (15). A text that uses a "never" word cannot score above 60. This is a measurement, not a judgement: the critic's model call judges the rest.
 */
export function toneScore(t: string, voice: Pick<VoiceProfile, "avgSentenceLen" | "emojiRate" | "hashtagAvg" | "always" | "never" | "phrases">): ToneCheck {
  const f = voiceFeatures(t);
  const lower = t.toLowerCase();
  const violations = voice.never.filter((w) => w && lower.includes(w.toLowerCase()));
  const wanted = [...voice.always, ...voice.phrases].filter(Boolean);
  const length = voice.avgSentenceLen > 0 ? closeness(f.avgSentenceLen, voice.avgSentenceLen, voice.avgSentenceLen) * 30 : 30;
  const emoji = closeness(f.emojiPer100, voice.emojiRate, Math.max(voice.emojiRate, 2)) * 20;
  const hashtags = closeness(f.hashtags, voice.hashtagAvg, Math.max(voice.hashtagAvg, 2)) * 15;
  const never = violations.length ? 0 : 20;
  const phrases = wanted.length ? (wanted.filter((w) => lower.includes(w.toLowerCase())).length / Math.min(wanted.length, 3)) * 15 : 15;
  let score = length + emoji + hashtags + never + Math.min(15, phrases);
  if (violations.length) score = Math.min(score, 60);
  return { score: Math.round(Math.max(0, Math.min(100, score))), parts: { length: Math.round(length), emoji: Math.round(emoji), hashtags: Math.round(hashtags), never, phrases: Math.round(Math.min(15, phrases)) }, violations };
}

/** The rolling tone score of recent drafts, and whether it has dropped enough to ask the user to refresh the examples. */
export function driftOf(scores: readonly number[], threshold = 65): { score: number; drifting: boolean } {
  const recent = scores.slice(-10);
  const score = Math.round(avg(recent));
  return { score, drifting: recent.length >= 5 && score < threshold };
}

// ─── Trends: freshness and honesty about live data ──────────────────────────

export type Freshness = "week" | "month" | "evergreen";
const DAY = 86_400_000;

/** A topic is "trending" only while it is recent: within 7 days, within 30 days, otherwise evergreen. A missing date is evergreen. */
export function freshnessOf(publishedAt: number | null, now: number): Freshness {
  if (publishedAt === null) return "evergreen";
  const age = now - publishedAt;
  return age <= 7 * DAY ? "week" : age <= 30 * DAY ? "month" : "evergreen";
}

/** Live trend data needs a research key. Without it the ideas are built-in suggestions and must never be called trending. */
export const liveTrendData = (env: NodeJS.ProcessEnv = process.env): boolean => !!(env.PERPLEXITY_API_KEY ?? "").trim();

export const FRESHNESS_LABEL: Record<Freshness, string> = { week: "This week", month: "This month", evergreen: "Evergreen" };

// ─── Opportunity score: "predicted engagement potential" ────────────────────

export interface Signals { painFit: number; momentum: number; hook: number; share: number; brandFit: number; saturation: number }
export interface Weights { painFit: number; momentum: number; hook: number; share: number; brandFit: number; saturation: number }
export const DEFAULT_WEIGHTS: Weights = { painFit: 30, momentum: 20, hook: 15, share: 15, brandFit: 10, saturation: 10 };

export interface Potential { potential: number; confidence: "low" | "medium" | "high"; breakdown: Signals }

const clamp = (n: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, n));

/**
 * The potential of an idea, 0 to 100: the weighted mean of pain fit, momentum, hook, shareability and brand fit, minus the saturation penalty. Momentum counts as 0 when there is no live
 * data. Confidence is low without live data, medium with it, high with live data and at least two sources.
 */
export function scoreOpportunity(s: Signals, weights: Weights = DEFAULT_WEIGHTS, live = true, sources = 0): Potential {
  const sig: Signals = { painFit: clamp(s.painFit), momentum: live ? clamp(s.momentum) : 0, hook: clamp(s.hook), share: clamp(s.share), brandFit: clamp(s.brandFit), saturation: clamp(s.saturation) };
  const pos = weights.painFit + weights.momentum + weights.hook + weights.share + weights.brandFit;
  const sum = weights.painFit * sig.painFit + weights.momentum * sig.momentum + weights.hook * sig.hook + weights.share * sig.share + weights.brandFit * sig.brandFit;
  const potential = Math.round(clamp((pos ? sum / pos : 0) - (weights.saturation / 100) * sig.saturation));
  return { potential, confidence: !live ? "low" : sources >= 2 ? "high" : "medium", breakdown: sig };
}

// ─── Hard fails: a draft with one of these is blocked, not just marked down ─

export interface HardFail { code: "invented_number" | "banned" | "engagement_bait" | "sensitive_trend" | "fake_proof" | "copied"; detail: string }

const BAIT = /\b(tag (\d+|a|two|three|your|someone|3) (friends?|people)|(like|share|follow)[^.!?\n]{0,25}(to win|and win)|comment[^.!?\n]{0,30}to win|share (this )?(post )?to (win|get)|giveaway[^.!?\n]{0,40}tag)\b/i;
const SENSITIVE = /\b(tragedy|earthquake|terror(ist|ism|ists)?|massacre|genocide|shooting|funeral|election results?|riot|war crimes?|death toll|covid cases|pandemic deaths?)\b/i;
const PROOF = /\b(our customers (say|love)|customers say|rated #?1|number one|award[- ]winning|as seen (on|in)|(\d[\d,]*\+?) (happy|satisfied) customers)\b/i;

const words = (s: string) => new Set(s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 2));
export function jaccard(a: string, b: string): number {
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return 0;
  let n = 0;
  for (const w of x) if (y.has(w)) n++;
  return n / (x.size + y.size - n);
}

/** Is this number in the text as a whole number (not as part of a longer one)? */
function wholeNumberIn(haystack: string, digits: string): boolean {
  const esc = digits.replace(/\./g, String.raw`\.`);
  return new RegExp(String.raw`(?<![\d.])` + esc + String.raw`(?![\d]|\.\d)`).test(haystack);
}

/** Numbers a post states as fact (percentages, money, years, counts above ten) that the company and product text does not contain. Small list numbers ("3 tips") are fine. */
export function inventedNumbers(post: string, facts: string): string[] {
  const known = facts.replace(/,/g, "");
  const found = post.replace(/,/g, "").match(/(?:₹|rs\.?|inr|\$)?\s?\d+(?:\.\d+)?\s?(?:%|percent|k\b|x\b|lakh|crore)?/gi) ?? [];
  const bad: string[] = [];
  for (const raw of found) {
    const token = raw.trim();
    const digits = token.replace(/[^\d.]/g, "");
    const n = Number(digits);
    const stated = /%|percent|₹|rs|inr|\$|lakh|crore|k$|x$/i.test(token) || n > 10;
    if (!stated || !digits) continue;
    // a whole number in the facts: "999" is not found inside "4999"
    if (!wholeNumberIn(known, digits)) bad.push(token);
  }
  return [...new Set(bad)];
}

export function hardFails(t: string, ctx: { facts: string; banned?: readonly string[]; competitors?: readonly string[] }): HardFail[] {
  const out: HardFail[] = [];
  const lower = t.toLowerCase();
  for (const n of inventedNumbers(t, ctx.facts)) out.push({ code: "invented_number", detail: `"${n}" is not in the company or product details.` });
  for (const b of ctx.banned ?? []) if (b.trim() && lower.includes(b.trim().toLowerCase())) out.push({ code: "banned", detail: `Uses "${b.trim()}", which is on the banned list.` });
  const bait = BAIT.exec(t);
  if (bait) out.push({ code: "engagement_bait", detail: `"${bait[0]}" is engagement bait that platforms penalise.` });
  const sens = SENSITIVE.exec(t);
  if (sens) out.push({ code: "sensitive_trend", detail: `Mentions "${sens[0]}": a sensitive topic to stay out of.` });
  const proof = PROOF.exec(t);
  if (proof && !ctx.facts.toLowerCase().includes(proof[0].toLowerCase())) out.push({ code: "fake_proof", detail: `"${proof[0]}" is proof the company has not provided.` });
  for (const c of ctx.competitors ?? []) if (c && jaccard(t, c) >= 0.6) { out.push({ code: "copied", detail: "Too close to another business's wording." }); break; }
  return out;
}

// ─── Hooks ──────────────────────────────────────────────────────────────────

export const HOOK_TYPES = ["curiosity", "contrarian", "myth", "list", "story", "before_after", "stop_doing", "question", "result"] as const;
export type HookType = (typeof HOOK_TYPES)[number];
export const HOOK_LABEL: Record<HookType, string> = { curiosity: "Curiosity gap", contrarian: "Contrarian take", myth: "Myth-busting", list: "Number / list", story: "Mini-story", before_after: "Before / after", stop_doing: "Stop doing X", question: "A question they ask", result: "Specific result" };

/** A guess at the hook type of a post from its first line, so results can be compared by hook. */
export function hookTypeOf(post: string): HookType {
  const first = post.trim().split(/\n/)[0].toLowerCase();
  if (/^(stop|don'?t|never|quit)\b/.test(first)) return "stop_doing";
  if (/\bmyth\b|\bwrong about\b|\bactually\b.*\bnot\b|\bnot true\b/.test(first)) return "myth";
  if (/\bbefore\b.*\bafter\b|\bfrom\b.*\bto\b/.test(first)) return "before_after";
  if (/^\d+\b|\b\d+ (ways|tips|things|reasons|mistakes|steps|signs)\b/.test(first)) return "list";
  if (/\?\s*$/.test(first) || /^(why|how|what|when|do you|did you|are you|is your)\b/.test(first)) return "question";
  if (/^(i|we|last (week|month|year)|when i|when we)\b/.test(first)) return "story";
  if (/\b(unpopular|hot take|overrated|nobody tells|no one tells)\b/.test(first)) return "contrarian";
  if (/\b\d+%|\bin \d+ (days|weeks|months)\b|₹\s?\d/.test(first)) return "result";
  return "curiosity";
}

// ─── Critic and rewrite loop ────────────────────────────────────────────────

export const RUBRIC_WEIGHTS = { hook: 25, specificity: 15, pull: 15, share: 15, tone: 20, platform: 10 } as const;
export type RubricKey = keyof typeof RUBRIC_WEIGHTS;
export type Rubric = Record<RubricKey, number>;
export interface Critique { rubric: Rubric; notes: string }

/** The critic's total, 0 to 100, from the rubric weights. A missing item counts as 0. */
export function rubricTotal(r: Partial<Rubric>): number {
  let sum = 0;
  for (const k of Object.keys(RUBRIC_WEIGHTS) as RubricKey[]) sum += (clamp(Number(r[k] ?? 0)) * RUBRIC_WEIGHTS[k]) / 100;
  return Math.round(sum);
}

export interface LoopResult { text: string; critique: Critique; total: number; loops: number; history: { text: string; total: number; notes: string }[]; blocked: HardFail[] }

/**
 * Critique, and rewrite while it is below the threshold, at most `maxLoops` times (3). The best version seen is kept, not necessarily the last. A version with a hard fail is blocked at the end,
 * whatever its score: the critic cannot talk it past the rules.
 */
export async function criticLoop(start: string, deps: {
  critique: (text: string, loop: number) => Promise<Critique>;
  rewrite: (text: string, notes: string, loop: number) => Promise<string>;
  hardFails: (text: string) => HardFail[];
  threshold?: number;
  maxLoops?: number;
}): Promise<LoopResult> {
  const threshold = deps.threshold ?? 70, maxLoops = Math.min(3, Math.max(0, deps.maxLoops ?? 3));
  const history: LoopResult["history"] = [];
  let current = start;
  let best: { text: string; critique: Critique; total: number } | null = null;
  let loops = 0;
  for (let i = 0; ; i++) {
    const c = await deps.critique(current, i);
    const total = rubricTotal(c.rubric);
    history.push({ text: current, total, notes: c.notes });
    // a version that breaks a hard rule never becomes "the best"
    if (deps.hardFails(current).length === 0 && (!best || total > best.total)) best = { text: current, critique: c, total };
    if (total >= threshold && deps.hardFails(current).length === 0) break;
    if (i >= maxLoops) break;
    current = await deps.rewrite(current, c.notes, i + 1);
    loops++;
  }
  const chosen = best ?? { text: current, critique: { rubric: { hook: 0, specificity: 0, pull: 0, share: 0, tone: 0, platform: 0 }, notes: history[history.length - 1]?.notes ?? "" }, total: 0 };
  return { text: chosen.text, critique: chosen.critique, total: chosen.total, loops, history, blocked: deps.hardFails(chosen.text) };
}

// ─── Measuring: overperformance against the account's own baseline ──────────

export const medianOf = (xs: readonly number[]): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** A post's result divided by the account's median for that kind of post: 1.0 is typical, 2.0 is twice as good. Null when there is no baseline yet. */
export const overperformance = (value: number, baseline: readonly number[]): number | null => {
  const m = medianOf(baseline);
  return m > 0 ? Math.round((value / m) * 100) / 100 : null;
};

export interface Scored { key: string; ratio: number }
export interface Learning { key: string; n: number; mean: number; verdict: "better" | "typical" | "worse" | "not enough data" }

/** Groups ratios by a key (hook type, format, ICP, hour) and says which beat the baseline. Fewer than 3 posts in a group is "not enough data", never a conclusion. */
export function learnings(rows: readonly Scored[], minPerGroup = 3): Learning[] {
  const by = new Map<string, number[]>();
  for (const r of rows) by.set(r.key, [...(by.get(r.key) ?? []), r.ratio]);
  return [...by.entries()].map(([key, rs]) => {
    const mean = Math.round(avg(rs) * 100) / 100;
    return { key, n: rs.length, mean, verdict: rs.length < minPerGroup ? ("not enough data" as const) : mean >= 1.25 ? ("better" as const) : mean <= 0.8 ? ("worse" as const) : ("typical" as const) };
  }).sort((a, b) => b.mean - a.mean);
}

/** Two hook types tried on similar posts: the winner is the one with the higher mean ratio, once each has at least `min` posts and the gap is at least 20%. */
export function experimentWinner(a: { hook: HookType; ratios: number[] }, b: { hook: HookType; ratios: number[] }, min = 3): HookType | null {
  if (a.ratios.length < min || b.ratios.length < min) return null;
  const ma = avg(a.ratios), mb = avg(b.ratios);
  if (Math.max(ma, mb) < Math.min(ma, mb) * 1.2) return null;
  return ma > mb ? a.hook : b.hook;
}

/** Spearman-style rank correlation between predicted potential and actual overperformance, once there are enough posts (30). Null before that. */
export function calibration(pairs: readonly { predicted: number; actual: number }[], min = 30): number | null {
  if (pairs.length < min) return null;
  const rank = (xs: number[]) => { const idx = xs.map((v, i) => [v, i] as const).sort((p, q) => p[0] - q[0]); const r = new Array<number>(xs.length); idx.forEach(([, i], k) => { r[i] = k + 1; }); return r; };
  const rp = rank(pairs.map((p) => p.predicted)), ra = rank(pairs.map((p) => p.actual));
  const n = pairs.length;
  const d2 = rp.reduce((s, v, i) => s + (v - ra[i]) ** 2, 0);
  return Math.round((1 - (6 * d2) / (n * (n * n - 1))) * 100) / 100;
}
