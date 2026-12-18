// Long-running agent tasks. A task is a goal an agent works on over many steps and many minutes, possibly across server restarts.
// Three parts (see ./worker.ts for how they fit together):
//   1. Execution environment  — a worker the platform cron tick drives; one worker owns a task at a time through a LEASE that it keeps renewing.
//   2. Saving progress        — a LangGraph graph whose checkpoint is written after every step to the InsForge document store (./checkpointer.ts),
//                               plus the readable task row (plan, each step's result, events).
//   3. Recovery               — a task whose lease ran out (the server stopped) is queued again and LangGraph continues from its last checkpoint.

export type TaskStatus = "queued" | "running" | "paused" | "done" | "failed" | "cancelled";

export interface PlanStep { title: string; result: string; doneAt: number | null }

export interface TaskEvent { at: number; text: string }

export interface LongTask {
  id: string;
  agent: string;
  title: string;
  goal: string;
  status: TaskStatus;
  /** The ordered steps the agent planned. Empty until the planning step has run. */
  plan: PlanStep[];
  /** Number of steps finished. */
  done: number;
  /** The final answer once every step is done. */
  result: string;
  error: string;
  /** Times a worker started or resumed this task (a resume after an unexpected stop counts). */
  attempts: number;
  /** Failures in a row; reset by every step that finishes. */
  failures: number;
  resumes: number;
  /** Who is working on it, and until when that claim holds. A claim that is not renewed lets another worker take over. */
  lease: { owner: string; until: number; /** Which attempt holds it: a worker that was taken over cannot act any more even if it has the same name. */ attempt?: string } | null;
  heartbeatAt: number | null;
  /** Do not start before this time (back-off after a failure). */
  notBefore: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  events: TaskEvent[];
  createdAt: number;
  startedAt: number | null;
  updatedAt: number;
  finishedAt: number | null;
  createdBy: string;
  /** "admin" (started on the screen) or "agent" (the agent put it in the queue itself with task_enqueue). */
  source: "admin" | "agent" | "proactive" | "schedule" | "conversation";
  /** Higher goes first in the queue. 0 normal, 1 high. */
  priority: number;
  /** Same key + same agent = the same job: a second request returns the first instead of creating another. */
  idempotencyKey: string;
  /** The whole task may run for this long (counted from its first start). Past it, the task fails with "timed out". */
  timeoutMs: number;
  deadlineAt: number | null;
  /** The worker that has it now, or had it last. */
  workerId: string;
  /** The workspace the job works in (null = the agency's own). Tools that read the application's data see only this workspace's. */
  workspace: string | null;
  /** The attempt that holds the job now (att_…), or held it last. */
  attemptId: string;
  /** Every attempt at the job, oldest first (the last MAX_ATTEMPTS_KEPT): who worked on it, when, and how the turn ended. */
  attemptLog: AttemptRecord[];
  /** Set once, when the job succeeds. It is the proof that this job finished, and it never changes. */
  completion: Completion | null;
}

export interface AttemptRecord {
  id: string;
  worker: string;
  startedAt: number;
  endedAt: number | null;
  /** How the turn ended: "done", "queued" (time slice or retry), "paused", "failed", "lost" (cancelled or taken over), or "stopped" (the worker went away without saying). */
  outcome: string;
  /** Steps finished when the attempt began and when it ended: what this attempt added. */
  doneAtStart: number;
  doneAtEnd: number | null;
}

export interface Completion {
  id: string;
  at: number;
  attemptId: string;
  worker: string;
  steps: number;
  costUsd: number;
}
export const MAX_ATTEMPTS_KEPT = 30;

export const MAX_PLAN_STEPS = 12;
export const MAX_FAILURES = 4;
export const MAX_ACTIVE_TASKS_PER_AGENT = 5;
export const MAX_TASKS_KEPT = 200;
export const MAX_EVENTS = 60;
export const MAX_GOAL_CHARS = 4000;
export const MAX_RESULT_CHARS = 8000;
/** A worker claims a task for this long and renews it at every step and every HEARTBEAT_MS. Past it, the task counts as stopped. */
export const LEASE_MS = 90_000;
export const HEARTBEAT_MS = 20_000;
/** One tick works on tasks for at most this long, then lets go; the next tick continues from the checkpoint. */
export const TICK_BUDGET_MS = 50_000;
/** Checkpoints kept per task (older ones are dropped, so a task that runs for days does not grow without end). */
export const CHECKPOINTS_KEPT = 6;

/** Whole-task time limit: default and largest an admin or an agent can ask for. */
export const DEFAULT_TIMEOUT_MS = 6 * 3_600_000;
export const MAX_TIMEOUT_MS = 24 * 3_600_000;
/** One step (one model call, with its tool calls) may take this long; past it the step counts as failed and is retried. */
export const STEP_TIMEOUT_MS = 120_000;
/** A task taken over this many times after its worker stopped is a "poison" job: it keeps killing workers, so it is failed instead of taken again. */
export const MAX_RESUMES = 12;
/** An agent works on one job at a time; its other jobs wait in its queue. */
export const MAX_RUNNING_PER_AGENT = 1;
/** Background workers per server, how often an idle worker looks for work, and how long one turn on a job may last before the worker lets go (progress is saved). */
export const DEFAULT_WORKERS = 2;
export const WORKER_POLL_MS = 5_000;
export const WORKER_TURN_MS = 5 * 60_000;
/** A worker that has not been seen for this long counts as gone. */
export const WORKER_ALIVE_MS = 30_000;
/** Side-effecting tool calls remembered per task (the action ledger). */
export const MAX_LEDGER = 200;
