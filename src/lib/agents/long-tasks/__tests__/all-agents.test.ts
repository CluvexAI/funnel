// The long-task system, checked for EVERY agent and AI employee in the platform (not a sample): each agent that has a model can take a job, work on it
// step by step, save its progress, survive a worker stopping, and finish with a completion id; each agent that runs on rules is refused cleanly.
// No network: the model is a fake; the real model path is checked only as far as "it pauses with a reason when the agent has no key".

import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "long-tasks-all-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json");
process.env.AGENT_LONG_TASKS_PATH = path.join(dir, "tasks.json");
process.env.AGENT_LONG_TASK_CHECKPOINTS_PATH = path.join(dir, "checkpoints.json");
process.env.AGENT_TASK_ACTIONS_PATH = path.join(dir, "actions.json");

const st = await import("../store");
const { runLongTask } = await import("../worker");
const { workOnce } = await import("../pool");
const { agentModel, NeedsAdmin } = await import("../agent-model");
const { LEASE_MS } = await import("../types");
const { runTaskTool } = await import("../agent-tools");
const agents = await import("../../store");
const defs = await import("../../tool-defs");
const keys = await import("../../keys");

const admin = { id: "a1", email: "admin@example.com" };
const T0 = 1_800_000_000_000;
const all = agents.listAgents();
const modelAgents = all.filter((a) => a.cls !== "C");
const rulesAgents = all.filter((a) => a.cls === "C");

const clock = { t: T0 };
const calls: string[] = [];
const fakeModel = () => async (user: string) => {
  calls.push(user);
  clock.t += 5_000;
  const text = user.includes("Break this goal") ? '["Gather","Analyse","Write up"]' : user.includes("Write the final answer") ? "FINAL" : `did ${user.match(/Now do step (\d+)/)?.[1]}`;
  return { text, tokensIn: 10, tokensOut: 5, costUsd: 0.0001 };
};
const stepsRun = (): string[] => calls.filter((c) => c.includes("Now do step")).map((c) => c.match(/Now do step (\d+)/)![1]);

beforeEach(() => {
  writeFileSync(process.env.AGENT_LONG_TASKS_PATH!, JSON.stringify({ tasks: [] }));
  writeFileSync(process.env.AGENT_LONG_TASK_CHECKPOINTS_PATH!, JSON.stringify({ threads: {} }));
  writeFileSync(process.env.AGENT_TASK_ACTIONS_PATH!, JSON.stringify({ tasks: {} }));
  clock.t = T0;
  calls.length = 0;
});

describe("the platform's agents", () => {
  it("has agents of both kinds, so both paths below are really exercised", () => {
    expect(all.length).toBeGreaterThanOrEqual(20);
    expect(modelAgents.length).toBeGreaterThan(0);
    expect(rulesAgents.length).toBeGreaterThan(0);
  });
});

describe.each(modelAgents.map((a) => [a.slug, a.name] as const))("agent with a model: %s (%s)", (slug) => {
  it("can be given the task-queue tools by an admin, each with a description and an input schema, and not before", () => {
    expect(defs.toolDefsFor(slug).some((d) => d.kind === "task")).toBe(false);
    expect(agents.setTaskAccess(slug, true, admin).ok).toBe(true);
    const tools = defs.toolDefsFor(slug).filter((d) => d.kind === "task");
    expect(tools.map((t) => t.name).sort()).toEqual(["task_enqueue", "task_status"]);
    for (const t of tools) { expect(t.description.length).toBeGreaterThan(30); expect(t.inputSchema).toMatchObject({ type: "object" }); }
    agents.setTaskAccess(slug, false, admin);
  });

  it("takes a job, saves progress, survives its worker stopping, and finishes once with a completion id", async () => {
    const made = st.createTask(slug, { title: "Audit", goal: `Work for ${slug}` }, "admin@example.com", clock.t);
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    const id = made.task.id;
    expect(id).toMatch(/^job_/);

    // worker 1: one short turn, progress saved
    expect(await runLongTask(id, { model: fakeModel, now: () => clock.t, owner: "w1", budgetMs: 12_000 })).toBe("queued");
    const mid = st.getTask(id)!;
    expect(mid.done).toBeGreaterThan(0);
    expect(mid.done).toBeLessThan(3);
    expect(st.readCheckpoints(id)).not.toBeNull(); // saved in the store, not only in memory

    // worker 2 takes it and the server dies: nothing renews the claim
    expect(st.claimTask(id, "w2", clock.t)).not.toBeNull();
    clock.t += LEASE_MS + 1000;

    // worker 3 recovers it and carries on from the checkpoint
    expect(await workOnce("w3", { model: fakeModel, now: () => clock.t })).toBe("done");
    const t = st.getTask(id)!;
    expect(t.status).toBe("done");
    expect(t.result).toBe("FINAL");
    expect(stepsRun()).toEqual(["1", "2", "3"]); // no step repeated
    expect(t.attemptLog.map((a) => a.outcome)).toEqual(["queued", "stopped", "done"]);
    expect(t.completion?.id).toMatch(/^cmp_/);
    expect(t.completion?.attemptId).toBe(t.attemptLog[2].id);
    expect(st.readCheckpoints(id)).toBeNull(); // cleaned up once it is over
  });

  it("retries a failed step later from where it stopped instead of starting again", async () => {
    let fail = true;
    const flaky = () => async (user: string) => { if (fail && user.includes("Now do step 2")) { fail = false; throw new Error("The model did not answer."); } return fakeModel()(user); };
    const id = (st.createTask(slug, { title: "Flaky", goal: `Flaky work for ${slug}` }, "a", clock.t) as { ok: true; task: { id: string } }).task.id;
    expect(await runLongTask(id, { model: flaky, now: () => clock.t, owner: "w1" })).toBe("queued");
    const t = st.getTask(id)!;
    expect(t.failures).toBe(1);
    expect(t.notBefore).toBeGreaterThan(clock.t);
    clock.t = t.notBefore + 1;
    expect(await runLongTask(id, { model: flaky, now: () => clock.t, owner: "w1" })).toBe("done");
    expect(stepsRun().filter((n) => n === "1")).toHaveLength(1);
  });

  it("with its real model path and no key, the job pauses with a reason an admin can act on (it does not crash or loop)", async () => {
    if (keys.agentCanCall(slug)) return; // this agent does have a key in this environment: the real call would cost money, so it is not made here
    const id = (st.createTask(slug, { title: "Real", goal: `Real path for ${slug}` }, "a", clock.t) as { ok: true; task: { id: string } }).task.id;
    expect(await runLongTask(id, { owner: "w1", now: () => clock.t })).toBe("paused");
    const t = st.getTask(id)!;
    expect(t.status).toBe("paused");
    expect(t.error.length).toBeGreaterThan(10);
    expect(t.failures).toBe(0);
  });
});

describe.each(rulesAgents.map((a) => [a.slug, a.name] as const))("agent that runs on rules: %s (%s)", (slug) => {
  it("is refused a long task by every path, and its real model call says why", async () => {
    const out = st.createTask(slug, { title: "x", goal: "do something long" }, "admin@example.com", T0);
    expect(out.ok).toBe(false);
    expect(out.ok === false && out.error).toContain("no model");
    expect(agents.setTaskAccess(slug, true, admin).ok).toBe(false);
    expect(defs.toolDefsFor(slug).some((d) => d.kind === "task")).toBe(false);
    expect(runTaskTool(slug, "enqueue", { goal: "do something long" }).ok).toBe(false);
    await expect(agentModel(slug, "x")("hello")).rejects.toBeInstanceOf(NeedsAdmin);
  });
});

describe("across all agents", () => {
  it("gives every job its own id, even when many agents queue jobs at the same moment", () => {
    const ids: string[] = [];
    for (const a of modelAgents) {
      const r = st.createTask(a.slug, { title: "t", goal: `job for ${a.slug}` }, "a", T0);
      if (r.ok) ids.push(r.task.id);
    }
    expect(ids).toHaveLength(modelAgents.length);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("an unknown agent cannot be given a job", () => {
    expect(st.createTask("no-such-agent", { title: "x", goal: "y" }, "a", T0).ok).toBe(false);
  });
});
