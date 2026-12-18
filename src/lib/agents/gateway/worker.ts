// The conversation worker: a background process for every AI agent and AI employee that reads the conversations people have with it, puts its finished work up for
// approval, and makes any correction that was asked for.
//
//  1. Work for approval. A long task that was started from a conversation (/task) and has finished is put up as a review item in Approvals, with its result. It is
//     never treated as accepted until a person approves it.
//  2. Corrections. For each thread with messages the worker has not read, it shows the agent's model the conversation and the agent's recent work and asks one question:
//     did the person ask for a change to something already done? If so, a revision job is queued with the earlier result and the correction, and the review item it
//     replaces (if still waiting) is rejected as superseded. The revised result comes back for approval the same way. Nothing is applied behind a person's back.
//  3. Tool actions waiting for approval are never edited by the worker (they are exact tool calls). If a correction is about one, it says so and leaves it.
//
// An agent with no model (a rules agent) has nothing to read a conversation with: its threads are marked read and it only gets step 1 (which never applies to it).
// Costs a model call only when there is both a new message from a person and something done to correct. Server only.

import { getAgent, decideApproval, listApprovals, queueApproval } from "../store";
import { agentModel, NeedsAdmin } from "../long-tasks/agent-model";
import { createTask, getTask, listTasks } from "../long-tasks/store";
import type { LongTask } from "../long-tasks/types";
import type { ModelFn } from "../long-tasks/graph";
import { addMessage, conversationJobs, getThread, markWorked, rememberJob, setReview, threadsToWork, unreadByWorker } from "./store";
import { HISTORY_MESSAGES } from "./types";

export interface WorkerDeps { now?: number; model?: (slug: string) => ModelFn }
export interface WorkerReport { reviewed: number; threads: number; corrections: number; skipped: number }

const ACTOR = (slug: string) => ({ id: `worker:${slug}`, email: `${slug} (background worker)` });
/** How far back the worker looks for work that a correction could be about. */
const LOOKBACK_MS = 14 * 86_400_000;
const MAX_THREADS_PER_TICK = 5;
const clip = (s: string, n: number) => s.replace(/\s+\n/g, "\n").trim().slice(0, n);

/** The approval text for finished work: the job it came from is named so the person (and the worker) can trace it. */
export const reviewDetail = (t: LongTask): string => clip(`${t.result || "(no result)"}`, 400) + ` (${t.id})`;
export const jobIdOf = (detail: string): string => /\((job_[0-9A-Z]{26})\)\s*$/.exec(detail)?.[1] ?? "";

/** Step 1: finished conversation jobs that have not been put up for approval yet. */
export function submitFinishedWork(now: number): number {
  let n = 0;
  const jobs = conversationJobs();
  for (const [jobId, j] of Object.entries(jobs)) {
    if (j.reviewId) continue;
    const t = getTask(jobId);
    if (!t || t.status !== "done") continue;
    const item = queueApproval(t.agent, `review: ${t.title}`.slice(0, 100), reviewDetail(t), now);
    setReview(jobId, item.id);
    addMessage(j.agent, j.adminId, { from: "system", text: `${t.title}: finished. The result is waiting for your approval in Approvals (${item.id}). Tell me here if anything needs correcting.`, at: now, jobId });
    n++;
  }
  return n;
}

interface Work { id: string; title: string; goal: string; result: string; reviewId: string; reviewStatus: string }

/** The agent's recent work that came from conversations. */
export function recentWork(slug: string, adminId: string, now: number): Work[] {
  const jobs = conversationJobs();
  return listTasks(slug)
    .filter((t) => jobs[t.id]?.adminId === adminId && t.status === "done" && now - (t.finishedAt ?? t.createdAt) < LOOKBACK_MS)
    .slice(0, 8)
    .map((t) => {
      const review = listApprovals(slug).find((a) => a.id === jobs[t.id].reviewId);
      return { id: t.id, title: t.title, goal: t.goal, result: t.result, reviewId: jobs[t.id].reviewId, reviewStatus: review?.status ?? "none" };
    });
}

export function correctionPrompt(history: string, newMessages: string, work: Work[], toolApprovals: string[]): string {
  return [
    "You are the background worker for an AI agent. A person has been talking with the agent. Decide ONLY whether their new message(s) ask for a change to work the agent already did.",
    `Work already done, newest first:\n${work.map((w) => `- ${w.id} "${w.title}" (approval: ${w.reviewStatus})\n  Result: ${clip(w.result, 400)}`).join("\n")}`,
    toolApprovals.length ? `Tool actions waiting for approval (these cannot be edited):\n${toolApprovals.map((t) => `- ${t}`).join("\n")}` : "",
    history ? `The conversation so far:\n${history}` : "",
    `Their new message(s):\n${newMessages}`,
    'Answer with one JSON object and nothing else: {"correction": true or false, "target": "<the job id the change applies to, or empty>", "instruction": "<what to change, in one or two sentences, from their words>", "reason": "<why you decided this, one sentence>"}. Set correction to true only when they clearly ask to change, redo, fix or adjust something already done. A question, thanks or a new request is false.',
  ].filter(Boolean).join("\n\n");
}

export interface Correction { correction: boolean; target: string; instruction: string; reason: string }
export function parseCorrection(text: string): Correction | null {
  const m = /\{[\s\S]*\}/.exec(text);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]) as Record<string, unknown>;
    return { correction: j.correction === true, target: typeof j.target === "string" ? j.target.trim() : "", instruction: typeof j.instruction === "string" ? j.instruction.trim().slice(0, 1000) : "", reason: typeof j.reason === "string" ? j.reason.trim().slice(0, 300) : "" };
  } catch { return null; }
}

export const revisionGoal = (w: Work, instruction: string): string =>
  [`A person asked for a correction to work you did earlier.`, `The original task:\n${w.goal}`, `Your earlier result:\n${clip(w.result, 3000)}`, `The correction they asked for:\n${instruction}`, `Redo the work with the correction applied. Give the complete corrected result, not only the changes.`].join("\n\n");

/** Step 2: read one conversation and make a correction if one was asked for. Returns what it did. */
async function readConversation(slug: string, adminId: string, now: number, deps: WorkerDeps): Promise<"corrected" | "none" | "skipped"> {
  const agent = getAgent(slug);
  const fresh = unreadByWorker(slug, adminId);
  if (!agent || !fresh.length) { markWorked(slug, adminId, now); return "none"; }
  // An agent with no model cannot read a conversation: its threads are marked read, and the gateway already answered with its status.
  if (agent.cls === "C" || agent.status === "paused") { markWorked(slug, adminId, now); return "skipped"; }
  const work = recentWork(slug, adminId, now);
  if (!work.length) { markWorked(slug, adminId, now); return "none"; } // nothing done yet that a correction could be about: no model call
  const toolApprovals = listApprovals(slug, "pending").filter((a) => a.run).slice(0, 5).map((a) => `${a.id}: ${a.action}`);
  const history = getThread(slug, adminId).messages.slice(-HISTORY_MESSAGES - fresh.length).filter((m) => !fresh.includes(m)).map((m) => `${m.from === "admin" ? "Person" : m.from === "agent" ? "Agent" : "Platform"}: ${m.text}`).join("\n");
  const ask = deps.model ? deps.model(slug) : agentModel(slug, "Reading the conversation", () => now, { noTools: true, outcome: "conversation worker" });
  let verdict: Correction | null;
  try {
    verdict = parseCorrection((await ask(correctionPrompt(history, fresh.map((m) => m.text).join("\n---\n"), work, toolApprovals), { maxTokens: 400 })).text);
  } catch (e) {
    if (e instanceof NeedsAdmin) return "skipped"; // no key or spend cap: try again later, the messages stay unread
    markWorked(slug, adminId, now); // a model that cannot answer is not retried forever
    return "skipped";
  }
  markWorked(slug, adminId, now);
  if (!verdict?.correction) return "none";

  const target = work.find((w) => w.id === verdict!.target);
  if (!target) {
    addMessage(slug, adminId, { from: "system", text: `I read your message and it looks like a correction, but I could not tell which finished work it is about (${work.map((w) => `${w.id} "${w.title}"`).join("; ")}). Say which one, and I will redo it.`, at: now });
    return "none";
  }
  const made = createTask(slug, { title: `Revise: ${target.title}`.slice(0, 100), goal: revisionGoal(target, verdict.instruction || fresh.map((m) => m.text).join("\n")) }, `${slug} (background worker)`, now, { source: "conversation", idempotencyKey: `revise:${target.id}:${fresh[fresh.length - 1].id}` });
  if (!made.ok) { addMessage(slug, adminId, { from: "system", text: `A correction was needed on "${target.title}" but I could not queue it: ${made.error}`, at: now }); return "skipped"; }
  rememberJob(made.task.id, slug, adminId);
  // The earlier result, if it is still waiting for approval, is superseded so nobody approves work that is about to be replaced.
  let note = "";
  if (target.reviewId && target.reviewStatus === "pending") { decideApproval(target.reviewId, "rejected", ACTOR(slug), `Superseded by a correction: ${verdict.instruction}`.slice(0, 280)); note = " The earlier result that was waiting for approval was rejected as superseded."; }
  addMessage(slug, adminId, { from: "system", text: `Correction understood: ${verdict.instruction || "see your message"}. I queued job ${made.task.id} to redo "${target.title}".${note} The corrected result will come to you for approval.`, at: now, jobId: made.task.id });
  return "corrected";
}

/** One pass of the worker: put finished work up for approval, then read every conversation that has something new. */
export async function runConversationWorker(deps: WorkerDeps = {}): Promise<WorkerReport> {
  const now = deps.now ?? Date.now();
  const r: WorkerReport = { reviewed: 0, threads: 0, corrections: 0, skipped: 0 };
  try { r.reviewed = submitFinishedWork(now); } catch { /* the worker never throws into the platform's clock */ }
  for (const t of threadsToWork().slice(0, MAX_THREADS_PER_TICK)) {
    r.threads++;
    try {
      const out = await readConversation(t.agent, t.adminId, now, deps);
      if (out === "corrected") r.corrections++; else if (out === "skipped") r.skipped++;
    } catch { r.skipped++; }
  }
  return r;
}
