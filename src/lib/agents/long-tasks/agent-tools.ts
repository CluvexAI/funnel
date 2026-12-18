// task_enqueue and task_status: how an agent puts a long job in its own queue and asks about it. Built in (no connector), offered only when an admin
// allowed it (tool-defs.ts). A job put in the queue here is run later by a background worker, like one started on the admin screen.

import { createTask, findByCompletion, getTask, queuePosition } from "./store";
import { DEFAULT_TIMEOUT_MS, MAX_RESULT_CHARS } from "./types";

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

export function runTaskTool(slug: string, fn: string, args: Record<string, unknown>, now: number = Date.now()): { ok: boolean; text: string } {
  if (fn === "enqueue") {
    const hours = Number(args.timeout_hours);
    const out = createTask(slug, { title: str(args.title, 120), goal: str(args.goal, 4000) }, `agent:${slug}`, now, {
      source: "agent",
      priority: args.priority === "high" ? 1 : 0,
      idempotencyKey: str(args.idempotency_key, 120),
      timeoutMs: Number.isFinite(hours) && hours > 0 ? Math.round(hours * 3_600_000) : DEFAULT_TIMEOUT_MS,
    });
    if (!out.ok) return { ok: false, text: out.error };
    const t = out.task;
    const where = t.status === "queued" ? ` It is number ${queuePosition(t.id, now) || 1} in the queue.` : "";
    return { ok: true, text: out.duplicate ? `That job already exists (id ${t.id}, ${t.status}); no second one was made.${where}` : `The job is in the queue (id ${t.id}).${where} A background worker will do it step by step. Ask with task_status; do not wait for it.` };
  }
  if (fn === "status") {
    const ref = str(args.id, 60);
    const t = getTask(ref) ?? findByCompletion(ref); // the job id, or the completion id it was given when it finished
    if (!t || t.agent !== slug) return { ok: false, text: "You have no job with that id." };
    const lines = [`Job ${t.id} "${t.title}": ${t.status}.`, t.plan.length ? `Steps: ${t.done} of ${t.plan.length} done.` : "Not planned yet."];
    if (t.error && t.status !== "done") lines.push(`Problem: ${t.error}`);
    if (t.completion) lines.push(`Completion id: ${t.completion.id}`);
    if (t.status === "done") lines.push(`Result:\n${t.result.slice(0, MAX_RESULT_CHARS)}`);
    return { ok: true, text: lines.join("\n") };
  }
  return { ok: false, text: "That task tool does not exist." };
}
