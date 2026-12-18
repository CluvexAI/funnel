// The execution environment for long tasks, and how they recover.
//
//   Who runs it    The platform cron tick (lib/cron/tick.ts, every minute) calls runLongTaskTick; "Start" on the admin screen also starts the task at once
//                  in the background. Both go through runLongTask, which takes a LEASE on the task first, so two workers never run the same task.
//   What is saved  LangGraph writes a checkpoint after every step to the InsForge store (checkpointer.ts); the readable plan, step results and
//                  events are saved on the task row as they happen.
//   When it breaks If the server stops, the lease is not renewed and lapses; the next tick queues the task again (recoverStalled) and the graph
//                  continues from its last checkpoint, so finished steps are not repeated. A step that fails is retried after a growing pause, and
//                  the task is marked failed only after MAX_FAILURES in a row. A task is paused (not failed) when an admin must act: spend cap, no key.
//
// Server only.

import { notifyAdmins } from "../notify/emit";
import { randomUUID } from "node:crypto";
import { masterPaused, getAgent } from "../store";
import { recordAgentRun, runtimeEnabled } from "../runtime";
import { StoreCheckpointSaver } from "./checkpointer";
import { agentModel, NeedsAdmin } from "./agent-model";
import { buildGraph, TurnOver, type ModelFn } from "./graph";
import { addEvent, addUsage, claimTask, dropActions, dropCheckpoints, getTask, noteFailure, recoverStalled, releaseTask, renewLease, runnableTasks, saveStepResult, setPlan, timeOutTask } from "./store";
import { runInWorkspace } from "@/lib/workspace-context";
import { runInTask, type TaskContext } from "./task-context";
import { HEARTBEAT_MS, MAX_FAILURES, STEP_TIMEOUT_MS, TICK_BUDGET_MS } from "./types";

/** This process. A task claimed by an earlier process that no longer exists is simply one whose lease lapsed. */
export const WORKER_ID = `w${process.pid}-${randomUUID().slice(0, 8)}`;

export interface WorkerDeps {
  /** Replaces the agent's real model call (tests). */
  model?: (slug: string, title: string) => ModelFn;
  now?: () => number;
  owner?: string;
  /** How long this turn may run before it stops between steps and lets the next tick continue. */
  budgetMs?: number;
  /** One step may take this long (default STEP_TIMEOUT_MS). */
  stepTimeoutMs?: number;
}

export type TurnResult = "done" | "queued" | "failed" | "paused" | "skipped" | "lost";

/** Pause before a failed task is tried again: 30 s, 1 min, 2 min, … up to 10 min. */
export const backoffMs = (failures: number): number => Math.min(10 * 60_000, 30_000 * 2 ** Math.max(0, failures - 1));

export async function runLongTask(id: string, deps: WorkerDeps = {}): Promise<TurnResult> {
  const now = deps.now ?? Date.now;
  const owner = deps.owner ?? WORKER_ID;
  const task = getTask(id);
  if (!task) return "skipped";
  const agent = getAgent(task.agent);
  if (!deps.model && (!runtimeEnabled() || masterPaused() || agent?.status === "paused")) return "skipped";

  const claimed = claimTask(id, owner, now());
  if (!claimed) return "skipped";
  const attempt = claimed.attemptId; // this worker's turn on the job: every renew and release must carry it
  if (!agent) { releaseTask(id, owner, "failed", now(), { error: "The agent does not exist any more.", event: "The agent does not exist any more.", attempt }); return "failed"; }

  const deadline = now() + (deps.budgetMs ?? TICK_BUDGET_MS);
  const saver = new StoreCheckpointSaver(id);
  const resuming = saver.hasCheckpoint;
  const raw = (deps.model ?? ((slug, title) => agentModel(slug, title, now)))(task.agent, task.title);
  // A step that hangs must not hold the job: past its time limit it counts as a failed step, and the retry rules take over.
  const stepMs = deps.stepTimeoutMs ?? STEP_TIMEOUT_MS;
  const model: ModelFn = (user, o) => withTimeout(raw(user, o), stepMs, `The step took longer than ${Math.round(stepMs / 1000)} seconds.`);
  const ctx: TaskContext = { taskId: id, agent: task.agent, label: "plan" };
  // A model call can take close to a minute: keep the lease alive meanwhile.
  const beat = setInterval(() => { renewLease(id, owner, now(), attempt); }, HEARTBEAT_MS);
  beat.unref?.();

  try {
    const graph = buildGraph({
      model,
      guard: () => renewLease(id, owner, now(), attempt),
      timeLeft: () => now() < deadline,
      expired: () => { const d = getTask(id)?.deadlineAt; return d != null && now() > d; },
      enter: (label) => { ctx.label = label; },
      onPlan: (titles) => { setPlan(id, titles, now()); },
      onStep: (i, result, u) => { saveStepResult(id, i, result, now()); addUsage(id, u, now()); },
      onUsage: (u) => { addUsage(id, u, now()); },
    }, saver);
    const out = await runInWorkspace(task.workspace, () => runInTask(ctx, () => graph.invoke(resuming ? null : { goal: task.goal }, { configurable: { thread_id: id }, recursionLimit: 60 })));
    const result = (out?.final || out?.notes?.[out.notes.length - 1] || "").trim();
    const after = releaseTask(id, owner, "done", now(), { result, error: "", event: "All steps finished. The task is done.", attempt });
    if (after) {
      dropCheckpoints(id); dropActions(id);
      // One line in the agent's run log that names the job, the attempt and the completion, so the finished work can be found from any of the three ids.
      try { recordAgentRun(task.agent, { input: `Long task "${task.title.slice(0, 80)}" (${id}) finished`, output: `Completion ${after.completion?.id ?? ""} by attempt ${attempt}, ${after.plan.length} steps.`, ok: true, engine: "rules", outcome: "long task completed" }); } catch { /* logging never stops a task */ }
    }
    return after ? "done" : "lost";
  } catch (e) {
    if (e instanceof TurnOver) {
      // Out of time: the job fails, but its checkpoints and action ledger stay, so Retry continues without repeating anything.
      if (e.why === "deadline") { timeOutTask(id, now()); return "failed"; }
      if (e.why === "lost") { if (getTask(id)?.status === "cancelled") { dropCheckpoints(id); dropActions(id); } return "lost"; } // paused, cancelled or taken over: whoever did that already set the status
      releaseTask(id, owner, "queued", now(), { event: "Time slice used. Progress is saved; the next worker continues from here.", attempt });
      return "queued";
    }
    if (e instanceof NeedsAdmin) {
      releaseTask(id, owner, "paused", now(), { error: e.message, event: `Paused: ${e.message}`, attempt });
      notifyAdmins(task.agent, "job.paused", task.title, e.message, undefined, undefined, now());
      return "paused";
    }
    const msg = e instanceof Error ? e.message : String(e);
    const t = noteFailure(id, msg, now());
    if (t && t.failures >= MAX_FAILURES) {
      releaseTask(id, owner, "failed", now(), { error: msg, event: `Failed after ${t.failures} tries in a row. Fix the cause, then use Retry; the saved steps are kept.`, attempt });
      return "failed";
    }
    releaseTask(id, owner, "queued", now(), { error: msg, notBefore: now() + backoffMs(t?.failures ?? 1), event: `Will try again in ${Math.round(backoffMs(t?.failures ?? 1) / 1000)} seconds.`, attempt });
    return "queued";
  } finally {
    clearInterval(beat);
  }
}

export interface LongTaskReport { recovered: number; ran: number; done: number; failed: number; paused: number }

/** The cron tick: bring back tasks whose worker died, then work on queued ones until this tick's time is used up. */
export async function runLongTaskTick(now: number = Date.now(), deps: WorkerDeps = {}): Promise<LongTaskReport> {
  const report: LongTaskReport = { recovered: 0, ran: 0, done: 0, failed: 0, paused: 0 };
  if (!deps.model && (!runtimeEnabled() || masterPaused())) return report;
  report.recovered = recoverStalled(now).length;
  const stop = now + (deps.budgetMs ?? TICK_BUDGET_MS);
  for (const t of runnableTasks(now)) {
    const clock = deps.now ?? Date.now;
    const left = stop - (deps.now ? clock() : Date.now());
    if (left < 5_000) break;
    const r = await runLongTask(t.id, { ...deps, budgetMs: left });
    if (r === "skipped" || r === "lost") continue;
    report.ran++;
    if (r === "done") report.done++;
    if (r === "failed") report.failed++;
    if (r === "paused") report.paused++;
  }
  return report;
}

/** "Start now" from the admin screen: run the task in the background without waiting for the next tick. Never throws. */
export function startInBackground(id: string, deps: WorkerDeps = {}): void {
  void runLongTask(id, { budgetMs: 8 * 60_000, ...deps }).catch((e) => { try { addEvent(id, `The worker crashed: ${e instanceof Error ? e.message : String(e)}`, Date.now()); } catch { /* nothing left to do */ } });
}

/** Rejects when the work takes longer than `ms`. The work itself is not stopped (a model call has its own time limit); its late answer is ignored. */
function withTimeout<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(message)), ms);
    t.unref?.();
    work.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}
