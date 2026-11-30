// Short Video Reels: the edit spec of one reel, the checks it must pass, and the fixes that can be applied without asking a model. The spec is plain data (trim, canvas, reframe, cuts, top-text, word captions,
// graphics, audio); the renderer (render.ts) turns it into pixels, so a model's wording can never do more than the spec allows. Pure: no network, no files.

import { wordsBetween, onBoundary } from "./transcript";
import { captionStyleOf, OUTPUT_FORMATS, formatOf, type OutputFormat, type ReelCopy, type Segment, type VerifyIssue, type Word } from "./shared";

export interface CapWord { w: string; start: number; end: number }
export interface CapChunk { words: CapWord[] }
export interface ReelEditSpec {
  /** The source video (a file in the uploads folder). */
  source: string;
  trim: { start: number; end: number };
  canvas: { w: number; h: number; fps: 30 };
  /** "center" fills the frame by cropping the middle; "blur-fit" keeps the whole picture over a blurred copy of itself. Face tracking is not part of this version. */
  reframe: { mode: "center" | "blur-fit"; zoomBeats: { at: number; scale: number; dur: number }[] };
  /** Stretches of dead air to remove, in SOURCE seconds. */
  cuts: { remove: [number, number] }[];
  toptext: { text: string; style: "bar-dark"; from: number; to: number };
  captions: { chunks: CapChunk[]; style: "word-highlight"; highlight: string; position: "lower-third"; /** The look (a CAPTION_STYLES id): "none" draws no captions. */ look?: string };
  graphics: { type: "stat-callout" | "lower-third"; at: number; dur: number; text: string }[];
  audio: { normalize: boolean };
  /** The length of the finished reel in seconds (trim minus the cuts). */
  length: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
export const TOPTEXT_MAX_WORDS = 8;
export const CAPTION_MAX_WORDS = 5;
export const CAPTION_MAX_CHARS = 36;
export const HIGHLIGHT = "#FFB4A6";

/** The first `n` words of a text, no stray punctuation at the end. */
export const firstWords = (s: string, n: number): string => s.replace(/\s+/g, " ").trim().split(" ").filter(Boolean).slice(0, n).join(" ").replace(/[,;:\-–]+$/, "");

// ─── Dead air ───────────────────────────────────────────────────────────────

/** Gaps of more than 1.2 s between words inside the reel, trimmed to 0.35 s on each side. At most 2 seconds are removed in all, the longest gaps first, so the reel keeps its length. */
export function deadAirCuts(words: readonly Word[], start: number, end: number, budget = 2): [number, number][] {
  const inside = wordsBetween(words, start, end);
  const gaps: [number, number][] = [];
  for (let i = 1; i < inside.length; i++) {
    const a = inside[i - 1].end, b = inside[i].start;
    if (b - a > 1.2) gaps.push([r2(a + 0.35), r2(b - 0.35)]);
  }
  gaps.sort((x, y) => y[1] - y[0] - (x[1] - x[0]));
  const out: [number, number][] = [];
  let used = 0;
  // A long pause is cut as far as the budget allows: it is shortened, never left whole.
  for (const g of gaps) { const take = Math.min(g[1] - g[0], budget - used); if (take < 0.3) continue; out.push([g[0], r2(g[0] + take)]); used += take; }
  return out.sort((a, b) => a[0] - b[0]);
}

// ─── Building the spec ──────────────────────────────────────────────────────

export interface BuildArgs {
  source: string;
  start: number;
  end: number;
  words: readonly Word[];
  copy: Pick<ReelCopy, "topText" | "hookText">;
  mode?: ReelEditSpec["reframe"]["mode"];
  maxChunkWords?: number;
  highlight?: string;
  /** The shape of the reel (default 9:16) and the caption look (default Classic Pop). */
  format?: OutputFormat;
  captionStyle?: string;
  zoom?: boolean;
  trimDeadAir?: boolean;
}

/** Groups caption words into phrases of 3 to 5 words that fit on two lines, breaking after punctuation. */
export function chunkCaptions(words: readonly CapWord[], maxWords = CAPTION_MAX_WORDS): CapChunk[] {
  const chunks: CapChunk[] = [];
  let cur: CapWord[] = [];
  const flush = () => { if (cur.length) { chunks.push({ words: cur }); cur = []; } };
  for (const w of words) {
    const next = [...cur, w];
    if (cur.length && (next.length > maxWords || next.map((x) => x.w).join(" ").length > CAPTION_MAX_CHARS)) flush();
    cur.push(w);
    if (/[.!?,;:]$/.test(w.w) && cur.length >= 3) flush();
  }
  flush();
  return chunks;
}

export function buildSpec(a: BuildArgs): ReelEditSpec {
  const cuts = a.trimDeadAir === false ? [] : deadAirCuts(a.words, a.start, a.end);
  const removedBefore = (t: number) => cuts.reduce((s, [x, y]) => s + (t >= y ? y - x : t > x ? t - x : 0), 0);
  const rel = (t: number) => r2(t - a.start - removedBefore(t));
  const length = r2(a.end - a.start - cuts.reduce((s, [x, y]) => s + (y - x), 0));
  const inCut = (w: Word) => cuts.some(([x, y]) => w.start >= x && w.end <= y);
  const capWords: CapWord[] = wordsBetween(a.words, a.start, a.end).filter((w) => !inCut(w)).map((w) => ({ w: w.w, start: Math.max(0, rel(w.start)), end: Math.min(length, rel(w.end)) })).filter((w) => w.end > w.start);
  const top = firstWords(a.copy.topText || a.copy.hookText, TOPTEXT_MAX_WORDS).toUpperCase();
  // Zoom beats: a small punch-in at the start of a sentence, no closer than 7 seconds apart, at most three.
  const beats: ReelEditSpec["reframe"]["zoomBeats"] = [];
  if (a.zoom !== false) {
    for (let i = 1; i < capWords.length && beats.length < 3; i++) {
      const prev = capWords[i - 1];
      if (/[.!?]$/.test(prev.w) && capWords[i].start > 3 && capWords[i].start < length - 3 && (!beats.length || capWords[i].start - beats[beats.length - 1].at >= 7)) beats.push({ at: r2(capWords[i].start), scale: 1.12, dur: 1.6 });
    }
  }
  // A stat callout for the first number said (a "%" or digits), shown for two seconds.
  const graphics: ReelEditSpec["graphics"] = [];
  const stat = capWords.find((w, i) => /\d/.test(w.w) && w.start > 3.2 && i > 0);
  if (stat) graphics.push({ type: "stat-callout", at: stat.start, dur: 2, text: stat.w.replace(/[^\d%.,$€£₹kKmM+x]/g, "").slice(0, 12) || stat.w.slice(0, 12) });
  return {
    source: a.source, trim: { start: r2(a.start), end: r2(a.end) }, canvas: { w: OUTPUT_FORMATS[formatOf(a.format)].w, h: OUTPUT_FORMATS[formatOf(a.format)].h, fps: 30 },
    reframe: { mode: a.mode ?? "center", zoomBeats: beats }, cuts: cuts.map((c) => ({ remove: c })),
    toptext: { text: top, style: "bar-dark", from: 0, to: Math.min(4, length) },
    captions: { chunks: chunkCaptions(capWords, a.maxChunkWords ?? CAPTION_MAX_WORDS), style: "word-highlight", highlight: a.highlight ?? captionStyleOf(a.captionStyle).highlight ?? HIGHLIGHT, position: "lower-third", look: captionStyleOf(a.captionStyle).id },
    graphics: graphics.filter((g) => g.text), audio: { normalize: true }, length,
  };
}

// ─── Checks ─────────────────────────────────────────────────────────────────

export interface CheckArgs { spec: ReelEditSpec; words: readonly Word[]; segments: readonly Segment[]; targetLength: number; goalMatch: number; goalMatchMin: number }

/** The checks that need no model: every item of the verify checklist that can be measured. */
export function verifyChecks(c: CheckArgs): VerifyIssue[] {
  const s = c.spec, issues: VerifyIssue[] = [];
  if (Math.abs(s.length - c.targetLength) > 2.05) issues.push({ type: "length", detail: `${s.length}s, target ${c.targetLength}s` });
  const all = s.captions.chunks.flatMap((k) => k.words);
  const early = all.filter((w) => w.start < 3);
  if (early.length < 4) issues.push({ type: "hook-late", at: all[0]?.start ?? 0, detail: "Not enough speech in the first 3 seconds." });
  const tw = s.toptext.text.split(/\s+/).filter(Boolean);
  if (tw.length > TOPTEXT_MAX_WORDS) issues.push({ type: "toptext-long", detail: `${tw.length} words` });
  if (!tw.length) issues.push({ type: "toptext-empty" });
  if (tw.some((w, i) => i > 0 && w.toLowerCase() === tw[i - 1].toLowerCase())) issues.push({ type: "toptext-typo", detail: "A repeated word." });
  if (s.toptext.to > 4.05 || s.toptext.from !== 0) issues.push({ type: "toptext-timing", detail: "The top text belongs in the first seconds." });
  for (const k of s.captions.chunks) {
    const text = k.words.map((w) => w.w).join(" ");
    if (k.words.length > 5 || text.length > CAPTION_MAX_CHARS + 4) { issues.push({ type: "caption-overflow", at: k.words[0].start, detail: text }); break; }
  }
  for (let i = 1; i < all.length; i++) if (all[i].start < all[i - 1].start - 0.001) { issues.push({ type: "caption-sync", at: all[i].start }); break; }
  if (!onBoundary(c.words, s.trim.start) || !onBoundary(c.words, s.trim.end)) issues.push({ type: "cut-mid-word" });
  const last = c.words.filter((w) => w.end <= s.trim.end + 0.001).slice(-1)[0];
  const endsSentence = !!last && (/[.!?]["')]?$/.test(last.w) || c.segments.some((g) => Math.abs(g.end - s.trim.end) < 0.8));
  if (!endsSentence) issues.push({ type: "ends-mid-thought" });
  if (c.goalMatch < c.goalMatchMin) issues.push({ type: "goal-match", detail: `${c.goalMatch}% of ${c.goalMatchMin}%` });
  return issues;
}

export const FIX_TEXT: Record<string, string> = {
  length: "Move the end to a word that brings the reel to the target length.",
  "hook-late": "Start on the first spoken word.",
  "toptext-long": "Shorten the top text to 8 words.",
  "toptext-empty": "Write a top text from the hook.",
  "toptext-typo": "Remove the repeated word in the top text.",
  "toptext-timing": "Show the top text from 0 to 3 seconds.",
  "caption-overflow": "Use shorter caption phrases.",
  "caption-sync": "Put the captions back in order.",
  "cut-mid-word": "Move the cut to a word boundary.",
  "ends-mid-thought": "Extend the end to the end of the sentence.",
  "goal-match": "Pick a moment that matches the goal better (Regenerate).",
};
