// Long-running agent tasks: planned and run step by step, saved after every step (LangGraph checkpoints in the document store), and continued
// after a stop. No network: the model is a fake that records every call, and the clock is set by the test.

import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "long-tasks-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json");
process.env.AGENT_LONG_TASKS_PATH = path.join(dir, "tasks.json");
process.env.AGENT_LONG_TASK_CHECKPOINTS_PATH = path.join(dir, "checkpoints.json");

const st = await import("../store");
const { runLongTask, runLongTaskTick, backoffMs } = await import("../worker");
const { parsePlan } = await import("../graph");
const { NeedsAdmin, agentModel } = await import("../agent-model");
const { readCheckpoints } = await import("../store");
const { LEASE_MS, MAX_FAILURES, MAX_PLAN_STEPS } = await import("../types");
const agents = await import("../../store");

const SLUG = "ai-content-agent";
const RULES = agents.listAgents().find((a) => a.cls === "C")!.slug;
const T0 = 1_800_000_000_000;

interface Fake { calls: string[]; clock: { t: number }; model: (slug: string, title: string) => (user: string) => Promise<{ text: string; tokensIn: number; tokensOut: number; costUsd: number }> }
/** A model that plans three steps, answers each one, and writes the final answer; each call takes 5 seconds on the test clock. `hook` runs before each answer. */
function fake(hook?: (user: string, n: number) => void): Fake {
  const f: Fake = { calls: [], clock: { t: T0 }, model: () => async (user) => {
    f.calls.push(user);
    hook?.(user, f.calls.length);
    f.clock.t += 5_000;
    const text = user.includes("Break this goal") ? '["Find pages","Compare prices","Write summary"]' : user.includes("Write the final answer") ? "FINAL ANSWER" : `done: ${user.match(/Now do step \d+ of \d+: ([^\n]+)/)?.[1]}`;
    return { text, tokensIn: 100, tokensOut: 20, costUsd: 0.001 };
  } };
  return f;
}
const stepCalls = (f: Fake): string[] => f.calls.filter((c) => c.includes("Now do step")).map((c) => c.match(/Now do step (\d+)/)![1]);
const make = (goal = "Research competitor prices and write a summary"): string => { const r = st.createTask(SLUG, { title: "Prices", goal }, "admin@example.com", T0); if (!r.ok) throw new Error(r.error); return r.task.id; };

// Every test starts with no tasks and no checkpoints, so a tick in one test never picks up a task another test left behind.
beforeEach(() => {
  writeFileSync(process.env.AGENT_LONG_TASKS_PATH!, JSON.stringify({ tasks: [] }));
  writeFileSync(process.env.AGENT_LONG_TASK_CHECKPOINTS_PATH!, JSON.stringify({ threads: {} }));
});

describe("running a task to the end", () => {
  it("plans, does every step in order, writes the answer, and clears its checkpoints", async () => {
    const f = fake();
    const id = make();
    const out = await runLongTask(id, { model: f.model, now: () => f.clock.t, owner: "w1" });
    expect(out).toBe("done");
    const t = st.getTask(id)!;
    expect(t.status).toBe("done");
    expect(t.plan.map((s) => s.title)).toEqual(["Find pages", "Compare prices", "Write summary"]);
    expect(t.plan.every((s) => s.doneAt != null && s.result.startsWith("done: "))).toBe(true);
    expect(t.result).toBe("FINAL ANSWER");
    expect(t.done).toBe(3);
    expect(t.tokensIn).toBe(500); // plan + 3 steps + final
    expect(readCheckpoints(id)).toBeNull();
  });

  it("saves a checkpoint to the store after each step while it is working", async () => {
    let seen = 0;
    const f = fake((user) => { if (user.includes("Now do step 3")) seen = Object.keys(((readCheckpoints(id)?.storage as Record<string, Record<string, object>>) ?? {})[id]?.[""] ?? {}).length; });
    const id = make();
    await runLongTask(id, { model: f.model, now: () => f.clock.t, owner: "w1" });
    expect(seen).toBeGreaterThanOrEqual(3);
  });
});

describe("saving progress and continuing after a stop", () => {
  it("a turn that runs out of time stops between steps; the next worker continues without repeating a finished step", async () => {
    const f = fake();
    const id = make();
    // First turn: only about 3 model calls fit (plan, step 1, step 2): a node starts only while time is left.
    expect(await runLongTask(id, { model: f.model, now: () => f.clock.t, owner: "w1", budgetMs: 12_000 })).toBe("queued");
    let t = st.getTask(id)!;
    expect(t.status).toBe("queued");
    expect(t.done).toBeGreaterThan(0);
    expect(t.done).toBeLessThan(3);
    expect(t.lease).toBeNull();
    // A different worker (a new process) finishes it.
    expect(await runLongTask(id, { model: f.model, now: () => f.clock.t, owner: "w2" })).toBe("done");
    t = st.getTask(id)!;
    expect(t.status).toBe("done");
    expect(t.resumes).toBe(1);
    expect(stepCalls(f)).toEqual(["1", "2", "3"]); // each step ran exactly once, and the plan was made once
    expect(f.calls.filter((c) => c.includes("Break this goal")).length).toBe(1);
  });

  it("a step that fails is retried later from where it stopped, with a growing pause", async () => {
    let boom = true;
    const f = fake((user) => { if (boom && user.includes("Now do step 2")) { boom = false; throw new Error("The model did not answer."); } });
    const id = make();
    expect(await runLongTask(id, { model: f.model, now: () => f.clock.t, owner: "w1" })).toBe("queued");
    let t = st.getTask(id)!;
    expect(t.failures).toBe(1);
    expect(t.error).toContain("did not answer");
    expect(t.notBefore).toBeGreaterThan(f.clock.t); // waits before the next try
    expect(t.done).toBe(1);
    // Too early: nothing runs. After the pause: it continues with step 2 and does not redo step 1.
    expect(await runLongTask(id, { model: f.model, now: () => f.clock.t, owner: "w1" })).toBe("skipped");
    f.clock.t = t.notBefore + 1;
    expect(await runLongTask(id, { model: f.model, now: () => f.clock.t, owner: "w1" })).toBe("done");
    t = st.getTask(id)!;
    expect(t.failures).toBe(0);
    expect(stepCalls(f).filter((n) => n === "1").length).toBe(1);
  });

  it("a task that keeps failing is marked failed after the limit, keeps its saved steps, and can be retried", async () => {
    const f = fake((user) => { if (user.includes("Now do step 2")) throw new Error("nope"); });
    const id = make();
    let last = "";
    for (let i = 0; i < MAX_FAILURES; i++) {
      f.clock.t = (st.getTask(id)!.notBefore || f.clock.t) + 1;
      last = await runLongTask(id, { model: f.model, now: () => f.clock.t, owner: "w1" });
    }
    expect(last).toBe("failed");
    const t = st.getTask(id)!;
    expect(t.status).toBe("failed");
    expect(t.done).toBe(1);
    expect(t.error).toBe("nope");
    expect(backoffMs(1)).toBeLessThan(backoffMs(3));
    expect(backoffMs(20)).toBe(10 * 60_000);
    const again = st.controlTask(id, "retry", f.clock.t);
    expect(again.ok).toBe(true);
    expect(st.getTask(id)!.status).toBe("queued");
    expect(st.getTask(id)!.done).toBe(1);
  });
});

describe("recovering when the worker dies", () => {
  it("a task whose worker stopped without finishing is queued again once its claim lapses, and not before", async () => {
    const f = fake();
    const id = make();
    expect(st.claimTask(id, "dead-worker", T0)).not.toBeNull(); // the worker took it, then the server stopped: nothing renews the claim
    expect(st.claimTask(id, "other", T0 + 1000)).toBeNull(); // somebody else cannot take a task that is being worked on
    const early = await runLongTaskTick(T0 + LEASE_MS - 1000, { model: f.model, now: () => T0 + LEASE_MS - 1000 });
    expect(early.recovered).toBe(0);
    expect(st.getTask(id)!.status).toBe("running");
    f.clock.t = T0 + LEASE_MS + 1000;
    const late = await runLongTaskTick(f.clock.t, { model: f.model, now: () => f.clock.t });
    expect(late.recovered).toBe(1);
    expect(late.done).toBe(1);
    expect(st.getTask(id)!.status).toBe("done");
    expect(st.getTask(id)!.events.some((e) => e.text.includes("Queued again to continue"))).toBe(true);
  });

  it("after a hard stop in the middle, a new process continues from the saved checkpoint, not from the start", async () => {
    const f = fake();
    const id = make();
    // The "process" is cut off after the second step: the model call throws something that is not a failure the worker handles... so use the time budget, then kill the claim.
    await runLongTask(id, { model: f.model, now: () => f.clock.t, owner: "w1", budgetMs: 12_000 });
    const before = st.getTask(id)!.done;
    expect(before).toBeGreaterThan(0);
    // The next worker claims it and is itself killed before it finishes anything.
    expect(st.claimTask(id, "w2", f.clock.t)).not.toBeNull();
    f.clock.t += LEASE_MS + 1000;
    const r = await runLongTaskTick(f.clock.t, { model: f.model, now: () => f.clock.t });
    expect(r.recovered).toBe(1);
    expect(st.getTask(id)!.status).toBe("done");
    expect(stepCalls(f)).toEqual(["1", "2", "3"]);
  });
});

describe("control, limits and the claim", () => {
  it("cancel while a step is running stops the task before its next step and deletes the checkpoints", async () => {
    let id = "";
    const f = fake((user) => { if (user.includes("Now do step 2")) st.controlTask(id, "cancel", T0); });
    id = make();
    expect(await runLongTask(id, { model: f.model, now: () => f.clock.t, owner: "w1" })).toBe("lost");
    expect(st.getTask(id)!.status).toBe("cancelled");
    expect(stepCalls(f)).toEqual(["1", "2"]); // step 3 never started
    expect(readCheckpoints(id)).toBeNull();
  });

  it("pause keeps the progress; resume continues; a paused task is not picked up by the tick", async () => {
    let id = "";
    const f = fake((user) => { if (user.includes("Now do step 2")) st.controlTask(id, "pause", T0); });
    id = make();
    expect(await runLongTask(id, { model: f.model, now: () => f.clock.t, owner: "w1" })).toBe("lost");
    expect(st.getTask(id)!.status).toBe("paused");
    expect((await runLongTaskTick(f.clock.t, { model: f.model, now: () => f.clock.t })).ran).toBe(0);
    expect(st.controlTask(id, "resume", f.clock.t).ok).toBe(true);
    expect(await runLongTask(id, { model: fake().model, now: () => f.clock.t, owner: "w1" })).toBe("done");
  });

  it("a problem only an admin can fix (spend cap, no key) pauses the task instead of failing it", async () => {
    const id = make();
    const model = () => async () => { throw new NeedsAdmin("The agent's monthly spend cap has been reached."); };
    expect(await runLongTask(id, { model, now: () => T0, owner: "w1" })).toBe("paused");
    const t = st.getTask(id)!;
    expect(t.status).toBe("paused");
    expect(t.error).toContain("spend cap");
    expect(t.failures).toBe(0);
  });

  it("the real model call refuses a rules agent, which has no model", async () => {
    await expect(agentModel(RULES, "x")("hello")).rejects.toBeInstanceOf(NeedsAdmin);
  });

  it("checks the goal and limits how many unfinished tasks one agent has", () => {
    expect(st.createTask(SLUG, { title: "", goal: "   " }, "a", T0).ok).toBe(false);
    expect(st.createTask(SLUG, { title: "", goal: "x".repeat(4001) }, "a", T0).ok).toBe(false);
    const other = "ai-audit-agent";
    for (let i = 0; i < 5; i++) expect(st.createTask(other, { title: `t${i}`, goal: `do job number ${i}` }, "a", T0).ok).toBe(true);
    expect(st.createTask(other, { title: "one more", goal: "do one more job" }, "a", T0).ok).toBe(false);
  });

  it("a worker whose claim was taken cannot finish the task or renew it", () => {
    const id = make();
    expect(st.claimTask(id, "w1", T0)).not.toBeNull();
    expect(st.renewLease(id, "w1", T0 + 1000)).toBe(true);
    expect(st.renewLease(id, "w2", T0 + 1000)).toBe(false);
    expect(st.releaseTask(id, "w2", "done", T0 + 2000)).toBeNull();
    expect(st.releaseTask(id, "w1", "queued", T0 + 2000)).not.toBeNull();
  });
});

describe("reading the plan", () => {
  it("takes a JSON list of steps, at most the limit, and falls back to one step", () => {
    expect(parsePlan('Here: ["a", "b"]', "goal")).toEqual(["a", "b"]);
    expect(parsePlan('[{"title":"one"},{"title":"two"}]', "goal")).toEqual(["one", "two"]);
    expect(parsePlan(JSON.stringify(Array.from({ length: 30 }, (_, i) => `s${i}`)), "g").length).toBe(MAX_PLAN_STEPS);
    expect(parsePlan("no list here", "Do the thing")).toEqual(["Do the thing"]);
  });
});
