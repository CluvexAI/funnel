// The conversation worker: for every agent it reads conversations, puts finished work up for approval, and makes any correction that was asked for.
// No network: the models are fakes; a long task is run to the end by a fake worker model.

import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "convo-worker-"));
const FILES = { AGENT_CONVERSATIONS_PATH: "convo", AGENT_NOTIFICATIONS_PATH: "notify", AGENT_CONFIG_STORE_PATH: "config", AGENT_RUNS_STORE_PATH: "runs", ADMIN_AUDIT_PATH: "audit", AGENT_LONG_TASKS_PATH: "tasks", AGENT_LONG_TASK_CHECKPOINTS_PATH: "checkpoints", AGENT_TASK_ACTIONS_PATH: "actions", AGENT_PROACTIVITY_PATH: "proactivity" };
for (const [k, f] of Object.entries(FILES)) { process.env[k] = path.join(dir, `${f}.json`); writeFileSync(path.join(dir, `${f}.json`), "{}"); }

const gw = await import("../gateway");
const gs = await import("../store");
const w = await import("../worker");
const agents = await import("../../store");
const lt = await import("../../long-tasks/store");
const { runLongTask } = await import("../../long-tasks/worker");
const { NeedsAdmin } = await import("../../long-tasks/agent-model");

const all = agents.listAgents();
const modelAgents = all.filter((a) => a.cls !== "C");
const rulesAgents = all.filter((a) => a.cls === "C");
const A = "ai-content-agent";
const T0 = Date.UTC(2026, 11, 20, 4, 0, 0);
const me = { adminId: "a1", adminEmail: "admin@example.com" };
const chat = () => async () => ({ text: "ok", tokensIn: 1, tokensOut: 1, costUsd: 0 });

/** Runs a job to the end with a fake model, as the background worker would. */
async function finish(id: string, result = "FINAL ANSWER"): Promise<void> {
  let t = T0 + 10_000;
  const model = () => async (user: string) => { t += 5_000; return { text: user.includes("Break this goal") ? '["Do it"]' : user.includes("Write the final answer") ? result : "done", tokensIn: 1, tokensOut: 1, costUsd: 0 }; };
  for (let i = 0; i < 6 && lt.getTask(id)!.status !== "done"; i++) await runLongTask(id, { model, now: () => t, owner: "w1" });
}
const reviewsOf = (slug: string) => agents.listApprovals(slug).filter((a) => a.action.startsWith("review:"));

describe("work for approval", () => {
  it("a finished job from a conversation is put up for approval once, with its result, and the thread is told", async () => {
    const r = await gw.sendToAgent({ agent: A, ...me, text: "/task Write the weekly report for the dental clinic" }, { now: () => T0 });
    expect(r.ok).toBe(true);
    const jobId = r.ok ? r.reply.jobId : "";
    expect(lt.getTask(jobId)!.source).toBe("conversation");
    expect((await w.runConversationWorker({ now: T0 + 1, model: chat })).reviewed).toBe(0); // not finished yet: nothing to approve
    await finish(jobId, "The weekly report: 12 leads, 3 bookings.");
    const first = await w.runConversationWorker({ now: T0 + 20_000, model: chat });
    expect(first.reviewed).toBe(1);
    const item = reviewsOf(A)[0];
    expect(item).toMatchObject({ status: "pending" });
    expect(item.detail).toContain("12 leads");
    expect(w.jobIdOf(item.detail)).toBe(jobId);
    expect(gs.getThread(A, "a1").messages.at(-1)!.text).toContain("waiting for your approval");
    expect((await w.runConversationWorker({ now: T0 + 30_000, model: chat })).reviewed).toBe(0); // only once
    expect(reviewsOf(A)).toHaveLength(1);
  });

  it("a job that did not come from a conversation is left alone", async () => {
    const made = lt.createTask(A, { title: "Admin job", goal: "Do a thing." }, "admin@example.com", T0, { source: "admin" });
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    await finish(made.task.id);
    await w.runConversationWorker({ now: T0 + 40_000, model: chat });
    expect(reviewsOf(A).some((x) => x.detail.includes(made.task.id))).toBe(false);
  });
});

describe("corrections", () => {
  it("reads a new message, finds it is a correction, supersedes the waiting review and queues a revision that comes back for approval", async () => {
    await gw.sendToAgent({ agent: A, ...me, text: "Make it shorter and add last month's numbers." }, { now: () => T0 + 50_000, model: chat() });
    const target = reviewsOf(A)[0];
    const jobId = w.jobIdOf(target.detail);
    const seen: string[] = [];
    const model = () => async (user: string) => { seen.push(user); return { text: JSON.stringify({ correction: true, target: jobId, instruction: "Make it shorter and add last month's numbers.", reason: "They asked to change the report." }), tokensIn: 1, tokensOut: 1, costUsd: 0.0001 }; };
    const out = await w.runConversationWorker({ now: T0 + 60_000, model });
    expect(out).toMatchObject({ threads: 1, corrections: 1 });
    expect(seen[0]).toContain("Make it shorter");
    expect(seen[0]).toContain("12 leads"); // it was shown the earlier result
    expect(agents.listApprovals(A).find((x) => x.id === target.id)).toMatchObject({ status: "rejected", decidedBy: `${A} (background worker)` });
    const revision = lt.listTasks(A).find((t) => t.title.startsWith("Revise:"))!;
    expect(revision.source).toBe("conversation");
    expect(revision.goal).toContain("Make it shorter and add last month's numbers.");
    expect(revision.goal).toContain("12 leads, 3 bookings"); // the earlier result goes with the correction
    expect(gs.getThread(A, "a1").messages.at(-1)!.text).toContain("Correction understood");
    // the revised result comes back for approval, by the same path
    await finish(revision.id, "Short report: 15 leads, 4 bookings.");
    await w.runConversationWorker({ now: T0 + 90_000, model: chat });
    const again = reviewsOf(A).filter((x) => x.status === "pending");
    expect(again).toHaveLength(1);
    expect(again[0].detail).toContain("15 leads");
    // the same message is not read twice
    expect((await w.runConversationWorker({ now: T0 + 95_000, model })).threads).toBe(0);
  });

  it("a message that is only a question or thanks makes no correction", async () => {
    await gw.sendToAgent({ agent: A, ...me, text: "Thanks, that looks good." }, { now: () => T0 + 100_000, model: chat() });
    const model = () => async () => ({ text: '{"correction": false, "target": "", "instruction": "", "reason": "Thanks."}', tokensIn: 1, tokensOut: 1, costUsd: 0 });
    const before = lt.listTasks(A).length;
    expect(await w.runConversationWorker({ now: T0 + 110_000, model })).toMatchObject({ threads: 1, corrections: 0 });
    expect(lt.listTasks(A)).toHaveLength(before);
  });

  it("a correction that does not say which work it is about asks, and queues nothing", async () => {
    await gw.sendToAgent({ agent: A, ...me, text: "Change that to use bullet points." }, { now: () => T0 + 120_000, model: chat() });
    const model = () => async () => ({ text: '{"correction": true, "target": "job_NOPE", "instruction": "bullets", "reason": "x"}', tokensIn: 1, tokensOut: 1, costUsd: 0 });
    const before = lt.listTasks(A).length;
    await w.runConversationWorker({ now: T0 + 130_000, model });
    expect(lt.listTasks(A)).toHaveLength(before);
    expect(gs.getThread(A, "a1").messages.at(-1)!.text).toContain("could not tell which");
  });

  it("an agent with no key or spend cap leaves the message unread to try again later", async () => {
    await gw.sendToAgent({ agent: A, ...me, text: "Please change the title." }, { now: () => T0 + 140_000, model: chat() });
    const broken = () => async () => { throw new NeedsAdmin("No Claude key is set for this agent."); };
    expect(await w.runConversationWorker({ now: T0 + 150_000, model: broken })).toMatchObject({ threads: 1, skipped: 1 });
    expect(gs.unreadByWorker(A, "a1")).toHaveLength(1);
  });
});

describe("every agent", () => {
  it.each(modelAgents.map((a) => [a.slug, a.name] as const))("an agent with a model has its conversations read, and with nothing done yet no model is called: %s (%s)", async (slug) => {
    let calls = 0;
    await gw.sendToAgent({ agent: slug, adminId: "z9", adminEmail: "z@example.com", text: "Please redo the last thing." }, { now: () => T0, model: chat() });
    // other tests leave threads behind, and a pass reads a few at a time: go on until this one has been read, counting only this agent's model calls
    for (let i = 0; i < 30 && gs.unreadByWorker(slug, "z9").length; i++) await w.runConversationWorker({ now: T0 + 1, model: () => async (user: string) => { if (user.includes("Please redo the last thing.")) calls++; return { text: "{}", tokensIn: 0, tokensOut: 0, costUsd: 0 }; } });
    expect(calls).toBe(0); // nothing finished from a conversation, so nothing a correction could be about
    expect(gs.unreadByWorker(slug, "z9")).toHaveLength(0);
  });

  it.each(rulesAgents.map((a) => [a.slug, a.name] as const))("a rules agent's thread is marked read without a model call: %s (%s)", async (slug) => {
    let calls = 0;
    await gw.sendToAgent({ agent: slug, adminId: "z9", adminEmail: "z@example.com", text: "Fix the last thing." }, { now: () => T0 });
    for (let i = 0; i < 30 && gs.unreadByWorker(slug, "z9").length; i++) await w.runConversationWorker({ now: T0 + 1, model: () => async (user: string) => { if (user.includes("Fix the last thing.")) calls++; return { text: "{}", tokensIn: 0, tokensOut: 0, costUsd: 0 }; } });
    expect(calls).toBe(0);
    expect(gs.unreadByWorker(slug, "z9")).toHaveLength(0);
  });

  it("parses the model's answer and refuses a revision when the model's answer is not JSON", () => {
    expect(w.parseCorrection('Sure: {"correction": true, "target": "job_X", "instruction": "do y", "reason": "r"}')).toMatchObject({ correction: true, target: "job_X" });
    expect(w.parseCorrection("no json here")).toBeNull();
    expect(w.parseCorrection('{"correction": "yes"}')).toMatchObject({ correction: false });
  });
});
