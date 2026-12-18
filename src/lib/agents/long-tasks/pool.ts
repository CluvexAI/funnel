// The background workers. Each worker is a loop in this server process: look at the queue, take the next job whose agent is free, work on it for one
// turn (progress is saved at every step), let go, repeat. Several workers run side by side, so different agents' jobs run at the same time while each
// agent still does one job at a time.
//
// When a worker stops (it crashed, or the whole server restarted) the job it held is not renewed, its claim lapses, and the next free worker takes the job
// over and continues from its last checkpoint (recoverStalled + claimTask in ./store.ts). The platform cron tick does the same job as a fallback
// (./worker.ts runLongTaskTick), so jobs also move on a server that only runs when the tick is called.
// Turn off with AGENT_WORKERS=0; set how many with AGENT_WORKERS=<n> (default 2, at most 8). Server only.

import { masterPaused } from "../store";
import { runtimeEnabled } from "../runtime";
import { runLongTask, WORKER_ID, type TurnResult, type WorkerDeps } from "./worker";
import { recoverStalled, runnableTasks } from "./store";
import { DEFAULT_WORKERS, WORKER_POLL_MS, WORKER_TURN_MS } from "./types";
import { registerWorker, retireWorker, workerSeen, workerTurnDone } from "./workers";

/** How many workers this server runs. */
export function workerCount(env: string | undefined = process.env.AGENT_WORKERS): number {
  if (env == null || env.trim() === "") return DEFAULT_WORKERS;
  const n = Math.floor(Number(env));
  return Number.isFinite(n) ? Math.max(0, Math.min(8, n)) : DEFAULT_WORKERS;
}

/**
 * One pass of one worker: take the next job it may take and work on it for a turn. Returns what happened, or "idle" when there was nothing to do.
 * Exported so a test can drive workers by hand.
 */
export async function workOnce(workerId: string, deps: WorkerDeps = {}): Promise<TurnResult | "idle"> {
  const now = deps.now ?? Date.now;
  workerSeen(workerId, now());
  if (!deps.model && (!runtimeEnabled() || masterPaused())) return "idle";
  recoverStalled(now());
  for (const t of runnableTasks(now())) {
    workerSeen(workerId, now(), { taskId: t.id, agent: t.agent });
    const r = await runLongTask(t.id, { budgetMs: WORKER_TURN_MS, ...deps, owner: workerId });
    if (r === "skipped") continue; // somebody else took it first, or it is not time yet: look at the next one
    workerTurnDone(workerId);
    workerSeen(workerId, now(), { taskId: null, agent: null });
    return r;
  }
  workerSeen(workerId, now(), { taskId: null, agent: null });
  return "idle";
}

const KEY = Symbol.for("cluvex.longTaskPool");
type Pool = { stops: (() => void)[] };

/** Starts the workers (once per process). Safe to call again: it does nothing the second time. */
export function startWorkerPool(): void {
  const g = globalThis as unknown as Record<symbol, Pool | undefined>;
  if (g[KEY] || process.env.VITEST || process.env.NODE_ENV === "test") return;
  const n = workerCount();
  const pool: Pool = (g[KEY] = { stops: [] });
  for (let i = 1; i <= n; i++) {
    const id = `${WORKER_ID}-${i}`;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    registerWorker(id, Date.now());
    const loop = async (): Promise<void> => {
      if (stopped) return;
      let next = WORKER_POLL_MS;
      try {
        const r = await workOnce(id);
        if (r !== "idle") next = 500; // there may be more waiting: do not sleep long after real work
      } catch (e) {
        // A worker that hits an error keeps going; its job's claim lapses and another worker takes over if it was holding one.
        workerSeen(id, Date.now(), { lastError: e instanceof Error ? e.message.slice(0, 200) : "error", taskId: null, agent: null });
      }
      if (!stopped) { timer = setTimeout(() => void loop(), next); timer.unref?.(); }
    };
    // Stagger the start so the workers do not all look at the queue in the same instant.
    timer = setTimeout(() => void loop(), 1000 * i);
    timer.unref?.();
    pool.stops.push(() => { stopped = true; if (timer) clearTimeout(timer); retireWorker(id); });
  }
}

export function stopWorkerPool(): void {
  const g = globalThis as unknown as Record<symbol, Pool | undefined>;
  g[KEY]?.stops.forEach((s) => s());
  g[KEY] = undefined;
}

/** True while this server has background workers running (so a new job is picked up by one of them without anything starting it by hand). */
export const poolRunning = (): boolean => !!(globalThis as unknown as Record<symbol, Pool | undefined>)[KEY];
