// The communication gateway: every AI agent and AI employee can be written to. No network: the model is a fake that records what it is given.

import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "gateway-"));
const FILES = { AGENT_CONVERSATIONS_PATH: "convo", AGENT_NOTIFICATIONS_PATH: "notify", AGENT_CONFIG_STORE_PATH: "config", AGENT_RUNS_STORE_PATH: "runs", ADMIN_AUDIT_PATH: "audit", AGENT_LONG_TASKS_PATH: "tasks", AGENT_LONG_TASK_CHECKPOINTS_PATH: "checkpoints", AGENT_TASK_ACTIONS_PATH: "actions", AGENT_PROACTIVITY_PATH: "proactivity" };
for (const [k, f] of Object.entries(FILES)) { process.env[k] = path.join(dir, `${f}.json`); writeFileSync(path.join(dir, `${f}.json`), "{}"); }

const gw = await import("../gateway");
const gs = await import("../store");
const { RATE_LIMIT } = await import("../types");
const agents = await import("../../store");
const lt = await import("../../long-tasks/store");
const ns = await import("../../notify/store");
const px = await import("../../proactivity/store");

const all = agents.listAgents();
const modelAgents = all.filter((a) => a.cls !== "C");
const rulesAgents = all.filter((a) => a.cls === "C");
const T0 = Date.UTC(2026, 11, 20, 4, 0, 0);
const A = "ai-content-agent";
const me = { adminId: "a1", adminEmail: "admin@example.com" };

const prompts: string[] = [];
const model = (text = "Here is my answer.") => async (user: string) => { prompts.push(user); return { text, tokensIn: 10, tokensOut: 5, costUsd: 0.0002 }; };

describe("the gateway reaches every agent", () => {
  it.each(modelAgents.map((a) => [a.slug, a.name] as const))("an agent with a model answers as itself and the thread keeps both sides: %s (%s)", async (slug) => {
    const r = await gw.sendToAgent({ agent: slug, ...me, text: "How is the week going?" }, { now: () => T0, model: model("Going well.") });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.reply).toMatchObject({ from: "agent", text: "Going well.", costUsd: 0.0002 });
    expect(r.sent).toMatchObject({ from: "admin", by: "admin@example.com" });
    expect(gs.getThread(slug, "a1").messages.map((m) => m.from)).toEqual(["admin", "agent"]);
  });

  it.each(rulesAgents.map((a) => [a.slug, a.name] as const))("a rules agent answers with a status report and says it has no model: %s (%s)", async (slug) => {
    const before = prompts.length;
    const r = await gw.sendToAgent({ agent: slug, ...me, text: "What are you doing?" }, { now: () => T0, model: model() });
    expect(r.ok && r.reply.from === "agent" && /no model/.test(r.reply.text)).toBe(true);
    expect(prompts.length).toBe(before); // no model call
  });
});

describe("what the agent is shown, and what it may do", () => {
  it("sees the recent thread and the notification being answered", async () => {
    ns.addNotification(A, "job.failed", { title: "Report failed", body: "The source was empty." }, T0);
    const n = ns.inboxOf(A).find((x) => x.title === "Report failed")!;
    prompts.length = 0;
    await gw.sendToAgent({ agent: A, ...me, text: "Try again with last month's data.", about: n.id }, { now: () => T0 + 1000, model: model() });
    const p = prompts[0];
    expect(p).toContain("Try again with last month's data.");
    expect(p).toContain("Report failed");
    expect(p).toContain("The source was empty.");
    expect(p).toContain("How is the week going?"); // from the earlier message in the same thread
    expect(gs.getThread(A, "a1").messages.at(-2)!.about).toBe(n.id);
  });

  it("/task queues a long task for an agent with a model, and a rules agent refuses it", async () => {
    const r = await gw.sendToAgent({ agent: A, ...me, text: "/task Write the weekly report for the dental clinic" }, { now: () => T0 + 2000, model: model() });
    expect(r.ok && r.reply.jobId).toMatch(/^job_/);
    expect(lt.listTasks(A).some((t) => t.source === "conversation" && t.title.startsWith("Write the weekly report"))).toBe(true);
    const rules = rulesAgents[0].slug;
    const bad = await gw.sendToAgent({ agent: rules, ...me, text: "/task do something" }, { now: () => T0 + 2000, model: model() });
    expect(bad.ok && bad.reply.jobId).toBe("");
    expect(lt.listTasks(rules)).toHaveLength(0);
  });

  it("an agent that cannot answer says why instead of failing the request", async () => {
    const { NeedsAdmin } = await import("../../long-tasks/agent-model");
    const r = await gw.sendToAgent({ agent: A, ...me, text: "Hello?" }, { now: () => T0 + 3000, model: async () => { throw new NeedsAdmin("No Claude key is set for this agent."); } });
    expect(r.ok && r.reply.from === "system" && r.reply.text.includes("No Claude key")).toBe(true);
  });

  it("a rules agent's report lists the events it wakes for and the conditions", () => {
    const slug = rulesAgents[0].slug;
    const admin = { id: "a1", email: "admin@example.com" };
    expect(px.saveConfig(slug, { enabled: true, events: [{ type: "audit.completed", enabled: true, conditions: [{ field: "city", op: "is", value: "Pune" }] }] }, admin, T0).ok).toBe(true);
    const text = gw.rulesReply(slug);
    expect(text).toContain("AI audit finished");
    expect(text).toContain("city is Pune");
  });
});

describe("limits and privacy", () => {
  it("refuses an empty message, one that is too long, an unknown agent, and too many in a short time", async () => {
    expect((await gw.sendToAgent({ agent: A, ...me, text: "   " }, { model: model() })).ok).toBe(false);
    expect((await gw.sendToAgent({ agent: A, ...me, text: "x".repeat(4001) }, { model: model() })).ok).toBe(false);
    expect(await gw.sendToAgent({ agent: "nope", ...me, text: "hi" }, { model: model() })).toMatchObject({ ok: false, status: 404 });
    const other = "ai-sales-agent";
    let last: Awaited<ReturnType<typeof gw.sendToAgent>> | null = null;
    for (let i = 0; i < RATE_LIMIT.messages + 1; i++) last = await gw.sendToAgent({ agent: other, ...me, adminId: "a7", text: `m${i}` }, { now: () => T0 + 10 * 3_600_000, model: model() });
    expect(last).toMatchObject({ ok: false, status: 429 });
    const later = await gw.sendToAgent({ agent: other, ...me, adminId: "a7", text: "again" }, { now: () => T0 + 10 * 3_600_000 + RATE_LIMIT.windowMs + 1, model: model() });
    expect(later.ok).toBe(true);
  });

  it("each admin has their own thread with an agent, and clearing one leaves the other", async () => {
    await gw.sendToAgent({ agent: A, adminId: "b1", adminEmail: "b@example.com", text: "private to b1" }, { now: () => T0 + 20 * 3_600_000, model: model() });
    expect(gs.getThread(A, "b1").messages.some((m) => m.text === "private to b1")).toBe(true);
    expect(gs.getThread(A, "a1").messages.some((m) => m.text === "private to b1")).toBe(false);
    gs.clearThread(A, "b1");
    expect(gs.getThread(A, "b1").messages).toHaveLength(0);
    expect(gs.getThread(A, "a1").messages.length).toBeGreaterThan(0);
    expect(gs.threadsOf("a1").map((t) => t.agent)).toContain(A);
  });
});
