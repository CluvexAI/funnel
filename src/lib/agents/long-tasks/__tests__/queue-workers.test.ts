// The task queue and its workers: priority and one-job-per-agent ordering, idempotent enqueue, another worker taking over from the last checkpoint,
// time limits (a step, the whole job), the poison-job limit, and the action ledger that stops a repeated step from repeating a change.

import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "queue-workers-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json");
process.env.AGENT_LONG_TASKS_PATH = path.join(dir, "tasks.json");
process.env.AGENT_LONG_TASK_CHECKPOINTS_PATH = path.join(dir, "checkpoints.json");
process.env.AGENT_TASK_ACTIONS_PATH = path.join(dir, "actions.json");
process.env.CRM_STORE_PATH = path.join(dir, "crm.json");
process.env.CRM_INBOX_PATH = path.join(dir, "crm-inbox.json");

const st = await import("../store");
const { runLongTask } = await import("../worker");
const { workOnce, workerCount } = await import("../pool");
const { registerWorker, listWorkers, workerSeen, retireWorker } = await import("../workers");
const { runInTask } = await import("../task-context");
const { runTaskTool } = await import("../agent-tools");
const { LEASE_MS, MAX_RESUMES } = await import("../types");
const agents = await import("../../store");
const tools = await import("../../tools");
const defs = await import("../../tool-defs");
const crm = await import("@/lib/crm/store");
const { runInWorkspace } = await import("@/lib/workspace-context");

const A = "ai-content-agent", B = "ai-audit-agent";
const T0 = 1_800_000_000_000;
const admin = { id: "a1", email: "admin@example.com" };
const must = <T extends { ok: boolean }>(r: T): T => { if (!r.ok) throw new Error(JSON.stringify(r)); return r; };

const clock = { t: T0 };
const calls: string[] = [];
const model = (hook?: (user: string) => void) => () => async (user: string) => {
  calls.push(user);
  hook?.(user);
  clock.t += 5_000;
  const text = user.includes("Break this goal") ? '["One","Two","Three"]' : user.includes("Write the final answer") ? "FINAL" : `did ${user.match(/Now do step (\d+)/)?.[1]}`;
  return { text, tokensIn: 10, tokensOut: 5, costUsd: 0.0001 };
};
const stepsRun = (): string[] => calls.filter((c) => c.includes("Now do step")).map((c) => c.match(/Now do step (\d+)/)![1]);
const make = (agent: string, goal: string, o: Parameters<typeof st.createTask>[4] = {}) => { const r = st.createTask(agent, { title: "", goal }, "admin@example.com", clock.t, o); if (!r.ok) throw new Error(r.error); return r; };

beforeEach(() => {
  writeFileSync(process.env.AGENT_LONG_TASKS_PATH!, JSON.stringify({ tasks: [] }));
  writeFileSync(process.env.AGENT_LONG_TASK_CHECKPOINTS_PATH!, JSON.stringify({ threads: {} }));
  writeFileSync(process.env.AGENT_TASK_ACTIONS_PATH!, JSON.stringify({ tasks: {} }));
  clock.t = T0;
  calls.length = 0;
});

describe("the queue", () => {
  it("offers high priority first, then oldest; an agent with a job being worked on waits, other agents do not", () => {
    const low = make(A, "low priority job").task;
    clock.t += 1000;
    const high = make(A, "high priority job", { priority: 1 }).task;
    const other = make(B, "another agent's job").task;
    expect(st.runnableTasks(clock.t).map((t) => t.id)).toEqual([high.id, low.id, other.id]);
    expect(st.queuePosition(high.id, clock.t)).toBe(1);
    // A's high job is being worked on: A's other job is not offered, B's is.
    expect(st.claimTask(high.id, "w1", clock.t)).not.toBeNull();
    expect(st.claimTask(low.id, "w2", clock.t)).toBeNull();
    expect(st.runnableTasks(clock.t).map((t) => t.id)).toEqual([other.id]);
    expect(st.claimTask(other.id, "w2", clock.t)).not.toBeNull();
  });

  it("the same key never makes a second job; with no key, the same goal matches only a job that is still unfinished", () => {
    const first = make(A, "Write the March report", { idempotencyKey: "march-report" });
    expect(first.duplicate).toBe(false);
    const again = make(A, "A different wording entirely", { idempotencyKey: "march-report" });
    expect(again.duplicate).toBe(true);
    expect(again.task.id).toBe(first.task.id);
    expect(make(B, "Write the March report", { idempotencyKey: "march-report" }).duplicate).toBe(false); // another agent: its own job
    const g1 = make(A, "Audit the website");
    expect(make(A, "  audit   the WEBSITE ").duplicate).toBe(true);
    st.controlTask(g1.task.id, "cancel", clock.t);
    expect(make(A, "Audit the website").duplicate).toBe(false); // the first one is over, so asking again is a new job
    expect(st.listTasks(A).length).toBe(3);
  });
});

describe("another worker takes over from the last checkpoint", () => {
  it("worker A stops in the middle; worker B finishes the job and does not repeat a finished step", async () => {
    const id = make(A, "A job that outlives its first worker").task.id;
    // Worker A works for one short turn and saves its progress (it runs out of turn time after about three calls)...
    expect(await workOnce("worker-A", { model: model(), now: () => clock.t, budgetMs: 12_000 })).toBe("queued");
    const mid = st.getTask(id)!;
    expect(mid.done).toBeGreaterThan(0);
    expect(mid.done).toBeLessThan(3);
    // ...then picks the job up again and the whole server dies: nothing renews the claim any more.
    expect(st.claimTask(id, "worker-A", clock.t)).not.toBeNull();
    expect(await workOnce("worker-B", { model: model(), now: () => clock.t })).toBe("idle"); // A's claim is still live: B must not touch it
    clock.t += LEASE_MS + 1000;
    expect(await workOnce("worker-B", { model: model(), now: () => clock.t })).toBe("done");
    const t = st.getTask(id)!;
    expect(t.status).toBe("done");
    expect(t.workerId).toBe("worker-B");
    expect(t.resumes).toBe(2);
    expect(t.events.some((e) => e.text.includes("Worker worker-B took the job over"))).toBe(true);
    expect(stepsRun()).toEqual(["1", "2", "3"]);
  });

  it("the registry shows workers that are alive and drops one that is retired", () => {
    registerWorker("w-x", clock.t);
    workerSeen("w-x", clock.t, { taskId: "t", agent: A });
    expect(listWorkers(clock.t).find((w) => w.id === "w-x")).toMatchObject({ alive: true, agent: A });
    expect(listWorkers(clock.t + 60_000).find((w) => w.id === "w-x")!.alive).toBe(false);
    retireWorker("w-x");
    expect(listWorkers(clock.t).some((w) => w.id === "w-x")).toBe(false);
  });

  it("the number of workers comes from AGENT_WORKERS (default 2, at most 8, 0 turns them off)", () => {
    expect(workerCount(undefined)).toBe(2);
    expect(workerCount("5")).toBe(5);
    expect(workerCount("50")).toBe(8);
    expect(workerCount("0")).toBe(0);
    expect(workerCount("abc")).toBe(2);
  });
});

describe("timeouts, retries and the poison job", () => {
  it("a step that hangs counts as a failed step: the job waits, then continues and does not redo what was finished", async () => {
    let hang = true;
    const hung = () => async (user: string) => { if (hang && user.includes("Now do step 2")) { hang = false; return new Promise<never>(() => undefined); } return model()()(user); };
    const id = make(A, "A job with a hanging step").task.id;
    expect(await runLongTask(id, { model: hung, now: () => clock.t, owner: "w1", stepTimeoutMs: 40 })).toBe("queued");
    const t = st.getTask(id)!;
    expect(t.failures).toBe(1);
    expect(t.error).toContain("took longer");
    expect(t.done).toBe(1);
    clock.t = t.notBefore + 1;
    expect(await runLongTask(id, { model: hung, now: () => clock.t, owner: "w1", stepTimeoutMs: 5000 })).toBe("done");
    expect(stepsRun().filter((n) => n === "1")).toHaveLength(1);
  });

  it("a job past its whole time limit fails, keeps its saved steps, and Retry gives it a fresh limit", async () => {
    const id = make(A, "A job with a short time limit", { timeoutMs: 60_000 }).task.id;
    const slow = model((user) => { if (user.includes("Now do step 2")) clock.t += 120_000; });
    expect(await runLongTask(id, { model: slow, now: () => clock.t, owner: "w1" })).toBe("failed");
    let t = st.getTask(id)!;
    expect(t.status).toBe("failed");
    expect(t.error).toContain("Timed out");
    expect(t.done).toBeGreaterThan(0);
    expect(st.controlTask(id, "retry", clock.t).ok).toBe(true);
    expect(st.getTask(id)!.deadlineAt).toBeNull();
    expect(await runLongTask(id, { model: model(), now: () => clock.t, owner: "w1" })).toBe("done");
    t = st.getTask(id)!;
    expect(t.status).toBe("done");
    expect(stepsRun().filter((n) => n === "1")).toHaveLength(1);
  });

  it("a job whose workers keep stopping is failed instead of being taken over for ever", () => {
    const id = make(A, "A job that crashes every worker").task.id;
    let now = T0;
    let taken = 0;
    for (let i = 0; i < MAX_RESUMES + 4; i++) {
      if (!st.claimTask(id, `dead-${i}`, now)) break;
      taken++;
      now += LEASE_MS + 1000;
      st.recoverStalled(now);
    }
    const t = st.getTask(id)!;
    expect(taken).toBe(MAX_RESUMES + 1);
    expect(t.status).toBe("failed");
    expect(t.error).toContain("keeps crashing");
  });
});

describe("an agent puts a job in its own queue", () => {
  it("the tools exist only when an admin allowed them, never for a rules agent, and never inside a job", () => {
    const names = (slug: string) => defs.toolDefsFor(slug).map((d) => d.name);
    expect(names(A)).not.toContain("task_enqueue");
    must(agents.setTaskAccess(A, true, admin));
    expect(names(A)).toEqual(expect.arrayContaining(["task_enqueue", "task_status"]));
    expect(runInTask({ taskId: "t", agent: A, label: "step-1" }, () => names(A))).not.toContain("task_enqueue");
    const rules = agents.listAgents().find((a) => a.cls === "C")!.slug;
    expect(agents.setTaskAccess(rules, true, admin).ok).toBe(false);
    for (const d of defs.toolDefsFor(A).filter((x) => x.kind === "task")) expect(d.inputSchema).toMatchObject({ type: "object" });
  });

  it("task_enqueue puts the job in the queue and returns at once; asking twice with the same key gives the same job; task_status reports it", async () => {
    must(agents.setTaskAccess(A, true, admin));
    const one = await tools.executeTool(A, "task_enqueue", { title: "Monthly report", goal: "Write the monthly report", idempotency_key: "m-1", priority: "high", timeout_hours: 2 });
    expect(one.ok).toBe(true);
    const id = one.text.match(/id (job_\w+)/)![1];
    const t = st.getTask(id)!;
    expect(t).toMatchObject({ agent: A, status: "queued", source: "agent", priority: 1, createdBy: `agent:${A}`, timeoutMs: 2 * 3_600_000 });
    const two = await tools.executeTool(A, "task_enqueue", { goal: "Write the monthly report, again", idempotency_key: "m-1" });
    expect(two.text).toContain("already exists");
    expect(st.listTasks(A)).toHaveLength(1);
    expect(runTaskTool(A, "status", { id }).text).toContain("queued");
    expect(runTaskTool(B, "status", { id }).ok).toBe(false); // another agent's job is not visible
    // A worker later does the job.
    expect(await workOnce("worker-A", { model: model(), now: () => clock.t })).toBe("done");
    expect(runTaskTool(A, "status", { id }).text).toContain("FINAL");
  });
});

describe("the action ledger: a step that runs again does not repeat a change", () => {
  const S = "ai-product-agent";
  const NOW = 1_795_000_000_000;
  beforeEach(() => {
    const doc = { pipelines: [{ id: "p1", name: "Sales Pipeline", system: "sales" }], lanes: [{ id: "l1", pipelineId: "p1", name: "New Leads", sortOrder: 1 }], leads: [{ id: "ld1", pipelineId: "p1", laneId: "l1", name: "Anand Dental Clinic", email: "", phone: "", city: "Pune", category: "Dentist", origin: "form", updatedAt: NOW, createdAt: NOW }], notes: [], tasks: [] };
    must(crm.writeCrm(doc as never, crm.readCrm(null).rev, [], NOW, null));
    const c = must(agents.saveConnector({ secretRef: "", type: "plugin", name: "Pipeline", config: { pluginId: "cluvex-crm", pluginFunction: "", config: {} } } as never, admin)) as unknown as { connector: { id: string } };
    must(agents.setAgentTools(S, [{ connectorId: c.connector.id, access: "write", scope: "" }], admin));
  });
  const note = (label: string, taskId = "task-1") => runInTask({ taskId, agent: S, label }, () => runInWorkspace(null, () => tools.executeTool(S, "pipeline__add_lead_note", { lead_id: "ld1", note: "Call back on Friday." })));
  const pending = () => agents.listApprovals().filter((a) => a.agent === S && a.status === "pending").length;

  it("the same change in the same step is made once; the repeat is told it was already done", async () => {
    const before = pending();
    const first = await note("step-1");
    expect(first.queued).toBe(true);
    expect(pending()).toBe(before + 1);
    const repeat = await note("step-1"); // the step ran again after a stop or a retry
    expect(repeat.ok).toBe(true);
    expect(repeat.text).toContain("Already done earlier in this job");
    expect(pending()).toBe(before + 1); // not queued a second time
  });

  it("another step, or another job, is a different action", async () => {
    const before = pending();
    await note("step-2");
    await note("step-3");
    await note("step-2", "task-2");
    expect(pending()).toBe(before + 3);
  });

  it("an action that started but never recorded its result is not repeated blindly", async () => {
    const key = st.actionKey("task-9", "step-1", "pipeline__add_lead_note", { lead_id: "ld1", note: "Call back on Friday." });
    st.putAction("task-9", key, { status: "started", tool: "pipeline__add_lead_note", text: "", at: NOW });
    const before = pending();
    const out = await note("step-1", "task-9");
    expect(out.ok).toBe(false);
    expect(out.text).toContain("NOT repeated");
    expect(pending()).toBe(before);
  });

  it("a call outside any job is not affected", async () => {
    const before = pending();
    await runInWorkspace(null, () => tools.executeTool(S, "pipeline__add_lead_note", { lead_id: "ld1", note: "Plain call." }));
    await runInWorkspace(null, () => tools.executeTool(S, "pipeline__add_lead_note", { lead_id: "ld1", note: "Plain call." }));
    expect(pending()).toBe(before + 2);
  });

  it("the argument order does not matter: the same arguments are the same action", () => {
    expect(st.actionKey("t", "s", "x", { a: 1, b: { c: 2, d: 3 } })).toBe(st.actionKey("t", "s", "x", { b: { d: 3, c: 2 }, a: 1 }));
    expect(st.actionKey("t", "s", "x", { a: 1 })).not.toBe(st.actionKey("t", "s", "x", { a: 2 }));
  });
});

describe("ids: job, attempt and completion", () => {
  it("a job gets a job id; every attempt gets its own attempt id, and the log says how each one ended", async () => {
    const t0 = make(A, "A job with several attempts").task;
    expect(t0.id).toMatch(/^job_[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(await runLongTask(t0.id, { model: model(), now: () => clock.t, owner: "w1", budgetMs: 12_000 })).toBe("queued"); // attempt 1: a time slice
    expect(st.claimTask(t0.id, "w2", clock.t)).not.toBeNull(); // attempt 2: its worker then dies
    clock.t += LEASE_MS + 1000;
    expect(await runLongTask(t0.id, { model: model(), now: () => clock.t, owner: "w3" })).toBe("done"); // attempt 3 finishes it
    const t = st.getTask(t0.id)!;
    expect(t.attemptLog.map((a) => a.outcome)).toEqual(["queued", "stopped", "done"]);
    expect(t.attemptLog.map((a) => a.worker)).toEqual(["w1", "w2", "w3"]);
    expect(new Set(t.attemptLog.map((a) => a.id)).size).toBe(3);
    expect(t.attemptLog.every((a) => /^att_/.test(a.id) && a.endedAt != null)).toBe(true);
    // what each attempt added: the steps done when it began and when it ended never go backwards, and the last one ends with every step done
    for (const a of t.attemptLog) expect(a.doneAtEnd!).toBeGreaterThanOrEqual(a.doneAtStart);
    expect(t.attemptLog[2].doneAtEnd).toBe(3);
    expect(t.attemptId).toBe(t.attemptLog[2].id);
  });

  it("a finished job gets one completion id, made by the attempt that finished it; it can be looked up and never changes", async () => {
    const id = make(A, "A job that finishes").task.id;
    expect(st.getTask(id)!.completion).toBeNull();
    expect(await runLongTask(id, { model: model(), now: () => clock.t, owner: "w1" })).toBe("done");
    const t = st.getTask(id)!;
    expect(t.completion).toMatchObject({ attemptId: t.attemptLog[0].id, worker: "w1", steps: 3 });
    expect(t.completion!.id).toMatch(/^cmp_[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(st.findByCompletion(t.completion!.id)!.id).toBe(id);
    expect(st.findByCompletion("cmp_00000000000000000000000000")).toBeNull();
    // a second attempt to finish it (a slow worker) is refused and changes nothing
    expect(st.releaseTask(id, "w1", "done", clock.t + 5000, { attempt: t.attemptLog[0].id })).toBeNull();
    expect(st.getTask(id)!.completion).toEqual(t.completion);
    expect(t.events.some((e) => e.text.includes(t.completion!.id))).toBe(true);
    // the run log names the job, the attempt and the completion
    expect(agents.allRuns().some((r) => r.agent === A && r.input.includes(id) && r.output.includes(t.completion!.id))).toBe(true);
  });

  it("two jobs never share a completion id, and a job that did not finish has none", async () => {
    const ids = [make(A, "first job to finish").task.id, make(B, "second job to finish").task.id, make(A, "a third job that never runs").task.id];
    await workOnce("worker-A", { model: model(), now: () => clock.t });
    await workOnce("worker-A", { model: model(), now: () => clock.t });
    const done = ids.map((id) => st.getTask(id)!).filter((t) => t.completion);
    expect(done).toHaveLength(2);
    expect(new Set(done.map((t) => t.completion!.id)).size).toBe(2);
    expect(st.getTask(ids[2])!.completion).toBeNull();
  });

  it("the attempt id is a fence: a worker that was replaced cannot renew or finish the job, even under the same name", () => {
    const id = make(A, "A job whose worker stalls").task.id;
    const first = st.claimTask(id, "same-name", clock.t)!;
    clock.t += LEASE_MS + 1000;
    st.recoverStalled(clock.t);
    const second = st.claimTask(id, "same-name", clock.t)!; // the worker (or a new one with the same name) takes it again
    expect(second.attemptId).not.toBe(first.attemptId);
    // the old attempt wakes up and tries to carry on
    expect(st.renewLease(id, "same-name", clock.t, first.attemptId)).toBe(false);
    expect(st.releaseTask(id, "same-name", "done", clock.t, { attempt: first.attemptId })).toBeNull();
    expect(st.getTask(id)!.status).toBe("running");
    expect(st.getTask(id)!.completion).toBeNull();
    expect(st.renewLease(id, "same-name", clock.t, second.attemptId)).toBe(true);
  });

  it("task_status finds a finished job by its completion id", async () => {
    must(agents.setTaskAccess(A, true, admin));
    const out = await tools.executeTool(A, "task_enqueue", { goal: "Find me by completion id", idempotency_key: "cmp-1" });
    const id = out.text.match(/id (job_\w+)/)![1];
    await workOnce("worker-A", { model: model(), now: () => clock.t });
    const cmp = st.getTask(id)!.completion!.id;
    const byCmp = runTaskTool(A, "status", { id: cmp });
    expect(byCmp.ok).toBe(true);
    expect(byCmp.text).toContain(`Completion id: ${cmp}`);
    expect(byCmp.text).toContain(id);
    expect(runTaskTool(B, "status", { id: cmp }).ok).toBe(false);
  });

  it("a task saved before attempt ids existed still loads, and gets its ids when it is next worked on", async () => {
    writeFileSync(process.env.AGENT_LONG_TASKS_PATH!, JSON.stringify({ tasks: [{ id: "lt_old123456", agent: A, title: "Old", goal: "An old job", status: "queued", plan: [], done: 0, result: "", error: "", attempts: 0, failures: 0, resumes: 0, lease: null, heartbeatAt: null, notBefore: 0, tokensIn: 0, tokensOut: 0, costUsd: 0, events: [], createdAt: T0, startedAt: null, updatedAt: T0, finishedAt: null, createdBy: "x" }] }));
    const old = st.getTask("lt_old123456")!;
    expect(old.attemptLog).toEqual([]);
    expect(old.completion).toBeNull();
    expect(await runLongTask(old.id, { model: model(), now: () => clock.t, owner: "w1" })).toBe("done");
    const t = st.getTask(old.id)!;
    expect(t.attemptLog).toHaveLength(1);
    expect(t.completion!.id).toMatch(/^cmp_/);
  });
});
