// Stores for long-running agent tasks: the readable task rows, and (separately, because they are large) the LangGraph checkpoints.
// Both are InsForge documents through docIO, so a task survives a server restart; with no InsForge they fall back to .data/*.json.
// Everything here is synchronous and runs inside one process, so a read-change-write is atomic: that is what makes the lease safe.

import { notifyAdmins } from "../notify/emit";
import { docIO } from "@/lib/insforge/doc-store";
import { createHash } from "node:crypto";
import { getAgent } from "../store";
import { newId } from "./ids";
import { CHECKPOINTS_KEPT, DEFAULT_TIMEOUT_MS, LEASE_MS, MAX_ACTIVE_TASKS_PER_AGENT, MAX_ATTEMPTS_KEPT, MAX_EVENTS, MAX_GOAL_CHARS, MAX_LEDGER, MAX_RESUMES, MAX_RUNNING_PER_AGENT, MAX_TASKS_KEPT, MAX_TIMEOUT_MS, type AttemptRecord, type LongTask, type TaskStatus } from "./types";

interface TaskDoc { tasks: LongTask[] }
const tasksIO = docIO("agent-long-tasks", "AGENT_LONG_TASKS_PATH", "agent-long-tasks.json");
const checkpointsIO = docIO("agent-long-task-checkpoints", "AGENT_LONG_TASK_CHECKPOINTS_PATH", "agent-long-task-checkpoints.json");

/** A task saved before a field existed gets that field's empty value, so older rows keep working. */
const normalise = (t: LongTask): LongTask => ({ ...t, attemptId: t.attemptId ?? "", attemptLog: Array.isArray(t.attemptLog) ? t.attemptLog : [], completion: t.completion ?? null, workerId: t.workerId ?? "", source: t.source ?? "admin", workspace: t.workspace ?? null, priority: t.priority ?? 0, idempotencyKey: t.idempotencyKey ?? "", timeoutMs: t.timeoutMs ?? 6 * 3_600_000, deadlineAt: t.deadlineAt ?? null });
const load = (): TaskDoc => {
  const d = tasksIO.read() as Partial<TaskDoc> | null;
  return { tasks: Array.isArray(d?.tasks) ? d.tasks.map(normalise) : [] };
};
const save = (d: TaskDoc): void => {
  // Finished tasks are dropped oldest first once there are too many; unfinished ones are never dropped.
  if (d.tasks.length > MAX_TASKS_KEPT) {
    const open = (t: LongTask) => t.status === "queued" || t.status === "running" || t.status === "paused";
    const closed = d.tasks.filter((t) => !open(t)).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, Math.max(0, MAX_TASKS_KEPT - d.tasks.filter(open).length));
    const keep = new Set([...d.tasks.filter(open), ...closed].map((t) => t.id));
    d.tasks = d.tasks.filter((t) => keep.has(t.id));
  }
  tasksIO.write(d);
};

const OPEN: TaskStatus[] = ["queued", "running", "paused"];
const note = (t: LongTask, text: string, now: number): void => { t.events.push({ at: now, text: text.slice(0, 300) }); if (t.events.length > MAX_EVENTS) t.events.splice(0, t.events.length - MAX_EVENTS); };

/** Ends the attempt that is still open, if there is one. */
function closeAttempt(t: LongTask, outcome: string, now: number): void {
  const a = t.attemptLog[t.attemptLog.length - 1];
  if (a && a.endedAt == null) { a.endedAt = now; a.outcome = outcome; a.doneAtEnd = t.done; }
}

/** Changes one task and saves it. Returns the task after the change, or null when it does not exist. */
function mutate(id: string, now: number, fn: (t: LongTask) => void): LongTask | null {
  const d = load();
  const t = d.tasks.find((x) => x.id === id);
  if (!t) return null;
  fn(t);
  t.updatedAt = now;
  save(d);
  return structuredClone(t);
}

export const listTasks = (agent?: string): LongTask[] => load().tasks.filter((t) => !agent || t.agent === agent).sort((a, b) => b.createdAt - a.createdAt);
/** The job a completion id belongs to: proof that it finished. Null for an id nobody was given. */
export const findByCompletion = (completionId: string): LongTask | null => load().tasks.find((t) => t.completion?.id === completionId) ?? null;
export const getTask = (id: string): LongTask | null => load().tasks.find((t) => t.id === id) ?? null;

export interface CreateOptions { priority?: number; idempotencyKey?: string; timeoutMs?: number; source?: LongTask["source"]; workspace?: string | null }
export type CreateResult = { ok: true; task: LongTask; duplicate: boolean } | { ok: false; error: string };

/**
 * Puts a job in the queue. Idempotent: with an explicit key, a second request with the same key for the same agent returns the first job (whatever its
 * state) instead of making another. Without a key, one is made from the goal, and it only matches a job that is still unfinished, so the same goal can be
 * asked again once the first run is over.
 */
export function createTask(agent: string, input: { title: string; goal: string }, createdBy: string, now: number, o: CreateOptions = {}): CreateResult {
  // Whatever starts the job (the screen, an agent, a script), only an agent that has a model can have one: a rules agent has nothing that could do the steps.
  const who = getAgent(agent);
  if (!who) return { ok: false, error: "That agent doesn't exist." };
  if (who.cls === "C") return { ok: false, error: "This agent runs on rules and has no model, so it cannot work on a long task." };
  const goal = input.goal.replace(/\r\n/g, "\n").trim();
  const title = (input.title.trim() || goal.split("\n")[0]).slice(0, 120);
  if (!goal) return { ok: false, error: "Write the goal the agent should work towards." };
  if (goal.length > MAX_GOAL_CHARS) return { ok: false, error: `Keep the goal under ${MAX_GOAL_CHARS} characters.` };
  const explicit = (o.idempotencyKey ?? "").trim().slice(0, 120);
  const key = explicit || `goal:${createHash("sha256").update(`${agent}\n${goal.toLowerCase().replace(/\s+/g, " ")}`).digest("hex").slice(0, 24)}`;
  const d = load();
  const same = d.tasks.find((t) => t.agent === agent && t.idempotencyKey === key && (explicit || OPEN.includes(t.status)));
  if (same) return { ok: true, task: structuredClone(same), duplicate: true };
  if (d.tasks.filter((t) => t.agent === agent && OPEN.includes(t.status)).length >= MAX_ACTIVE_TASKS_PER_AGENT) return { ok: false, error: `This agent already has ${MAX_ACTIVE_TASKS_PER_AGENT} unfinished long tasks. Cancel or finish one first.` };
  const t: LongTask = {
    id: newId("job", now, (x) => d.tasks.some((t) => t.id === x)), agent, title, goal, status: "queued", plan: [], done: 0, result: "", error: "", attempts: 0, failures: 0, resumes: 0, lease: null, heartbeatAt: null, notBefore: 0,
    tokensIn: 0, tokensOut: 0, costUsd: 0, events: [], createdAt: now, startedAt: null, updatedAt: now, finishedAt: null, createdBy,
    source: o.source ?? "admin", priority: Math.max(0, Math.min(9, Math.round(o.priority ?? 0))), idempotencyKey: key,
    timeoutMs: Math.max(60_000, Math.min(MAX_TIMEOUT_MS, Math.round(o.timeoutMs ?? DEFAULT_TIMEOUT_MS))), deadlineAt: null, workerId: "", workspace: o.workspace ?? null, attemptId: "", attemptLog: [], completion: null,
  };
  note(t, o.source === "agent" ? `The agent put this job in the queue (${createdBy}).` : o.source === "conversation" ? `Started from a conversation with an admin (${createdBy}). When it finishes, the result is put up for approval.` : o.source === "proactive" || o.source === "schedule" ? `The agent woke up and queued this job (${createdBy}).` : "Job put in the queue.", now);
  d.tasks.push(t);
  save(d);
  return { ok: true, task: structuredClone(t), duplicate: false };
}

/** The agent already has a job being worked on right now (a live claim): its other jobs wait. */
const busy = (d: TaskDoc, agent: string, now: number, except: string): boolean =>
  d.tasks.filter((t) => t.agent === agent && t.id !== except && t.status === "running" && t.lease && t.lease.until > now).length >= MAX_RUNNING_PER_AGENT;

/** Takes the task for `owner`: only when it is queued (or running with a lapsed claim), not waiting out a back-off, and its agent is not busy with another job. Null otherwise. */
export function claimTask(id: string, owner: string, now: number): LongTask | null {
  const d = load();
  const t = d.tasks.find((x) => x.id === id);
  if (!t) return null;
  const lapsed = t.status === "running" && (!t.lease || t.lease.until <= now);
  if (!(t.status === "queued" || lapsed) || t.notBefore > now) return null;
  if (busy(d, t.agent, now, id)) return null;
  // Out of time, or a job that keeps killing its workers: it ends here instead of being taken again.
  if (t.deadlineAt != null && now > t.deadlineAt) { endTask(t, "failed", `Timed out: it ran longer than the ${Math.round(t.timeoutMs / 60_000)} minutes allowed.`, now); save(d); return null; }
  if (t.resumes >= MAX_RESUMES) { endTask(t, "failed", `Stopped: ${t.resumes} workers in a row stopped while working on it, so something in this job keeps crashing them.`, now); save(d); return null; }
  const resumed = t.attempts > 0;
  closeAttempt(t, "stopped", now); // an attempt still open here belongs to a worker that went away
  const attempt: AttemptRecord = { id: newId("att", now, (x) => t.attemptLog.some((a) => a.id === x)), worker: owner, startedAt: now, endedAt: null, outcome: "", doneAtStart: t.done, doneAtEnd: null };
  t.attemptLog.push(attempt);
  if (t.attemptLog.length > MAX_ATTEMPTS_KEPT) t.attemptLog.splice(0, t.attemptLog.length - MAX_ATTEMPTS_KEPT);
  t.attemptId = attempt.id;
  t.status = "running";
  t.lease = { owner, until: now + LEASE_MS, attempt: attempt.id };
  t.heartbeatAt = now;
  t.workerId = owner;
  t.attempts += 1;
  if (resumed) t.resumes += 1;
  t.startedAt ??= now;
  t.deadlineAt ??= now + t.timeoutMs;
  t.updatedAt = now;
  note(t, resumed ? `Worker ${owner} took the job over (attempt ${attempt.id}) and continues from the last saved step (${t.done} of ${t.plan.length || "?"} done).` : `Worker ${owner} started the job (attempt ${attempt.id}).`, now);
  save(d);
  return structuredClone(t);
}

function endTask(t: LongTask, status: "failed" | "done" | "cancelled", reason: string, now: number): void {
  closeAttempt(t, status, now);
  t.status = status; t.lease = null; t.finishedAt = now; t.updatedAt = now;
  if (status === "failed") t.error = reason.slice(0, 500);
  note(t, reason, now);
  if (status === "done") notifyAdmins(t.agent, "job.done", t.title, t.result ? t.result.slice(0, 300) : "", undefined, undefined, now);
  else if (status === "failed") notifyAdmins(t.agent, "job.failed", t.title, reason, undefined, undefined, now);
}

/** Fails a task that ran past its deadline (called by a worker when it notices). */
export const timeOutTask = (id: string, now: number): LongTask | null =>
  mutate(id, now, (t) => { if (t.status === "running" || t.status === "queued") endTask(t, "failed", `Timed out: it ran longer than the ${Math.round(t.timeoutMs / 60_000)} minutes allowed. The saved steps are kept; Retry gives it a fresh time limit.`, now); });

/** Extends the claim. False when the task is no longer this worker's (cancelled, paused, or taken over): the worker must stop. */
export function renewLease(id: string, owner: string, now: number, attempt?: string): boolean {
  const d = load();
  const t = d.tasks.find((x) => x.id === id);
  // The attempt id is the fence: a worker that was replaced (it stalled, another took over) has an old attempt id and can no longer act, even under the same name.
  if (!t || t.status !== "running" || t.lease?.owner !== owner || (attempt != null && t.lease.attempt !== attempt)) return false;
  t.lease = { owner, until: now + LEASE_MS, attempt: t.lease.attempt };
  t.heartbeatAt = now;
  save(d);
  return true;
}

/** Saves the plan (step titles only). */
export const setPlan = (id: string, titles: string[], now: number): LongTask | null =>
  mutate(id, now, (t) => { t.plan = titles.map((title) => ({ title, result: "", doneAt: null })); note(t, `Plan saved: ${titles.length} step${titles.length === 1 ? "" : "s"}.`, now); });

export const saveStepResult = (id: string, index: number, result: string, now: number): LongTask | null =>
  mutate(id, now, (t) => {
    const s = t.plan[index];
    if (!s) return;
    s.result = result.slice(0, 4000);
    s.doneAt = now;
    t.done = t.plan.filter((x) => x.doneAt != null).length;
    t.failures = 0;
    note(t, `Step ${index + 1} of ${t.plan.length} finished: ${s.title}`, now);
  });

export const addUsage = (id: string, u: { tokensIn: number; tokensOut: number; costUsd: number }, now: number): LongTask | null =>
  mutate(id, now, (t) => { t.tokensIn += u.tokensIn; t.tokensOut += u.tokensOut; t.costUsd = Math.round((t.costUsd + u.costUsd) * 1e6) / 1e6; });

export const addEvent = (id: string, text: string, now: number): LongTask | null => mutate(id, now, (t) => note(t, text, now));

/** Ends a worker's turn. `to` is where the task goes next: queued (continue later), done, failed, paused. Only the owner of the claim can do it. */
export function releaseTask(id: string, owner: string, to: TaskStatus, now: number, o: { result?: string; error?: string; notBefore?: number; event?: string; attempt?: string } = {}): LongTask | null {
  const d = load();
  const t = d.tasks.find((x) => x.id === id);
  if (!t || t.lease?.owner !== owner || (o.attempt != null && t.lease.attempt !== o.attempt)) return null;
  // A cancel or pause that arrived while the worker was busy wins over "queued".
  const wasRunning = t.status === "running";
  if (wasRunning) t.status = to;
  closeAttempt(t, wasRunning ? to : "lost", now);
  // The completion id: made once, by the attempt that finished the job. A second finish (a worker that was slow to notice) finds it already there and changes nothing.
  if (wasRunning && to === "done" && !t.completion) {
    t.completion = { id: newId("cmp", now, (x) => d.tasks.some((y) => y.completion?.id === x)), at: now, attemptId: t.attemptId, worker: owner, steps: t.plan.length, costUsd: t.costUsd };
    note(t, `Completed. Completion id ${t.completion.id} (attempt ${t.attemptId}).`, now);
  }
  t.lease = null;
  t.updatedAt = now;
  if (o.result != null) t.result = o.result.slice(0, 8000);
  if (o.error != null) t.error = o.error.slice(0, 500);
  if (o.notBefore != null) t.notBefore = o.notBefore;
  if (t.status === "done" || t.status === "failed" || t.status === "cancelled") t.finishedAt = now;
  if (o.event) note(t, o.event, now);
  save(d);
  return structuredClone(t);
}

export const noteFailure = (id: string, error: string, now: number): LongTask | null =>
  mutate(id, now, (t) => { t.failures += 1; t.error = error.slice(0, 500); note(t, `A step failed (${t.failures} in a row): ${error.slice(0, 160)}`, now); });

/** Owner controls (admin screen). They change the row only; a running worker notices at its next step because its lease no longer matches. */
export function controlTask(id: string, action: "pause" | "resume" | "cancel" | "retry", now: number): { ok: true; task: LongTask } | { ok: false; error: string } {
  const t = getTask(id);
  if (!t) return { ok: false, error: "That task does not exist." };
  const st = t.status;
  if (action === "pause") {
    if (st !== "queued" && st !== "running") return { ok: false, error: "Only a waiting or running task can be paused." };
    return { ok: true, task: mutate(id, now, (x) => { closeAttempt(x, "lost", now); x.status = "paused"; x.lease = null; note(x, "Paused by an admin. The saved progress is kept.", now); })! };
  }
  if (action === "resume") {
    if (st !== "paused") return { ok: false, error: "Only a paused task can be resumed." };
    return { ok: true, task: mutate(id, now, (x) => { x.status = "queued"; x.notBefore = 0; note(x, "Resumed by an admin.", now); })! };
  }
  if (action === "retry") {
    if (st !== "failed") return { ok: false, error: "Only a failed task can be retried." };
    return { ok: true, task: mutate(id, now, (x) => { x.status = "queued"; x.failures = 0; x.error = ""; x.notBefore = 0; x.finishedAt = null; x.deadlineAt = null; x.resumes = 0; note(x, "Retried by an admin; continues from the last saved step.", now); })! };
  }
  if (st === "done" || st === "cancelled") return { ok: false, error: "That task is already finished." };
  dropCheckpoints(id);
  dropActions(id);
  return { ok: true, task: mutate(id, now, (x) => { closeAttempt(x, "lost", now); x.status = "cancelled"; x.lease = null; x.finishedAt = now; note(x, "Cancelled by an admin.", now); })! };
}

/**
 * Recovery. A running task whose claim lapsed means its worker died (crash, restart, deploy): put it back in the queue. LangGraph then continues
 * from the last checkpoint, so the steps already finished are not repeated. Returns the ids put back.
 */
export function recoverStalled(now: number): string[] {
  const d = load();
  const back: string[] = [];
  for (const t of d.tasks) {
    if (t.status !== "running" || (t.lease && t.lease.until > now)) continue;
    closeAttempt(t, "stopped", now);
    t.status = "queued";
    t.lease = null;
    t.updatedAt = now;
    note(t, `The worker stopped without finishing (no sign of life since ${new Date(t.heartbeatAt ?? t.updatedAt).toISOString()}). Queued again to continue from the last saved step.`, now);
    back.push(t.id);
  }
  if (back.length) save(d);
  return back;
}

/** The queue: jobs a worker may start now, highest priority first, then oldest. A job whose agent is busy with another one is not offered. */
export function runnableTasks(now: number): LongTask[] {
  const d = load();
  return d.tasks.filter((t) => t.status === "queued" && t.notBefore <= now && !busy(d, t.agent, now, t.id)).sort((a, b) => b.priority - a.priority || a.createdAt - b.createdAt);
}

/** Where a queued job stands: 1 = next. 0 when it is not waiting. */
export function queuePosition(id: string, now: number): number {
  const q = runnableTasks(now);
  const i = q.findIndex((t) => t.id === id);
  return i + 1;
}

// ---- The action ledger: what a job already did, so that a step that runs again does not do it again ----

export interface LedgerEntry { status: "started" | "done" | "failed"; tool: string; text: string; at: number }
interface LedgerDoc { tasks: Record<string, Record<string, LedgerEntry>> }
const ledgerIO = docIO("agent-task-actions", "AGENT_TASK_ACTIONS_PATH", "agent-task-actions.json");
const loadLedger = (): LedgerDoc => { const d = ledgerIO.read() as Partial<LedgerDoc> | null; return { tasks: d && typeof d.tasks === "object" && d.tasks ? d.tasks : {} }; };

/** One tool call's identity inside a job: the same job, step, tool and arguments is the same action. */
export function actionKey(taskId: string, label: string, tool: string, args: unknown): string {
  const stable = (v: unknown): unknown => Array.isArray(v) ? v.map(stable) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, stable(x)])) : v;
  return createHash("sha256").update(`${taskId}\n${label}\n${tool}\n${JSON.stringify(stable(args))}`).digest("hex").slice(0, 32);
}
export const getAction = (taskId: string, key: string): LedgerEntry | null => { const e = loadLedger().tasks[taskId]?.[key]; return e ? { ...e } : null; };
export function putAction(taskId: string, key: string, e: LedgerEntry): void {
  const d = loadLedger();
  const m = (d.tasks[taskId] ??= {});
  m[key] = { ...e, text: e.text.slice(0, 600) };
  const keys = Object.keys(m);
  if (keys.length > MAX_LEDGER) for (const k of keys.sort((a, b) => m[a].at - m[b].at).slice(0, keys.length - MAX_LEDGER)) delete m[k];
  ledgerIO.write(d);
}
export const listActions = (taskId: string): LedgerEntry[] => Object.values(loadLedger().tasks[taskId] ?? {}).sort((a, b) => a.at - b.at);
export function dropActions(taskId: string): void { const d = loadLedger(); if (taskId in d.tasks) { delete d.tasks[taskId]; ledgerIO.write(d); } }

// ---- LangGraph checkpoints ----

export interface CheckpointBlob { storage: unknown; writes: unknown; savedAt: number }
interface CpDoc { threads: Record<string, CheckpointBlob> }
const loadCp = (): CpDoc => { const d = checkpointsIO.read() as Partial<CpDoc> | null; return { threads: d && typeof d.threads === "object" && d.threads ? d.threads : {} }; };

export const readCheckpoints = (id: string): CheckpointBlob | null => Object.prototype.hasOwnProperty.call(loadCp().threads, id) ? loadCp().threads[id] : null;
export function writeCheckpoints(id: string, blob: CheckpointBlob): void { const d = loadCp(); d.threads[id] = blob; checkpointsIO.write(d); }
export function dropCheckpoints(id: string): void { const d = loadCp(); if (id in d.threads) { delete d.threads[id]; checkpointsIO.write(d); } }
export const checkpointCount = (id: string): number => { const b = readCheckpoints(id); return b ? Object.keys((b.storage as Record<string, Record<string, object>>)?.[id]?.[""] ?? {}).length : 0; };

export { CHECKPOINTS_KEPT };
