// Social Media AI: the "Social Media AI Employee" (agent slug social-viral-strategist). It ties the pipeline of lib/social-ai/ai.ts to the Agent Configuration Center (pause, monthly cap, approval tiers,
// run log), keeps the scan in a short cache, turns a chosen draft into a post waiting for approval, learns from the results of posts it made, and runs the weekly auto-suggest.
//
// It never publishes. A draft becomes a post in the Approval queue (a person approves it there); the scheduler and publishers then take over as for any other post.

import { gateAction } from "@/lib/agents/runtime";
import { openAgentCall } from "@/lib/agents/use";
import { heldKind } from "@/lib/admin/access";
import { metered } from "@/lib/credits/meter";
import { allWorkspaces, currentWorkspace, runInWorkspace } from "@/lib/workspace-context";
import { attachPostMeta, createPost, listAccounts, listBrands, readDb } from "@/lib/social/store";
import { platformInfo, type PlatformKey } from "@/lib/social/shared";
import { draftOpportunity, draftWithCritic, realDeps, scanTrends, type Deps, type DraftContext, type ScanResult } from "./ai";
import {
  addCandidates, getCandidate, getCompany, getOpportunity, getProduct, getSettings, getVoice, listCandidates, listIcps, listOpportunities, recentToneScores, recordDrift, saveScan, setOpportunityStatus, touchAuto, touchScan, updateCandidate,
  type Candidate, type Result,
} from "./store";
import { calibration, driftOf, hookTypeOf, learnings, overperformance, type Learning } from "./rules";

export const AGENT_SLUG = "social-viral-strategist";
export const BUILTIN = { model: "claude-sonnet-5-5", maxTokens: 1200 };

const DAY = 86_400_000;
const WEEK = 7 * DAY;
const fail = (error: string, status: 400 | 404 | 409 | 402 | 429 = 400) => ({ ok: false as const, error, status });
type R<T> = { ok: true; value: T } | { ok: false; error: string; status: 400 | 402 | 404 | 409 | 429 };

/** Does the Agent Configuration Center allow this step to run now? (paused, master switch, monthly cap, approval tier) */
function permit(action: string): { ok: true; log: ReturnType<typeof openAgentCall>["log"] } | { ok: false; error: string } {
  const call = openAgentCall(AGENT_SLUG, BUILTIN, { action });
  if (call.stopped) {
    const why = call.why === "gated" ? "This step needs an admin's approval in the Agent Configuration Center." : call.why === "over-cap" ? "The Social Media AI Employee has reached its monthly spending cap." : "The Social Media AI Employee is paused by your admin.";
    return { ok: false, error: why };
  }
  return { ok: true, log: call.log };
}

// ─── S1 and S2 ──────────────────────────────────────────────────────────────

export interface ScanOutcome { fromCache: boolean; live: boolean; notice: string; lastScanAt: number; opportunities: ReturnType<typeof listOpportunities> }

/** Scans for ideas (a short cache avoids paying twice: `force` skips it). Needs at least one audience profile and the company details. */
export async function scan(brandId: string, opts: { force?: boolean } = {}, deps: Deps = realDeps): Promise<R<ScanOutcome>> {
  const company = getCompany(brandId);
  const icps = listIcps(brandId);
  if (!company) return fail("Add the company details first (Strategy > Audience).");
  if (!icps.length) return fail("Add at least one audience profile first.");
  const settings = getSettings(brandId);
  const now = deps.now();
  if (!opts.force && settings.lastScanAt !== null && now - settings.lastScanAt < settings.scanCacheHours * 3_600_000) {
    const cached = listOpportunities(brandId, "new");
    if (cached.length) return { ok: true, value: { fromCache: true, live: cached.some((o) => o.live), notice: "", lastScanAt: settings.lastScanAt, opportunities: cached } };
  }
  const p = permit("scan_trends");
  if (!p.ok) return fail(p.error, 409);
  let result: ScanResult;
  try {
    result = await scanTrends({ company, product: getProduct(brandId), icps, settings }, deps);
  } catch (e) {
    p.log({ input: `scan ${brandId}`, output: e instanceof Error ? e.message : "failed", ok: false, engine: "fallback", fallback: true });
    return fail("The scan could not finish. Try again in a moment.", 409);
  }
  const saved = saveScan(brandId, result.signals, result.opportunities as never, now);
  touchScan(brandId, now);
  p.log({ input: `scan ${icps.length} profile(s)`, output: `${saved.opportunities.length} ideas, live=${result.live}`, ok: true, engine: result.live ? "claude" : "fallback", fallback: !result.live });
  return { ok: true, value: { fromCache: false, live: result.live, notice: result.notice, lastScanAt: now, opportunities: listOpportunities(brandId, "new") } };
}

// ─── S3 to S5 ───────────────────────────────────────────────────────────────

const platformsOf = (brandId: string, icpPlatforms: PlatformKey[]): PlatformKey[] => {
  const connected = new Set(listAccounts(brandId).filter((a) => a.status === "connected").map((a) => a.platform));
  const wanted = icpPlatforms.filter((p) => platformInfo(p)?.publish);
  const pick = wanted.filter((p) => connected.has(p));
  return (pick.length ? pick : wanted.length ? wanted : (["facebook"] as PlatformKey[])).slice(0, 2);
};

/** Drafts an opportunity: three hooks, each written for the platform(s), critiqued and rewritten, and checked against the hard rules. Nothing is sent anywhere. */
export async function draft(brandId: string, opportunityId: string, opts: { platforms?: PlatformKey[] } = {}, deps: Deps = realDeps): Promise<R<{ candidates: Candidate[]; provider: string }>> {
  const opp = getOpportunity(brandId, opportunityId);
  if (!opp) return fail("Opportunity not found.", 404);
  const company = getCompany(brandId);
  if (!company) return fail("Add the company details first (Strategy > Audience).");
  const icp = listIcps(brandId).find((i) => i.id === opp.icpId);
  if (!icp) return fail("The audience profile of this idea no longer exists. Scan again.", 409);
  const p = permit("draft_post");
  if (!p.ok) return fail(p.error, 409);
  const ctx: DraftContext = { company, product: getProduct(brandId), icp, voice: getVoice(brandId), settings: getSettings(brandId), opportunity: { id: opp.id, title: opp.title, why: opp.why, potential: opp.potential, sourceUrls: opp.sourceUrls, live: opp.live } };
  const platforms = opts.platforms?.length ? opts.platforms.filter((x) => platformInfo(x)) : platformsOf(brandId, icp.platforms);
  let out: Awaited<ReturnType<typeof draftOpportunity>>;
  try { out = await draftOpportunity(ctx, platforms, deps); } catch (e) {
    p.log({ input: opp.title, output: e instanceof Error ? e.message : "failed", ok: false, engine: "fallback", fallback: true });
    return fail("The draft could not be written. Try again in a moment.", 409);
  }
  const saved = addCandidates(brandId, out.candidates.map((c) => ({ ...c, opportunityId: opp.id, icpId: opp.icpId, hooks: out.hooks })), deps.now());
  setOpportunityStatus(brandId, opp.id, "drafted");
  const drift = driftOf(recentToneScores(brandId), getSettings(brandId).toneThreshold);
  if (getVoice(brandId)) recordDrift(brandId, drift.score, deps.now());
  p.log({ input: opp.title, output: `${saved.length} drafts, provider=${out.provider}`, ok: true, engine: out.provider === "builtin" ? "fallback" : "claude", fallback: out.provider === "builtin" });
  return { ok: true, value: { candidates: saved, provider: out.provider } };
}

/** Rewrites a draft once more with the person's own note (their wish counts as the critic's note). Hard fails still block it. */
export async function rewrite(brandId: string, candidateId: string, note: string, deps: Deps = realDeps): Promise<R<Candidate>> {
  const c = getCandidate(brandId, candidateId);
  if (!c) return fail("Draft not found.", 404);
  if (c.status !== "draft") return fail("This draft was already sent or rejected.", 409);
  const company = getCompany(brandId);
  const icp = listIcps(brandId).find((i) => i.id === c.icpId);
  const opp = getOpportunity(brandId, c.opportunityId);
  if (!company || !icp || !opp) return fail("The details of this draft are gone. Scan and draft again.", 409);
  const p = permit("draft_post");
  if (!p.ok) return fail(p.error, 409);
  const ctx: DraftContext = { company, product: getProduct(brandId), icp, voice: getVoice(brandId), settings: getSettings(brandId), opportunity: { id: opp.id, title: opp.title, why: `${opp.why}. The person asks: ${note.slice(0, 300)}`, potential: opp.potential, sourceUrls: opp.sourceUrls, live: opp.live } };
  const out = await draftWithCritic(ctx, c.platform, { type: c.hookType, text: c.text.split("\n")[0] }, deps);
  p.log({ input: `rewrite: ${note.slice(0, 120)}`, output: out.text.slice(0, 200), ok: true, engine: "claude", fallback: false });
  return updateCandidate(brandId, candidateId, { text: out.text, hashtags: out.hashtags, cta: out.cta, visualBrief: out.visualBrief, altText: out.altText, critique: out.critique, total: out.total, loops: out.loops, toneScore: out.toneScore, blocked: out.blocked });
}

// ─── S6: to the approval queue ──────────────────────────────────────────────

/** The text of a post: the draft, with its hashtags added when they are not already in it. */
export const postTextOf = (c: Pick<Candidate, "text" | "hashtags">): string => {
  const missing = c.hashtags.filter((h) => !c.text.toLowerCase().includes(h.toLowerCase()));
  return missing.length ? `${c.text}\n\n${missing.join(" ")}` : c.text;
};

/**
 * Sends a draft to the Approval queue as a post (status "needs approval"). A draft with a hard fail cannot be sent. The post goes to the brand's connected accounts of that platform; with none
 * connected it is saved as a draft to finish. It is never scheduled or published from here.
 */
export function sendToApproval(brandId: string, candidateId: string, now = Date.now()): R<{ postId: string; needsAccount: boolean }> {
  const c = getCandidate(brandId, candidateId);
  if (!c) return fail("Draft not found.", 404);
  if (c.status === "sent") return fail("This draft was already sent to approval.", 409);
  if (c.status === "rejected") return fail("This draft was rejected.", 409);
  if (c.blocked.length) return fail(`This draft breaks a rule and cannot be sent: ${c.blocked.map((b) => b.detail).join(" ")}`, 409);
  const g = gateAction(AGENT_SLUG, "schedule_post", { humanPresent: true });
  if (!g.allowed) return fail("Sending posts needs an admin's approval in the Agent Configuration Center.", 409);
  const accounts = listAccounts(brandId).filter((a) => a.status === "connected" && a.platform === c.platform && (a.mode === "sandbox" || platformInfo(a.platform)?.publish));
  const text = postTextOf(c);
  const made = createPost(brandId, { caption: text, accountIds: accounts.map((a) => a.id), type: "native", submit: accounts.length > 0 }, now);
  if (!made.ok) return fail(made.error, made.status);
  attachPostMeta(brandId, made.value.id, { icpId: c.icpId, opportunityId: c.opportunityId, candidateId: c.id, hookType: c.hookType, format: "native", predictedPotential: c.potential, toneScore: c.toneScore, critiqueTotal: c.total });
  updateCandidate(brandId, c.id, { status: "sent", postId: made.value.id });
  return { ok: true, value: { postId: made.value.id, needsAccount: accounts.length === 0 } };
}

/** A person rejects a draft, with a reason: the reason is kept as a lesson. */
export function rejectDraft(brandId: string, candidateId: string, reason: string): R<Candidate> {
  const c = getCandidate(brandId, candidateId);
  if (!c) return fail("Draft not found.", 404);
  if (c.status === "sent") return fail("This draft was already sent to approval.", 409);
  return updateCandidate(brandId, candidateId, { status: "rejected", rejectReason: reason.trim().slice(0, 300) });
}

// ─── S7 and S8: measure and learn ───────────────────────────────────────────

export interface LearningReport {
  /** Posts made by the employee that have results. */ measured: number;
  byHook: Learning[]; byIcp: Learning[]; byPlatform: Learning[];
  /** Rank correlation of predicted potential and actual overperformance: null until 30 measured posts. */ calibration: number | null;
  notEnough: boolean; rejectedReasons: string[];
}

/** What worked: each AI-made post's result compared with the median of the brand's own posts (so a small account is fairer than raw likes). */
export function learningReport(brandId: string): LearningReport {
  const db = readDb();
  const posts = db.posts.filter((p) => p.brandId === brandId && p.status === "published");
  const score = (id: string) => { const r = db.results.find((x) => x.postId === id); return r ? Math.max(r.likes + r.comments, r.engagement ?? 0) : null; };
  const baseline = posts.map((p) => score(p.id)).filter((v): v is number => v !== null);
  const rows = posts.filter((p) => p.meta && score(p.id) !== null).map((p) => ({ p, ratio: overperformance(score(p.id)!, baseline) })).filter((x): x is { p: (typeof posts)[number]; ratio: number } => x.ratio !== null);
  const icpName = (id: string) => listIcps(brandId, true).find((i) => i.id === id)?.name ?? "Unknown audience";
  const platformOf = (p: (typeof posts)[number]) => db.accounts.find((a) => a.id === p.accountIds[0])?.platform ?? "unknown";
  return {
    measured: rows.length,
    byHook: learnings(rows.map((x) => ({ key: x.p.meta!.hookType || hookTypeOf(x.p.caption), ratio: x.ratio }))),
    byIcp: learnings(rows.map((x) => ({ key: icpName(x.p.meta!.icpId), ratio: x.ratio }))),
    byPlatform: learnings(rows.map((x) => ({ key: platformOf(x.p), ratio: x.ratio }))),
    calibration: calibration(rows.map((x) => ({ predicted: x.p.meta!.predictedPotential, actual: x.ratio }))),
    notEnough: rows.length < 5,
    rejectedReasons: [...new Set(listCandidates(brandId).filter((c) => c.status === "rejected" && c.rejectReason).map((c) => c.rejectReason))].slice(0, 8),
  };
}

// ─── F: the weekly auto-suggest ─────────────────────────────────────────────

/**
 * For every brand that turned weekly auto-suggest on and was not suggested for in the last 7 days: scan, draft the best ideas of the primary audience and put up to 3 drafts that passed
 * every rule in the Approval queue. Charged to the workspace's credits; a workspace with no credits, a paused employee or a held (paused or blocked) workspace is skipped. Nothing is published.
 */
export async function runWeekly(now = Date.now(), deps: Deps = { ...realDeps, now: () => now }): Promise<{ brands: number; queued: number }> {
  let brands = 0, queued = 0;
  for (const ws of allWorkspaces()) {
    if (heldKind(ws)) continue;
    const r = await runInWorkspace(ws, async () => {
      let n = 0, b = 0;
      for (const brand of listBrands()) {
        const s = getSettings(brand.id);
        if (!s.weeklyAuto || (s.lastAutoAt !== null && now - s.lastAutoAt < WEEK) || !listIcps(brand.id).length || !getCompany(brand.id)) continue;
        const done = await metered(currentWorkspace(), "social-ai", async () => {
          const sc = await scan(brand.id, { force: true }, deps);
          if (!sc.ok) return 0;
          let sent = 0;
          for (const o of sc.value.opportunities.slice(0, 3)) {
            if (sent >= 3) break;
            const d = await draft(brand.id, o.id, {}, deps);
            if (!d.ok) break;
            const best = [...d.value.candidates].filter((c) => c.blocked.length === 0 && c.total >= s.threshold).sort((a, c) => c.total - a.total)[0];
            if (best && sendToApproval(brand.id, best.id, now).ok) sent++;
          }
          return sent;
        });
        if (done.ok) { touchAuto(brand.id, now); n += done.value; b++; }
      }
      return { n, b };
    });
    queued += r.n; brands += r.b;
  }
  return { brands, queued };
}
