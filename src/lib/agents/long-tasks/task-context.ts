// Which long task (and which step of it) the code running right now belongs to. The tool gate reads it: inside a task, a tool call that changes something
// is checked against the job's action ledger first, and an agent working on a task cannot start another task (no jobs that spawn jobs).

import { AsyncLocalStorage } from "node:async_hooks";

export interface TaskContext { taskId: string; agent: string; /** "plan", "step-3", "answer": changes as the graph moves on. */ label: string }

const als = new AsyncLocalStorage<TaskContext>();
export const runInTask = <T>(ctx: TaskContext, fn: () => T): T => als.run(ctx, fn);
export const currentTask = (): TaskContext | undefined => als.getStore();
