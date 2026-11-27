// Short Video Reels: finding the moments worth cutting. The scoring rubric, the checks that run on whatever picked the moments (Claude, or the built-in rules when no model is available), and the
// selection of the final reels. Every cut point is snapped to a real word boundary of the transcript, so a model can never invent a time. Pure: no network, no storage.

import { snapEnd, snapStart, wordsBetween } from "./transcript";
import type { Candidate, Scores, Segment, Tam, Word } from "./shared";

export const WEIGHTS: Record<keyof Scores, number> = { hook: 0.25, goal: 0.2, audience: 0.2, standalone: 0.15, payoff: 0.1, share: 0.1 };
export const RUBRIC_TEXT: Record<keyof Scores, string> = {
  hook: "Hook strength in the first 3 seconds: a counter-intuitive claim, a question, a number or a conflict; no intro language.",
  goal: "Fit with the goal the user entered.",
  audience: "Audience relevance (TAM): how many people in the stated audience share this exact problem or curiosity. A qualitative judgement, not measured data.",
  standalone: "Standalone clarity: it makes sense with zero prior context.",
  payoff: "Payoff and retention: a clear takeaway, good pacing, no dead air.",
  share: "Shareability: quotable, actionable, contrarian or story-driven.",
};

const clamp = (n: unknown, lo = 0, hi = 100): number => { const v = Number(n); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : 0; };
export const viralityOf = (s: Scores): number => Math.round((Object.keys(WEIGHTS) as (keyof Scores)[]).reduce((a, k) => a + s[k] * WEIGHTS[k], 0));

export interface Ctx {
  words: readonly Word[];
  segments: readonly Segment[];
  duration: number;
  goal: string;
  audience: string;
  lengthSec: number;
  count: number;
  /** Time ranges the person does not want used. */
  blocked?: readonly [number, number][];
  /** Candidates this reel slot already used. */
  avoid?: ReadonlySet<string>;
}

// ─── Hard filters ───────────────────────────────────────────────────────────

const HOUSEKEEPING = /\b(as i (said|mentioned) (earlier|before|previously)|like i (said|mentioned)|sponsor(ed|ship)?|brought to you by|promo code|discount code|like and subscribe|subscribe to|link in (the )?(description|bio)|hit the bell|before we (get|start|begin))\b/i;

/** Why a stretch of speech cannot be a reel, or null. */
export function hardFilter(text: string, start: number, end: number, ctx: Pick<Ctx, "blocked" | "lengthSec">): string | null {
  if (HOUSEKEEPING.test(text)) return "housekeeping, a sponsor or a reference to something said earlier";
  if (Math.abs(end - start - ctx.lengthSec) > 3.05) return "outside the length window";
  for (const [a, b] of ctx.blocked ?? []) if (start < b && end > a) return "inside a time range you blocked";
  return null;
}

const textOf = (words: readonly Word[]) => words.map((w) => w.w).join(" ");

// ─── Candidates from a model's answer ───────────────────────────────────────

const clip = (v: unknown, n: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
const TAMS: readonly Tam[] = ["low", "medium", "high"];

/**
 * A model's moments made safe. Start and end snap to a real word boundary; a length that is off the target is moved to the word nearest the target length; anything that still breaks a hard filter is
 * dropped. The model's scores are kept (clamped), the weighted total is ours.
 */
export function validateMoments(raw: unknown, ctx: Ctx, newId: () => string, projectId: string): Candidate[] {
  const list = Array.isArray((raw as { moments?: unknown })?.moments) ? (raw as { moments: unknown[] }).moments : Array.isArray(raw) ? (raw as unknown[]) : [];
  const out: Candidate[] = [];
  for (const m of list.slice(0, ctx.count * 4)) {
    const o = (m ?? {}) as Record<string, unknown>;
    const s0 = Number(o.start), e0 = Number(o.end);
    if (!Number.isFinite(s0) || !Number.isFinite(e0) || e0 <= s0 || s0 < 0 || s0 > ctx.duration) continue;
    const start = snapStart(ctx.words, s0);
    let end = snapEnd(ctx.words, Math.min(e0, ctx.duration));
    if (Math.abs(end - start - ctx.lengthSec) > 3) end = snapEnd(ctx.words, start + ctx.lengthSec);
    if (end <= start) continue;
    const inside = wordsBetween(ctx.words, start, end);
    if (inside.length < 15) continue;
    if (hardFilter(textOf(inside), start, end, ctx)) continue;
    const sc = (o.scores ?? {}) as Record<string, unknown>;
    const scores: Scores = { hook: clamp(sc.hook), goal: clamp(sc.goal), audience: clamp(sc.audience), standalone: clamp(sc.standalone), payoff: clamp(sc.payoff), share: clamp(sc.share) };
    out.push({
      id: newId(), projectId, start: Math.round(start * 1000) / 1000, end: Math.round(end * 1000) / 1000, title: clip(o.title, 80) || "Untitled moment", summary: clip(o.summary, 220), hook: clip(o.hook, 140),
      scores, virality: viralityOf(scores), goalMatch: scores.goal, tam: TAMS.includes(o.tam as Tam) ? (o.tam as Tam) : scores.audience >= 70 ? "high" : scores.audience >= 45 ? "medium" : "low",
      rank: 0, selected: false, engine: "model",
    });
  }
  return out;
}

// ─── Candidates from the built-in rules ─────────────────────────────────────

const STOP = new Set("a an the and or but if of to in on at for with from by is are was were be been it its this that these those i you he she we they me my your our their as so do does did not no yes can will just very more most also about into than then there here what which who how why when where have has had".split(" "));
const tokens = (s: string): string[] => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((t) => t.length > 2 && !STOP.has(t));
const overlapRatio = (need: Set<string>, have: Set<string>): number => (need.size ? [...need].filter((t) => have.has(t)).length / need.size : 0);
const INTRO = /^(hi|hello|hey|welcome|good (morning|evening)|today|in this video|so (today|in)|my name)/i;
const CONTRAST = /\b(never|stop|wrong|mistake|myth|secret|truth|actually|nobody|worst|biggest|only|why|fail|lie|hate|dead)\b/i;
const QUESTION = /^(why|how|what|when|did you|do you|are you|is it|can you|have you)\b/i;
const QUOTE = /\b(always|never|the (key|secret|truth|rule)|remember|here'?s the thing|that'?s why)\b/i;

function scoreWindow(words: readonly Word[], segments: readonly Segment[], start: number, end: number, goalT: Set<string>, audT: Set<string>): Scores {
  const text = textOf(words);
  const first = textOf(wordsBetween(words, start, start + 3));
  let hook = 40;
  if (/\?/.test(first) || QUESTION.test(first)) hook += 20;
  if (/\d/.test(first)) hook += 15;
  if (CONTRAST.test(first)) hook += 15;
  hook += INTRO.test(first) ? -25 : 10;
  const winT = new Set(tokens(text));
  const goal = Math.round(25 + 75 * Math.min(1, overlapRatio(goalT, winT) * 2.2));
  const audience = Math.round(25 + 75 * Math.min(1, overlapRatio(audT, winT) * 2.2));
  const seg = segments.find((s) => Math.abs(s.start - start) < 0.8);
  let standalone = 50 + (seg ? 25 : 0) + (/^(and|but|so|because|also|which|then|or)\b/i.test(first) ? -15 : 15);
  const last = words[words.length - 1]?.w ?? "";
  const endsSentence = /[.!?]["')]?$/.test(last) || segments.some((s) => Math.abs(s.end - end) < 0.8);
  let payoff = 50 + (endsSentence ? 25 : 0) + (/\b(so|that'?s why|the key|the lesson|remember|in short)\b/i.test(textOf(words.slice(-25))) ? 15 : 0);
  let gaps = 0;
  for (let i = 1; i < words.length; i++) if (words[i].start - words[i - 1].end > 1.5) gaps++;
  payoff -= Math.min(30, gaps * 10);
  const sentences = Math.max(1, (text.match(/[.!?]+/g) ?? []).length);
  let share = 40 + (words.length / sentences <= 16 ? 20 : 0) + (QUOTE.test(text) ? 20 : 0) + (CONTRAST.test(text) ? 10 : 0);
  standalone = clamp(standalone); payoff = clamp(payoff); share = clamp(share);
  return { hook: clamp(hook), goal: clamp(goal), audience: clamp(audience), standalone, payoff, share };
}

/** The built-in finder: slides a window of the reel length over the speech, scores each with the same rubric from simple signals, and keeps the best non-overlapping ones. Used when no model is available. */
export function rulesMoments(ctx: Ctx, newId: () => string, projectId: string): Candidate[] {
  const goalT = new Set(tokens(ctx.goal)), audT = new Set(tokens(ctx.audience));
  const starts = ctx.segments.length ? ctx.segments.map((s) => s.start) : ctx.words.filter((_, i) => i % 12 === 0).map((w) => w.start);
  const scored: Candidate[] = [];
  for (const s0 of starts) {
    if (s0 + ctx.lengthSec - 3 > ctx.duration) continue;
    const start = snapStart(ctx.words, s0);
    const end = snapEnd(ctx.words, start + ctx.lengthSec);
    const inside = wordsBetween(ctx.words, start, end);
    if (inside.length < 15) continue;
    if (hardFilter(textOf(inside), start, end, ctx)) continue;
    const scores = scoreWindow(inside, ctx.segments, start, end, goalT, audT);
    const firstSeg = ctx.segments.find((x) => x.start >= start - 0.5) ?? null;
    const hookLine = (firstSeg?.text ?? textOf(inside.slice(0, 12))).slice(0, 140);
    scored.push({
      id: newId(), projectId, start: Math.round(start * 1000) / 1000, end: Math.round(end * 1000) / 1000, title: hookLine.split(/[.!?]/)[0].slice(0, 70) || "Moment", summary: textOf(inside.slice(0, 30)).slice(0, 200),
      hook: hookLine, scores, virality: viralityOf(scores), goalMatch: scores.goal, tam: scores.audience >= 70 ? "high" : scores.audience >= 45 ? "medium" : "low", rank: 0, selected: false, engine: "rules",
    });
  }
  // Best first, no two overlapping, up to twice as many as will be used.
  scored.sort((a, b) => b.virality - a.virality);
  const kept: Candidate[] = [];
  for (const c of scored) { if (kept.length >= ctx.count * 2) break; if (!kept.some((k) => c.start < k.end + 1 && c.end > k.start - 1)) kept.push(c); }
  return kept;
}

// ─── Choosing the reels ─────────────────────────────────────────────────────

const topicWords = (c: Candidate) => new Set(tokens(`${c.title} ${c.summary}`));
const jaccard = (a: Set<string>, b: Set<string>): number => { const i = [...a].filter((x) => b.has(x)).length; const u = new Set([...a, ...b]).size; return u ? i / u : 0; };

/**
 * The reels to make: the best by weighted score, no overlaps, spread across the video (one in each part before a second in any), at most one near-duplicate topic, length within 3 seconds of the target.
 * Candidates the slot already used (`avoid`) are skipped.
 */
export function selectReels(cands: readonly Candidate[], ctx: Pick<Ctx, "count" | "lengthSec" | "duration" | "avoid">): Candidate[] {
  const pool = cands.filter((c) => !ctx.avoid?.has(c.id) && Math.abs(c.end - c.start - ctx.lengthSec) <= 3.05).sort((a, b) => b.virality - a.virality);
  const picked: Candidate[] = [];
  const ok = (c: Candidate) => !picked.some((p) => c.start < p.end + 1 && c.end > p.start - 1) && !picked.some((p) => jaccard(topicWords(c), topicWords(p)) >= 0.6);
  const zone = (c: Candidate) => Math.min(ctx.count - 1, Math.floor(((c.start + c.end) / 2 / Math.max(ctx.duration, 1)) * ctx.count));
  const usedZones = new Set<number>();
  for (const c of pool) { if (picked.length >= ctx.count) break; if (usedZones.has(zone(c)) || !ok(c)) continue; picked.push(c); usedZones.add(zone(c)); }
  for (const c of pool) { if (picked.length >= ctx.count) break; if (picked.includes(c) || !ok(c)) continue; picked.push(c); }
  picked.sort((a, b) => a.start - b.start);
  return picked;
}
