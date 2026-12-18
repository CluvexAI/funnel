// The registry of background workers in this server process: who they are, whether they are alive, and what each is working on.
// It lives in memory on purpose: a worker that died with the process must not look alive. A task's claim (its lease) is what decides who owns a job;
// this is only for showing the workers on the screen and for the pool to know its own loops.

import { WORKER_ALIVE_MS } from "./types";

export interface WorkerInfo { id: string; startedAt: number; seenAt: number; taskId: string | null; agent: string | null; turns: number; lastError: string }
const KEY = Symbol.for("cluvex.longTaskWorkers");
const reg = (): Map<string, WorkerInfo> => { const g = globalThis as unknown as Record<symbol, Map<string, WorkerInfo> | undefined>; return (g[KEY] ??= new Map()); };

export function registerWorker(id: string, now: number): void { reg().set(id, { id, startedAt: now, seenAt: now, taskId: null, agent: null, turns: 0, lastError: "" }); }
export function workerSeen(id: string, now: number, patch: Partial<Pick<WorkerInfo, "taskId" | "agent" | "lastError">> = {}): void {
  const w = reg().get(id);
  if (w) Object.assign(w, { seenAt: now }, patch);
}
export function workerTurnDone(id: string): void { const w = reg().get(id); if (w) w.turns += 1; }
export function retireWorker(id: string): void { reg().delete(id); }
export const listWorkers = (now: number = Date.now()): (WorkerInfo & { alive: boolean })[] => [...reg().values()].map((w) => ({ ...w, alive: now - w.seenAt <= WORKER_ALIVE_MS })).sort((a, b) => a.id.localeCompare(b.id));
