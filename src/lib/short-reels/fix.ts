// Short Video Reels: the fixes the verify loop can apply by itself, from the issues the checks found. No model is needed: each fix moves a cut to a real word boundary, shortens a text or re-chunks captions,
// and the spec is built again. An issue that needs another moment (a goal match too low) is left for Regenerate.

import { FIX_TEXT, firstWords, TOPTEXT_MAX_WORDS, type BuildArgs } from "./spec";
import { snapEnd, snapStart, wordsBetween } from "./transcript";
import type { ReelCopy, Segment, VerifyIssue, Word } from "./shared";

const dedupe = (s: string): string => s.split(/\s+/).filter((w, i, a) => i === 0 || w.toLowerCase() !== a[i - 1].toLowerCase()).join(" ");

export interface FixCtx { words: readonly Word[]; segments: readonly Segment[]; targetLength: number; duration: number }

/** Returns new build arguments with every fixable issue handled, and the plain-words list of what was changed. */
export function applyFixes(a: BuildArgs, issues: readonly VerifyIssue[], ctx: FixCtx): { args: BuildArgs; copy: Pick<ReelCopy, "topText" | "hookText">; applied: string[] } {
  const args: BuildArgs = { ...a };
  const copy = { ...a.copy };
  const applied = new Set<string>();
  const has = (t: string) => issues.some((i) => i.type === t);

  if (has("hook-late")) {
    const first = wordsBetween(ctx.words, args.start, args.end)[0];
    if (first && first.start > args.start) { args.start = first.start; applied.add("hook-late"); }
  }
  if (has("cut-mid-word")) {
    args.start = snapStart(ctx.words, args.start);
    args.end = snapEnd(ctx.words, args.end);
    applied.add("cut-mid-word");
  }
  if (has("length")) {
    args.trimDeadAir = false;
    args.end = snapEnd(ctx.words, Math.min(ctx.duration, args.start + ctx.targetLength));
    applied.add("length");
  }
  if (has("ends-mid-thought")) {
    const sentenceEnds = ctx.words.filter((w) => /[.!?]["')]?$/.test(w.w) || ctx.segments.some((s) => Math.abs(s.end - w.end) < 0.05));
    const after = sentenceEnds.find((w) => w.end > args.end && w.end - args.start <= ctx.targetLength + 2);
    const before = [...sentenceEnds].reverse().find((w) => w.end <= args.end && w.end > args.end - 4 && w.end - args.start >= ctx.targetLength - 2);
    const pick = after ?? before;
    if (pick) { args.end = pick.end; applied.add("ends-mid-thought"); }
  }
  if (has("toptext-long") || has("toptext-empty") || has("toptext-typo") || has("toptext-timing")) {
    copy.topText = firstWords(dedupe(copy.topText || copy.hookText || ""), TOPTEXT_MAX_WORDS);
    for (const t of ["toptext-long", "toptext-empty", "toptext-typo", "toptext-timing"]) if (has(t)) applied.add(t);
  }
  if (has("caption-overflow")) { args.maxChunkWords = Math.max(3, (args.maxChunkWords ?? 5) - 1); applied.add("caption-overflow"); }
  if (has("caption-sync")) applied.add("caption-sync");
  args.copy = copy;
  return { args, copy, applied: [...applied].map((t) => FIX_TEXT[t] ?? t) };
}

/** The issues no automatic fix handles: the loop stops trying and marks the reel for a person when it runs out of loops. */
export const needsAnotherMoment = (issues: readonly VerifyIssue[]): boolean => issues.some((i) => i.type === "goal-match");
