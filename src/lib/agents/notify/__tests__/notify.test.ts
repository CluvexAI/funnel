// Agent notifications: priority, each agent's minimum, each admin's preferences (minimum, quiet hours, muted agents), folding, and that the platform's own events reach the inbox.
// No network; the clock is set by the test.

import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "notify-"));
for (const [k, f] of Object.entries({ AGENT_NOTIFICATIONS_PATH: "notify", AGENT_CONFIG_STORE_PATH: "config", AGENT_RUNS_STORE_PATH: "runs", ADMIN_AUDIT_PATH: "audit", AGENT_LONG_TASKS_PATH: "tasks", AGENT_LONG_TASK_CHECKPOINTS_PATH: "checkpoints", AGENT_TASK_ACTIONS_PATH: "actions", AGENT_PROACTIVITY_PATH: "proactivity" })) process.env[k] = path.join(dir, `${f}.json`);
for (const f of ["notify", "config", "runs", "audit", "tasks", "checkpoints", "actions", "proactivity"]) writeFileSync(path.join(dir, `${f}.json`), "{}");

const ns = await import("../store");
const { notifyAdmins } = await import("../emit");
const { visibleTo, inQuiet, DEFAULT_PREFS, DEFAULT_AGENT_NOTIFY, KINDS } = await import("../types");
const agents = await import("../../store");
const lt = await import("../../long-tasks/store");

const T0 = Date.UTC(2026, 11, 20, 4, 0, 0); // 09:30 IST
const HOUR = 3_600_000;
const A = "ai-content-agent";
const known = agents.listAgents().map((a) => a.slug);
const titles = (admin: string, now = T0 + 1) => ns.deliveredTo(admin, now).map((n) => n.title);

describe("priority, the agent's minimum and the admin's preferences", () => {
  it("every kind has a priority and every agent starts at normal", () => {
    for (const k of Object.values(KINDS)) expect(["low", "normal", "high", "urgent"]).toContain(k.priority);
    for (const a of agents.listAgents()) expect(ns.getAgentNotify(a.slug)).toEqual(DEFAULT_AGENT_NOTIFY);
  });

  it("everything is kept in the agent's inbox, but only what clears the agent's minimum reaches an admin", () => {
    ns.addNotification(A, "wake.noted", { title: "low one" }, T0);
    ns.addNotification(A, "job.done", { title: "normal one" }, T0);
    ns.addNotification(A, "job.failed", { title: "high one" }, T0);
    expect(ns.inboxOf(A).map((n) => n.title)).toEqual(expect.arrayContaining(["low one", "normal one", "high one"]));
    expect(titles("a1")).toEqual(expect.arrayContaining(["normal one", "high one"]));
    expect(titles("a1")).not.toContain("low one");
    ns.saveAgentNotify(A, { minPriority: "high" });
    expect(titles("a1")).toEqual(expect.arrayContaining(["high one"]));
    expect(titles("a1")).not.toContain("normal one");
    ns.saveAgentNotify(A, { enabled: false });
    expect(titles("a1")).toHaveLength(0);
    expect(ns.inboxOf(A).length).toBeGreaterThanOrEqual(3); // still kept
    ns.saveAgentNotify(A, { enabled: true, minPriority: "normal" });
  });

  it("an admin's own minimum, muted agents and read state are theirs alone", () => {
    expect(ns.savePrefs("a2", { minPriority: "high" }, known).ok).toBe(true);
    expect(titles("a2")).not.toContain("normal one");
    expect(titles("a1")).toContain("normal one");
    ns.savePrefs("a2", { minPriority: "low", muted: [A] }, known);
    expect(titles("a2")).toHaveLength(0);
    ns.addNotification(A, "agent.stopped", { title: "cap reached" }, T0 + 5);
    expect(titles("a2", T0 + 6)).toEqual(["Cap reached".toLowerCase()]); // urgent gets through a mute
    const before = ns.unreadFor("a1", T0 + 6);
    ns.markRead("a1", "all", T0 + 6);
    expect(ns.unreadFor("a1", T0 + 6)).toBe(0);
    expect(ns.unreadFor("a3", T0 + 6)).toBeGreaterThan(0);
    expect(before).toBeGreaterThan(0);
  });

  it("quiet hours hold lower priorities until they end, and never hold urgent", () => {
    const q = { ...DEFAULT_PREFS, quiet: { from: 22, to: 7 } };
    const cfg = DEFAULT_AGENT_NOTIFY;
    const night = Date.UTC(2026, 11, 20, 18, 0, 0); // 23:30 IST
    const morning = night + 9 * HOUR; // 08:30 IST ... still in 22-7? no: 8:30 is after 7
    expect(inQuiet(q.quiet, night)).toBe(true);
    expect(inQuiet(q.quiet, morning)).toBe(false);
    expect(visibleTo({ agent: A, priority: "high", at: night }, cfg, q, night + 1)).toBe(false); // held
    expect(visibleTo({ agent: A, priority: "high", at: night }, cfg, q, morning)).toBe(true); // released after quiet hours
    expect(visibleTo({ agent: A, priority: "urgent", at: night }, cfg, q, night + 1)).toBe(true);
    expect(visibleTo({ agent: A, priority: "high", at: morning }, cfg, q, morning)).toBe(true);
  });

  it("refuses a bad priority or bad quiet hours or a made-up agent, and folds a repeat", () => {
    expect(ns.saveAgentNotify(A, { minPriority: "loud" }).ok).toBe(false);
    expect(ns.savePrefs("a9", { minPriority: "loud" }, known).ok).toBe(false);
    expect(ns.savePrefs("a9", { quiet: { from: 25, to: 1 } }, known).ok).toBe(false);
    expect(ns.savePrefs("a9", { muted: ["nope", A] }, known)).toMatchObject({ ok: true, prefs: { muted: [A] } });
    const first = ns.addNotification("ai-sales-agent", "job.failed", { title: "same" }, T0 + 100)!;
    const again = ns.addNotification("ai-sales-agent", "job.failed", { title: "same" }, T0 + 200)!;
    expect(again.id).toBe(first.id);
    expect(again.count).toBe(2);
    expect(ns.addNotification("ai-sales-agent", "job.failed", { title: "same" }, T0 + 20 * 60_000)!.id).not.toBe(first.id);
  });
});

describe("the platform tells the admins", () => {
  it("a finished and a failed long task, and an approval, reach the agent's inbox with the right priority", () => {
    const made = lt.createTask(A, { title: "Write the report", goal: "Write the weekly report." }, "test", T0);
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    lt.timeOutTask(made.task.id, T0 + 1000);
    const failed = ns.inboxOf(A).find((n) => n.kind === "job.failed" && n.title.includes("Write the report"));
    expect(failed?.priority).toBe("high");
    agents.queueApproval(A, "Send the email", "To the lead", T0);
    expect(ns.inboxOf(A).find((n) => n.kind === "approval.needed")?.priority).toBe("high");
  });

  it("notifyAdmins never throws", () => {
    expect(() => notifyAdmins("", "job.done", "")).not.toThrow();
  });

  it("every one of the agents can send and have its settings saved", () => {
    for (const slug of known) {
      expect(ns.saveAgentNotify(slug, { enabled: true, minPriority: "low" }).ok).toBe(true);
      notifyAdmins(slug, "wake.acted", "x", "y", "", undefined, T0 + 500);
      expect(ns.inboxOf(slug).length).toBeGreaterThan(0);
    }
  });
});

describe("an agent flags that it needs a person", () => {
  it("only agents with a model get the tool; it caps the priority at high and limits how often", async () => {
    const { toolDefsFor } = await import("../../tool-defs");
    const { runAttentionTool, MAX_FLAGS_PER_HOUR } = await import("../agent-tools");
    for (const a of agents.listAgents()) {
      const has = toolDefsFor(a.slug).some((d) => d.name === "flag_attention");
      expect(has).toBe(a.cls !== "C");
    }
    expect(runAttentionTool(A, { title: "", why: "x" }).ok).toBe(false);
    const r = runAttentionTool(A, { title: "Refund over limit", why: "A refund of 40,000 needs sign-off.", priority: "urgent" }, T0 + 10 * HOUR);
    expect(r.ok).toBe(true);
    const sent = ns.inboxOf(A).find((n) => n.title === "Refund over limit")!;
    expect(sent.kind).toBe("agent.flagged");
    expect(sent.priority).toBe("normal"); // "urgent" is not the agent's to send: an unknown value falls back to normal
    expect(runAttentionTool(A, { title: "Big one", why: "y", priority: "high" }, T0 + 10 * HOUR).ok).toBe(true);
    expect(ns.inboxOf(A).find((n) => n.title === "Big one")!.priority).toBe("high");
    for (let i = 0; i < MAX_FLAGS_PER_HOUR; i++) runAttentionTool(A, { title: `t${i}`, why: "y" }, T0 + 10 * HOUR + i);
    expect(runAttentionTool(A, { title: "one more", why: "y" }, T0 + 10 * HOUR + 99).ok).toBe(false);
    expect(runAttentionTool(A, { title: "later", why: "y" }, T0 + 12 * HOUR).ok).toBe(true); // an hour later it may flag again
  });

  it("the pop-up preference is saved, defaults to high, and refuses a made-up value", () => {
    expect(ns.getPrefs("p1").popup).toBe("high");
    expect(ns.savePrefs("p1", { popup: "off" }, known)).toMatchObject({ ok: true, prefs: { popup: "off" } });
    expect(ns.savePrefs("p1", { popup: "urgent" }, known).ok).toBe(true);
    expect(ns.savePrefs("p1", { popup: "loud" }, known).ok).toBe(false);
  });
});
