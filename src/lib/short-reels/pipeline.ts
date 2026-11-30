// Short Video Reels: the pipeline, run in the background of the server process. Every stage saves its result and updates the project's stepper, so the studio shows real progress and a run that is
// interrupted is not lost: the transcript stays.
//   1 Read the video  2 Transcribe (your STT, or a transcript the person gave)  3 Find the moments (Claude, or the built-in rules)  4 Cut and caption each reel  5 Verify against the goal and loop on
//   the fixes until it passes or the loop cap is reached  6 Thumbnails.
// Nothing is published from here. A reel waits in Review for a person to approve it.

import { existsSync } from "node:fs";
import { removeUpload } from "@/lib/uploads/storage";
import { findMoments, judgeGoal, selectReels, writeCopy, realDeps as realAgentDeps, type Deps as AgentDeps } from "./agent";
import { applyFixes, needsAnotherMoment } from "./fix";
import { type Ctx } from "./moments";
import { renderProvider, type RenderProvider } from "./render";
import { buildSpec, verifyChecks, type BuildArgs } from "./spec";
import { sourcePathOf, transcriptProvider, type TranscriptProvider } from "./stt";
import {
  addLoop, getProject, getReel, getTranscript, listCandidates, listLoops, listReels, markSelected, newSrId, patchProject, patchReel, resetLoops, saveCandidates, saveReels, saveTranscript, setStage,
} from "./store";
import { type Candidate, type Project, type Reel, type ReelCopy, type Transcript, type Word } from "./shared";
import { cleanWords, parseTranscriptText, qualityOf, segmentsFromWords, wordsBetween, wordsFromSegments } from "./transcript";

export interface PipelineDeps { agent: AgentDeps; stt: TranscriptProvider | null; render: RenderProvider }
export const realPipelineDeps = (): PipelineDeps => ({ agent: realAgentDeps, stt: transcriptProvider(), render: renderProvider() });

/** A run that produced nothing: the caller refunds the credits. */
export class PipelineFailed extends Error {}

const textOf = (w: readonly Word[]) => w.map((x) => x.w).join(" ");
const dropFile = (name: string | null) => { if (name) void removeUpload(name).catch(() => undefined); };

// ─── The transcript the person gave ─────────────────────────────────────────

export function importTranscript(projectId: string, text: string, now = Date.now()): { ok: true; transcript: Transcript } | { ok: false; error: string } {
  const p = getProject(projectId);
  if (!p) return { ok: false, error: "Project not found." };
  const parsed = parseTranscriptText(text, p.durationSec);
  if (!parsed.ok) return parsed;
  const words = cleanWords(wordsFromSegments(parsed.segments), p.durationSec).words;
  const quality = qualityOf(words, p.durationSec, true);
  if (!quality.ok) return { ok: false, error: quality.problems[0] ?? "This transcript does not look right." };
  const transcript: Transcript = { projectId, language: "auto", duration: p.durationSec, words, segments: parsed.segments, provider: "import", estimated: true, quality, createdAt: now };
  saveTranscript(transcript);
  patchProject(projectId, { transcriptEngine: "import" });
  return { ok: true, transcript };
}

// ─── Stage 2: transcribe ────────────────────────────────────────────────────

async function ensureTranscript(p: Project, deps: PipelineDeps): Promise<Transcript> {
  const have = getTranscript(p.id);
  if (have) return have;
  if (!deps.stt) {
    setStage(p.id, "transcribe", "failed", "No speech-to-text service is set up.");
    throw new PipelineFailed("No speech-to-text service is set up on this server (STT_BASE_URL). Paste or upload a transcript of the video (SRT or VTT) and run again.");
  }
  setStage(p.id, "transcribe", "running", deps.stt.name === "whisper" ? "Transcribing the whole video with Whisper…" : "Transcribing the whole video…", 8);
  let res;
  try {
    res = await deps.stt.transcribe({ file: sourcePathOf(p.sourceFile), duration: p.durationSec, onProgress: (f) => setStage(p.id, "transcribe", "running", `Transcribing… ${Math.round(f * 100)}%`, 8 + f * 17) });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "The transcription failed.";
    setStage(p.id, "transcribe", "failed", msg);
    throw new PipelineFailed(msg);
  }
  const words = cleanWords(res.words, p.durationSec).words;
  const quality = qualityOf(words, p.durationSec, false);
  const t: Transcript = { projectId: p.id, language: res.language, duration: p.durationSec, words, segments: res.segments.length ? res.segments : segmentsFromWords(words), provider: "stt", estimated: false, quality, createdAt: Date.now() };
  // The quality gate: a bad transcript is stopped here, before a clip is picked from it.
  if (!quality.ok) {
    saveTranscript(t);
    setStage(p.id, "transcribe", "failed", quality.problems[0]);
    throw new PipelineFailed(`${quality.problems.join(" ")} Nothing was cut.`);
  }
  saveTranscript(t);
  patchProject(p.id, { transcriptEngine: deps.stt.name === "whisper" ? "whisper" : "stt" });
  return t;
}

// ─── Stage 4 and 5: one reel ────────────────────────────────────────────────

/** The goal, with what the person added in "Additional instructions", for every place the agent reads it. */
const goalOf = (p: Project): string => (p.instructions ? `${p.goal}. Extra instructions from the person: ${p.instructions}` : p.goal);
const ctxOf = (p: Project, t: Transcript): Ctx => ({ words: t.words, segments: t.segments, duration: p.durationSec, goal: goalOf(p), audience: p.audience, lengthSec: p.lengthSec, count: p.count });

async function processReel(p: Project, t: Transcript, reelId: string, cand: Candidate, deps: PipelineDeps, onStep?: (msg: string) => void): Promise<number> {
  let reel = getReel(reelId)!;
  patchReel(reelId, { status: "editing", error: "", issues: [] });
  let copy: ReelCopy = reel.copy;
  if (!copy.topText) {
    onStep?.(`Writing the words for reel ${reel.index + 1}…`);
    copy = (await writeCopy(cand, t.words, goalOf(p), p.audience, deps.agent)).copy;
    patchReel(reelId, { copy, topText: copy.topText });
  }
  let args: BuildArgs = { source: p.sourceFile, start: cand.start, end: cand.end, words: t.words, copy: { topText: copy.topText, hookText: copy.hookText }, format: p.format, captionStyle: p.captionStyle };
  let passed = false, loops = 0, lastFile: string | null = reel.file;
  let goalMatch = cand.goalMatch;
  for (let loop = 1; loop <= p.maxLoops; loop++) {
    loops = loop;
    try {
      const spec = buildSpec(args);
      onStep?.(`Cutting and captioning reel ${reel.index + 1} (pass ${loop})…`);
      patchReel(reelId, { status: "editing", loopCount: loop });
      const out = await deps.render.render(spec, `reel-${reelId}-${loop}.mp4`);
      if (lastFile && lastFile !== out.file) dropFile(lastFile);
      lastFile = out.file;
      patchReel(reelId, { status: "verifying", file: out.file, start: args.start, end: args.end, length: spec.length, topText: spec.toptext.text });
      onStep?.(`Checking reel ${reel.index + 1} against your goal…`);
      const judge = await judgeGoal({ goal: goalOf(p), audience: p.audience, text: textOf(wordsBetween(t.words, args.start, args.end)), topText: spec.toptext.text, fallbackMatch: cand.goalMatch }, deps.agent);
      goalMatch = judge.goalMatch;
      const issues = verifyChecks({ spec, words: t.words, segments: t.segments, targetLength: p.lengthSec, goalMatch, goalMatchMin: p.goalMatchMin });
      // The model's own findings are shown to the person; the checks above decide whether the reel passes.
      const shown = [...issues, ...judge.issues.filter((j) => !issues.some((i) => i.type === j.type))];
      passed = issues.length === 0;
      addLoop({ id: newSrId("srl"), reelId, loopNo: loop, verify: { passed, goalMatch, issues: shown, fixes: judge.fixes, engine: judge.engine }, passed, createdAt: Date.now() });
      patchReel(reelId, { goalMatch, issues: shown.map((i) => i.detail ? `${i.type}: ${i.detail}` : i.type) });
      if (passed || loop === p.maxLoops) break;
      if (issues.every((i) => i.type === "goal-match")) break; // another moment is needed, not another pass
      const fx = applyFixes(args, issues, { words: t.words, segments: t.segments, targetLength: p.lengthSec, duration: p.durationSec });
      args = fx.args;
      copy = { ...copy, topText: fx.copy.topText || copy.topText };
      patchReel(reelId, { copy });
      if (needsAnotherMoment(issues) && !fx.applied.length) break;
    } catch (e) {
      patchReel(reelId, { status: "failed", error: (e instanceof Error ? e.message : "Rendering failed.").slice(0, 300), loopCount: loop });
      return loops;
    }
  }
  reel = getReel(reelId)!;
  patchReel(reelId, { status: "review", needsHumanReview: !passed, goalMatch });
  return loops;
}

// ─── Stage 6: thumbnails ────────────────────────────────────────────────────

async function makeThumbs(p: Project, reelId: string, deps: PipelineDeps, skip: number[] = []): Promise<void> {
  const reel = getReel(reelId);
  if (!reel || !reel.file) return;
  const inside = reel.copy.thumbAt >= reel.start && reel.copy.thumbAt <= reel.end && !skip.some((s) => Math.abs(s - reel.copy.thumbAt) < 0.3);
  const at = inside ? reel.copy.thumbAt : await deps.render.bestFrame(p.sourceFile, reel.start, reel.end, skip);
  const title = reel.copy.thumbTitle || reel.copy.topText || reel.title;
  const tall = await deps.render.thumbnail({ source: p.sourceFile, at, title, saveAs: `thumb-${reelId}-${Math.round(at * 100)}.jpg` });
  const wide = p.platforms.includes("yt") ? await deps.render.thumbnail({ source: p.sourceFile, at, title, wide: true, saveAs: `thumbw-${reelId}-${Math.round(at * 100)}.jpg` }) : null;
  dropFile(reel.thumb); dropFile(reel.thumbWide);
  patchReel(reelId, { thumb: tall.file, thumbWide: wide?.file ?? null, copy: { ...reel.copy, thumbAt: at } });
}

// ─── The run ────────────────────────────────────────────────────────────────

const mkReel = (p: Project, c: Candidate, index: number, now: number): Reel => ({
  id: newSrId("srr"), projectId: p.id, candidateId: c.id, index, title: c.title, start: c.start, end: c.end, length: Math.round((c.end - c.start) * 10) / 10, status: "queued", loopCount: 0, goalMatch: c.goalMatch,
  needsHumanReview: false, file: null, thumb: null, thumbWide: null, topText: "", copy: { topText: "", hookText: "", postTitle: "", postDescription: "", hashtags: [], firstComment: "", thumbTitle: "", thumbAt: 0 },
  issues: [], error: "", avoid: [], postId: null, createdAt: now, updatedAt: now,
});

/** Runs the whole pipeline for a project. Throws PipelineFailed when nothing came out of it (the credits are given back); otherwise returns the credits actually used. */
export async function runPipeline(projectId: string, deps: PipelineDeps = realPipelineDeps()): Promise<{ reels: number; failed: number; used: number }> {
  const p0 = getProject(projectId);
  if (!p0) throw new PipelineFailed("Project not found.");
  const fresh = Date.now();
  for (const old of listReels(projectId)) { dropFile(old.file); dropFile(old.thumb); dropFile(old.thumbWide); resetLoops(old.id); }
  saveReels(projectId, []);
  patchProject(projectId, { status: "running", error: "", progress: 2, message: "Starting…", costActual: 0, stages: { ingest: "running", transcribe: "pending", analyze: "pending", edit: "pending", verify: "pending", thumbnail: "pending" } });
  try {
    if (!existsSync(sourcePathOf(p0.sourceFile))) { setStage(projectId, "ingest", "failed", "The video file is missing."); throw new PipelineFailed("The uploaded video could not be found on the server. Upload it again."); }
    setStage(projectId, "ingest", "done", "Video ready.", 6);
    const t = await ensureTranscript(p0, deps);
    setStage(projectId, "transcribe", "done", `Transcript ready: ${t.words.length} words.`, 25);

    setStage(projectId, "analyze", "running", "Reading the whole transcript and choosing the best moments…", 28);
    const p = getProject(projectId)!;
    const found = await findMoments(ctxOf(p, t), () => newSrId("src"), projectId, deps.agent);
    saveCandidates(projectId, found.candidates);
    const chosen = selectReels(found.candidates, { count: p.count, lengthSec: p.lengthSec, duration: p.durationSec });
    if (!chosen.length) { setStage(projectId, "analyze", "failed", "No moment in the video fits the goal and the reel length."); throw new PipelineFailed("No moment in this video fits a reel of that length. Try another length or a different goal."); }
    markSelected(projectId, chosen.map((c) => c.id));
    const now = Date.now();
    const reels = chosen.map((c, i) => mkReel(p, c, i, now));
    saveReels(projectId, reels);
    patchProject(projectId, { analysisEngine: found.engine });
    setStage(projectId, "analyze", "done", found.note || `${chosen.length} moments chosen.`, 35);

    setStage(projectId, "edit", "running", "Cutting and captioning…", 36);
    setStage(projectId, "verify", "running");
    let used = Math.ceil(Math.ceil(p.durationSec / 60) / 10) * 2;
    for (let i = 0; i < reels.length; i++) {
      const loops = await processReel(p, t, reels[i].id, chosen[i], deps, (m) => setStage(projectId, "edit", "running", m, 36 + (i / reels.length) * 54));
      used += 3 + 2 * loops;
      patchProject(projectId, { progress: 36 + ((i + 1) / reels.length) * 54, costActual: used });
    }
    setStage(projectId, "edit", "done", undefined, 90);
    setStage(projectId, "verify", "done");

    setStage(projectId, "thumbnail", "running", "Making the covers…", 92);
    for (const r of listReels(projectId)) { try { await makeThumbs(p, r.id, deps); } catch { /* a missing cover never fails a reel */ } }
    const all = listReels(projectId);
    const ok = all.filter((r) => r.status === "review").length;
    setStage(projectId, "thumbnail", "done", undefined, 100);
    if (!ok) throw new PipelineFailed(all[0]?.error || "No reel could be rendered.");
    patchProject(projectId, { status: "review", progress: 100, message: `${ok} reel${ok === 1 ? "" : "s"} ready to review.`, error: "", costActual: used });
    return { reels: ok, failed: all.length - ok, used };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "The run failed.";
    const cur = getProject(projectId);
    if (cur && cur.status === "running") {
      const stages = { ...cur.stages };
      for (const k of Object.keys(stages) as (keyof typeof stages)[]) if (stages[k] === "running") stages[k] = "failed";
      patchProject(projectId, { status: "failed", error: msg, stages });
    }
    throw e instanceof PipelineFailed ? e : new PipelineFailed(msg);
  }
}

// ─── Regenerate, approve, thumbnail ─────────────────────────────────────────

export type ActionResult<T = true> = { ok: true; value: T } | { ok: false; error: string; status: 400 | 404 | 409 };
const bad = (error: string, status: 400 | 404 | 409 = 400): { ok: false; error: string; status: 400 | 404 | 409 } => ({ ok: false, error, status });

/** Takes another moment for a slot (never one it already used, never one that overlaps another reel), resets its loops and makes it again. Returns the credits used. */
export async function regenerateReel(reelId: string, deps: PipelineDeps = realPipelineDeps()): Promise<ActionResult<number>> {
  const reel = getReel(reelId);
  if (!reel) return bad("Reel not found.", 404);
  const p = getProject(reel.projectId);
  const t = p ? getTranscript(p.id) : null;
  if (!p || !t) return bad("The project or its transcript is gone. Run the agent again.", 409);
  if (p.status === "running") return bad("The agent is still running. Wait for it to finish.", 409);
  if (reel.status === "scheduled") return bad("This reel is scheduled. Cancel its post first.", 409);
  const avoid = [...new Set([...reel.avoid, reel.candidateId])];
  const others = listReels(p.id).filter((r) => r.id !== reelId);
  const pool = listCandidates(p.id).filter((c) => !avoid.includes(c.id) && !others.some((r) => c.start < r.end + 1 && c.end > r.start - 1) && Math.abs(c.end - c.start - p.lengthSec) <= 3.05);
  const next = selectReels(pool, { count: 1, lengthSec: p.lengthSec, duration: p.durationSec })[0] ?? pool[0];
  if (!next) return bad("No other moment is left for this slot. Run the agent again with a different goal or length.", 409);
  resetLoops(reelId);
  dropFile(reel.file); dropFile(reel.thumb); dropFile(reel.thumbWide);
  patchReel(reelId, { candidateId: next.id, title: next.title, start: next.start, end: next.end, length: Math.round((next.end - next.start) * 10) / 10, avoid, status: "queued", loopCount: 0, goalMatch: next.goalMatch, needsHumanReview: false, file: null, thumb: null, thumbWide: null, topText: "", issues: [], error: "", postId: null, copy: { topText: "", hookText: "", postTitle: "", postDescription: "", hashtags: [], firstComment: "", thumbTitle: "", thumbAt: 0 } });
  const loops = await processReel(p, t, reelId, next, deps);
  try { await makeThumbs(p, reelId, deps); } catch { /* the reel still stands */ }
  const after = getReel(reelId);
  return after?.status === "failed" ? bad(after.error || "The reel could not be made.", 409) : { ok: true, value: 3 + 2 * loops };
}

export function approveReel(reelId: string): ActionResult<Reel> {
  const r = getReel(reelId);
  if (!r) return bad("Reel not found.", 404);
  if (!r.file) return bad("This reel has no video yet.", 409);
  if (r.status !== "review" && r.status !== "approved") return bad("Only a reel in review can be approved.", 409);
  return { ok: true, value: patchReel(reelId, { status: "approved" })! };
}

export function approveAll(projectId: string): number {
  let n = 0;
  for (const r of listReels(projectId)) if (r.status === "review" && r.file && approveReel(r.id).ok) n++;
  return n;
}

/** Another frame and title for the cover. */
export async function regenerateThumbnail(reelId: string, deps: PipelineDeps = realPipelineDeps()): Promise<ActionResult<Reel>> {
  const r = getReel(reelId);
  if (!r || !r.file) return bad("Reel not found.", 404);
  const p = getProject(r.projectId);
  if (!p) return bad("Project not found.", 404);
  try {
    const at = await deps.render.bestFrame(p.sourceFile, r.start, r.end, [r.copy.thumbAt]);
    patchReel(reelId, { copy: { ...r.copy, thumbAt: at } });
    await makeThumbs(p, reelId, deps, [r.copy.thumbAt]);
  } catch (e) { return bad(e instanceof Error ? e.message.slice(0, 200) : "The cover could not be made.", 409); }
  return { ok: true, value: getReel(reelId)! };
}
