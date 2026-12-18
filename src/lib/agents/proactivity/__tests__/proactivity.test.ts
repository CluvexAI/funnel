// Proactivity: settings, the heartbeat, the events inbox, scheduled tasks, "is it worth your attention", and the same checked for EVERY agent.
// No network: the judging model is a fake that records every call, and the clock is set by the test.

import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "proactivity-"));
for (const [k, f] of Object.entries({ AGENT_CONFIG_STORE_PATH: "config", AGENT_RUNS_STORE_PATH: "runs", ADMIN_AUDIT_PATH: "audit", AGENT_LONG_TASKS_PATH: "tasks", AGENT_LONG_TASK_CHECKPOINTS_PATH: "checkpoints", AGENT_TASK_ACTIONS_PATH: "actions", AGENT_PROACTIVITY_PATH: "proactivity", CRM_STORE_PATH: "crm", CRM_INBOX_PATH: "crm-inbox" })) process.env[k] = path.join(dir, `${f}.json`);

const px = await import("../store");
const { wakeAgent, runProactivityTick, parseDecision, triagePrompt } = await import("../wake");
const { emitAgentEvent, cleanEvent } = await import("../events");
const { calendarSignals, signature } = await import("../signals");
const { EVENT_TYPES, MAX_MODEL_WAKES_PER_DAY } = await import("../types");
const lt = await import("../../long-tasks/store");
const { runLongTask } = await import("../../long-tasks/worker");
const agents = await import("../../store");
const sched = await import("../../schedule");
const crm = await import("@/lib/crm/store");
const { isValidCron } = await import("../../cron");

const admin = { id: "a1", email: "admin@example.com" };
const all = agents.listAgents();
const modelAgents = all.filter((a) => a.cls !== "C");
const rulesAgents = all.filter((a) => a.cls === "C");
const A = "ai-content-agent";
const T0 = Date.UTC(2026, 11, 20, 4, 0, 0); // 09:30 IST
const HOUR = 3_600_000;
const must = <T extends { ok: boolean }>(r: T): T => { if (!r.ok) throw new Error(JSON.stringify(r)); return r; };
const STANDING = "Follow up overdue lead tasks. Leave confirmed bookings alone.";

const triageCalls: string[] = [];
const fakeTriage = (answer: string) => async (_slug: string, user: string) => { triageCalls.push(user); return { text: answer, tokensIn: 50, tokensOut: 20, costUsd: 0.0005 }; };
const ACT = '{"act": true, "reason": "A follow-up is overdue.", "goal": "Send the overdue follow-up for the dental clinic lead."}';
const NO = '{"act": false, "reason": "Nothing here needs me."}';
const items = (n = 1) => () => Array.from({ length: n }, (_, i) => ({ source: "crm-task" as const, id: `t${i}`, title: `Follow-up: item ${i}`, at: T0 - HOUR, state: "overdue" as const }));
const nothing = () => [];
const enable = (slug: string, extra: object = {}) => must(px.saveConfig(slug, { enabled: true, standing: STANDING, heartbeat: { enabled: true, everyMin: 30 }, ...extra }, admin, T0)) as { ok: true; config: import("../types").ProactiveConfig };

beforeEach(() => {
  for (const k of ["AGENT_LONG_TASKS_PATH", "AGENT_LONG_TASK_CHECKPOINTS_PATH", "AGENT_TASK_ACTIONS_PATH"]) writeFileSync(process.env[k]!, JSON.stringify(k === "AGENT_LONG_TASK_CHECKPOINTS_PATH" ? { threads: {} } : k === "AGENT_TASK_ACTIONS_PATH" ? { tasks: {} } : { tasks: [] }));
  writeFileSync(process.env.AGENT_PROACTIVITY_PATH!, JSON.stringify({ config: {}, inbox: {}, wakes: {} }));
  triageCalls.length = 0;
});

describe("settings", () => {
  it("everything is off by default, and the heartbeat is every 30 minutes when turned on", () => {
    const c = px.getConfig(A);
    expect(c.enabled).toBe(false);
    expect(c.heartbeat).toMatchObject({ enabled: false, everyMin: 30, quiet: null });
    expect(c.events.map((e) => e.type)).toEqual([...EVENT_TYPES]);
    expect(c.events.every((e) => !e.enabled)).toBe(true);
    const on = enable(A).config;
    expect(on.heartbeat.nextAt).toBe(T0 + 30 * 60_000);
  });

  it("the heartbeat and events need standing instructions, because that is how the agent decides", () => {
    expect(px.saveConfig(A, { heartbeat: { enabled: true } }, admin, T0).ok).toBe(false);
    expect(px.saveConfig(A, { events: [{ type: "lead.captured", enabled: true }] }, admin, T0).ok).toBe(false);
    expect(px.saveConfig(A, { standing: "x".repeat(4001) }, admin, T0).ok).toBe(false);
    expect(px.saveConfig(A, { standing: STANDING, heartbeat: { enabled: true } }, admin, T0).ok).toBe(true);
  });

  it("checks the interval, the quiet hours, the cooldown and the event names", () => {
    expect(px.saveConfig(A, { standing: STANDING, heartbeat: { everyMin: 5 } }, admin, T0).ok).toBe(false);
    expect(px.saveConfig(A, { standing: STANDING, heartbeat: { everyMin: 2000 } }, admin, T0).ok).toBe(false);
    expect(px.saveConfig(A, { standing: STANDING, heartbeat: { quiet: { from: 25, to: 3 } } }, admin, T0).ok).toBe(false);
    expect(px.saveConfig(A, { standing: STANDING, events: [{ type: "made.up" }] }, admin, T0).ok).toBe(false);
    expect(px.saveConfig(A, { standing: STANDING, events: [{ type: "lead.captured", cooldownMin: 0 }] }, admin, T0).ok).toBe(false);
    expect(px.saveConfig("no-such-agent", { enabled: true }, admin, T0).ok).toBe(false);
  });

  it("quiet hours can wrap past midnight (India time)", () => {
    const q = { from: 22, to: 7 };
    expect(px.inQuiet(q, Date.UTC(2026, 11, 20, 17, 30))).toBe(true); // 23:00 IST
    expect(px.inQuiet(q, Date.UTC(2026, 11, 20, 1, 0))).toBe(true); // 06:30 IST
    expect(px.inQuiet(q, T0)).toBe(false); // 09:30 IST
    expect(px.inQuiet(null, T0)).toBe(false);
  });
});

describe("the heartbeat", () => {
  it("wakes the agent once when it is due, sets the next time, and not before", () => {
    enable(A);
    expect(px.claimHeartbeat(A, T0 + 10 * 60_000)).toBeNull();
    expect(px.claimHeartbeat(A, T0 + 30 * 60_000)).toBe("due");
    expect(px.claimHeartbeat(A, T0 + 30 * 60_000)).toBeNull(); // a second tick in the same moment finds it already taken
    const c = px.getConfig(A).heartbeat;
    expect(c.lastAt).toBe(T0 + 30 * 60_000);
    expect(c.nextAt).toBe(T0 + 60 * 60_000);
  });

  it("inside quiet hours the time passes without waking the agent", () => {
    enable(A, { heartbeat: { enabled: true, everyMin: 30, quiet: { from: 9, to: 11 } } });
    expect(px.claimHeartbeat(A, T0 + 30 * 60_000)).toBe("quiet");
    expect(px.getConfig(A).heartbeat.nextAt).toBe(T0 + 60 * 60_000);
  });

  it("a switched-off agent or heartbeat never wakes", () => {
    expect(px.claimHeartbeat(A, T0 + 99 * HOUR)).toBeNull();
    enable(A);
    px.saveConfig(A, { enabled: false }, admin, T0);
    expect(px.claimHeartbeat(A, T0 + 99 * HOUR)).toBeNull();
  });
});

describe("is it worth your attention", () => {
  it("with nothing in the calendar it goes back to sleep without calling the model, and a run of those is one line", async () => {
    enable(A);
    for (let i = 0; i < 3; i++) {
      const w = await wakeAgent(A, "heartbeat", [], { triage: fakeTriage(ACT), signals: nothing, now: T0 + i * 30 * 60_000 });
      expect(w!.decision).toBe("nothing-to-look-at");
      expect(w!.usedModel).toBe(false);
    }
    expect(triageCalls).toHaveLength(0);
    expect(px.listWakes(A)).toHaveLength(1);
    expect(px.listWakes(A)[0].detail).toBe("×3");
  });

  it("with something new it judges once; if it is worth it, the work goes into the queue as a job", async () => {
    enable(A);
    const w = (await wakeAgent(A, "heartbeat", [], { triage: fakeTriage(ACT), signals: items(2), now: T0 }))!;
    expect(w).toMatchObject({ decision: "acted", usedModel: true, signals: 2 });
    expect(w.jobId).toMatch(/^job_/);
    expect(triageCalls).toHaveLength(1);
    expect(triageCalls[0]).toContain(STANDING); // the standing instructions are what it judges by
    expect(triageCalls[0]).toContain("[overdue] Follow-up: item 0");
    const job = lt.getTask(w.jobId)!;
    expect(job).toMatchObject({ agent: A, status: "queued", source: "proactive", workspace: null });
    expect(job.goal).toContain("overdue follow-up");
    expect(job.goal).toContain(STANDING);
  });

  it("not worth it is a normal answer: no job, and the reason is kept", async () => {
    enable(A);
    const w = (await wakeAgent(A, "heartbeat", [], { triage: fakeTriage(NO), signals: items(), now: T0 }))!;
    expect(w).toMatchObject({ decision: "not-worth-it", reason: "Nothing here needs me.", jobId: "" });
    expect(lt.listTasks(A)).toHaveLength(0);
  });

  it("the same items as last time do not call the model again, and a changed list does", async () => {
    enable(A);
    await wakeAgent(A, "heartbeat", [], { triage: fakeTriage(NO), signals: items(1), now: T0 });
    const again = (await wakeAgent(A, "heartbeat", [], { triage: fakeTriage(NO), signals: items(1), now: T0 + 30 * 60_000 }))!;
    expect(again.decision).toBe("nothing-to-look-at");
    expect(triageCalls).toHaveLength(1);
    await wakeAgent(A, "heartbeat", [], { triage: fakeTriage(NO), signals: items(2), now: T0 + 60 * 60_000 });
    expect(triageCalls).toHaveLength(2);
  });

  it("an answer it cannot read starts nothing, and an act with no goal is not an act", async () => {
    enable(A);
    expect((await wakeAgent(A, "heartbeat", [], { triage: fakeTriage("I think maybe?"), signals: items(1), now: T0 }))!.decision).toBe("failed");
    expect((await wakeAgent(A, "heartbeat", [], { triage: fakeTriage('{"act": true, "reason": "x"}'), signals: items(2), now: T0 + HOUR }))!.decision).toBe("not-worth-it");
    expect(lt.listTasks(A)).toHaveLength(0);
    expect(parseDecision('Sure! {"act": "yes"}').ok).toBe(false);
    expect(parseDecision('```json\n{"act": true, "reason": "r", "goal": "g"}\n```')).toMatchObject({ ok: true, act: true, goal: "g" });
  });

  it("it stays asleep when the agent's spend is capped, or its wake-ups with the model for the day are used up", async () => {
    enable(A);
    for (let i = 0; i < MAX_MODEL_WAKES_PER_DAY; i++) px.recordWake(A, { at: T0, trigger: "heartbeat", detail: "", signals: 1, decision: "not-worth-it", reason: "", jobId: "", costUsd: 0, usedModel: true, sig: `s${i}` });
    const w = (await wakeAgent(A, "heartbeat", [], { triage: fakeTriage(ACT), signals: items(), now: T0 + HOUR }))!;
    expect(w.decision).toBe("skipped");
    expect(w.reason).toContain("today");
    expect(triageCalls).toHaveLength(0);
  });

  it("the question it is asked says what woke it and what is in front of it", () => {
    const p = triagePrompt(STANDING, "heartbeat", items(1)(), "");
    expect(p).toContain("regular check-in");
    expect(p).toContain("doing nothing is a good answer");
    expect(p).toContain('"act"');
  });
});

describe("the calendar it reads", () => {
  it("lists open follow-up tasks that are overdue or due soon, and leaves out done ones and far-off ones; no phone or email gets in", () => {
    const doc = {
      pipelines: [{ id: "p1", name: "Sales Pipeline", system: "sales" }], lanes: [{ id: "l1", pipelineId: "p1", name: "New Leads", sortOrder: 1 }],
      leads: [{ id: "ld1", pipelineId: "p1", laneId: "l1", name: "Anand Dental Clinic", email: "a@x.example", phone: "+91 98200 11111", updatedAt: T0, createdAt: T0 }], notes: [],
      tasks: [
        { id: "t-over", leadId: "ld1", type: "follow_up", title: "Call 9820011111 about the report", dueAt: T0 - 2 * HOUR, status: "open", createdAt: T0 },
        { id: "t-soon", leadId: "ld1", type: "follow_up", title: "Send proposal", dueAt: T0 + HOUR, status: "open", createdAt: T0 },
        { id: "t-far", leadId: "ld1", type: "follow_up", title: "Far future", dueAt: T0 + 5 * 24 * HOUR, status: "open", createdAt: T0 },
        { id: "t-done", leadId: "ld1", type: "follow_up", title: "Already done", dueAt: T0 - HOUR, status: "done", createdAt: T0 },
      ],
    };
    must(crm.writeCrm(doc, crm.readCrm(null).rev, [], T0, null));
    const s = calendarSignals(T0);
    expect(s.map((x) => x.id)).toEqual(["t-over", "t-soon"]);
    expect(s[0].state).toBe("overdue");
    expect(s[1].state).toBe("due");
    const text = JSON.stringify(s);
    expect(text).toContain("Anand Dental Clinic");
    for (const secret of ["9820011111", "a@x.example", "98200"]) expect(text).not.toContain(secret);
  });

  it("the same items give the same fingerprint, and a state change is news", () => {
    const a = items(2)();
    expect(signature(a)).toBe(signature([...a].reverse()));
    expect(signature(a)).not.toBe(signature([{ ...a[0], state: "due" as const }, a[1]]));
  });
});

describe("events from the application", () => {
  const WS = "ws_reseller_1";
  it("only agents that asked for that event are told; the rest of the facts are dropped and cleaned", () => {
    enable(A, { events: [{ type: "lead.captured", enabled: true, instruction: "Research the business." }] });
    px.saveConfig("ai-audit-agent", { enabled: true, standing: STANDING, events: [{ type: "booking.created", enabled: true }] }, admin, T0);
    const reached = emitAgentEvent("lead.captured", { name: "Asha K", city: "Pune", phone: "+91 98200 11111", email: "asha@x.example", category: "Yoga 9820011111", note: "secret" }, WS, T0);
    expect(reached).toBe(1);
    const [ev] = px.peekEvents(A);
    expect(ev.workspace).toBe(WS);
    expect(Object.keys(ev.data).sort()).toEqual(["category", "city", "name"]);
    expect(JSON.stringify(ev)).not.toMatch(/9820011111|asha@x|secret/);
    expect(px.peekEvents("ai-audit-agent")).toHaveLength(0);
    expect(cleanEvent("booking.created", { calendar: "Intro call", startAt: 12345, status: "pending", extra: "x" })).toEqual({ calendar: "Intro call", startAt: 12345, status: "pending" });
  });

  it("the same kind of event inside its cooldown does not wake the agent again", () => {
    enable(A, { events: [{ type: "lead.captured", enabled: true, cooldownMin: 10 }] });
    expect(emitAgentEvent("lead.captured", { name: "One" }, null, T0)).toBe(1);
    expect(emitAgentEvent("lead.captured", { name: "Two" }, null, T0 + 5 * 60_000)).toBe(0);
    expect(emitAgentEvent("lead.captured", { name: "Three" }, null, T0 + 11 * 60_000)).toBe(1);
  });

  it("an event wakes the agent at the next check, the job is queued first in line and works in that event's workspace", async () => {
    enable(A, { heartbeat: { enabled: false }, events: [{ type: "booking.created", enabled: true, instruction: "Prepare for the call." }] });
    emitAgentEvent("booking.created", { calendar: "Intro call", startAt: T0 + HOUR, status: "confirmed" }, WS, T0);
    const r = await runProactivityTick(T0, { triage: fakeTriage(ACT) });
    expect(r).toMatchObject({ events: 1, acted: 1 });
    expect(triageCalls[0]).toContain("Booking made");
    expect(triageCalls[0]).toContain("Prepare for the call.");
    const job = lt.listTasks(A)[0];
    expect(job).toMatchObject({ source: "proactive", priority: 1, workspace: WS });
    expect(px.peekEvents(A)).toHaveLength(0); // taken
    expect((await runProactivityTick(T0, { triage: fakeTriage(ACT) })).events).toBe(0);
  });

  it("an emit never throws, even for nonsense", () => {
    expect(() => emitAgentEvent("lead.captured", null as never)).not.toThrow();
    expect(() => emitAgentEvent("nope" as never, {})).not.toThrow();
  });
});

describe("the tick", () => {
  it("wakes the agent whose heartbeat is due, once, and queues the job; a second tick the same minute does nothing more", async () => {
    enable(A);
    const at = T0 + 30 * 60_000;
    const first = await runProactivityTick(at, { triage: fakeTriage(ACT), signals: items(1) });
    expect(first).toMatchObject({ heartbeats: 1, acted: 1 });
    const second = await runProactivityTick(at, { triage: fakeTriage(ACT), signals: items(1) });
    expect(second.heartbeats).toBe(0);
    expect(lt.listTasks(A)).toHaveLength(1);
    expect(triageCalls).toHaveLength(1);
  });
});

describe("scheduled tasks", () => {
  it("a cron time puts the task in the queue, with no judging, once per time slot", async () => {
    must(agents.saveSchedule(A, { cron: "* * * * *", task: "run_job", label: "Morning check", goal: "Review yesterday's leads and write a summary." }, admin, isValidCron));
    const at = Date.now() + 120_000;
    const r1 = await sched.runDueAgentSchedules(at);
    expect(r1.ran).toBe(1);
    const jobs = lt.listTasks(A);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ source: "schedule", goal: "Review yesterday's leads and write a summary." });
    expect(triageCalls).toHaveLength(0); // the time is the reason: no model call to decide
    const slot = agents.listSchedules(A)[0].lastResult;
    expect(slot).toContain(jobs[0].id);
  });

  it("needs a task to do, and an agent with a model", () => {
    expect(agents.saveSchedule(A, { cron: "0 9 * * *", task: "run_job", label: "x" }, admin, isValidCron).ok).toBe(false);
    for (const r of rulesAgents) expect(agents.saveSchedule(r.slug, { cron: "0 9 * * *", task: "run_job", goal: "do it" }, admin, isValidCron).ok).toBe(false);
    expect(agents.saveSchedule(A, { cron: "0 9 * * *", task: "run_job", goal: "do it" }, admin, isValidCron).ok).toBe(true);
  });
});

describe.each(modelAgents.map((a) => [a.slug, a.name] as const))("every agent with a model: %s (%s)", (slug) => {
  it("can be woken by heartbeat and by an event, judges, and its job runs to the end", async () => {
    must(px.saveConfig(slug, { enabled: true, standing: STANDING, heartbeat: { enabled: true, everyMin: 30 }, events: [{ type: "payment.received", enabled: true, instruction: "Check the payment." }] }, admin, T0));
    // heartbeat
    const hb = await runProactivityTick(T0 + 30 * 60_000, { triage: fakeTriage(ACT), signals: items(1) });
    expect(hb.acted).toBeGreaterThanOrEqual(1);
    const job = lt.listTasks(slug).find((t) => t.source === "proactive")!;
    expect(job).toBeTruthy();
    // an event
    emitAgentEvent("payment.received", { gateway: "razorpay", orderId: "ord_1" }, null, T0 + HOUR);
    await runProactivityTick(T0 + HOUR, { triage: fakeTriage('{"act": true, "reason": "r", "goal": "Check the payment ord_1 and note it."}'), signals: nothing });
    expect(lt.listTasks(slug).length).toBe(2);
    // the heartbeat job runs through the same worker and queue as any other job
    const clock = { t: T0 };
    const model = () => async (user: string) => ({ text: user.includes("Break this goal") ? '["Look","Do"]' : user.includes("Write the final answer") ? "DONE" : "ok", tokensIn: 1, tokensOut: 1, costUsd: 0 });
    expect(await runLongTask(job.id, { model, now: () => clock.t, owner: "w1" })).toBe("done");
    expect(lt.getTask(job.id)!.completion?.id).toMatch(/^cmp_/);
  });
});

describe.each(rulesAgents.map((a) => [a.slug, a.name] as const))("every agent that runs on rules: %s (%s)", (slug) => {
  it("cannot do a heartbeat (no model to judge), and a manual wake-up is skipped without a model call", async () => {
    expect(px.saveConfig(slug, { enabled: true, heartbeat: { enabled: true } }, admin, T0).ok).toBe(false);
    expect(px.getConfig(slug).heartbeat.enabled).toBe(false);
    const w = (await wakeAgent(slug, "manual", [], { triage: fakeTriage(ACT), signals: items(), now: T0 }))!;
    expect(w.decision).toBe("skipped");
    expect(triageCalls).toHaveLength(0);
  });
  it("can be woken by an event: it is told, the wake-up is logged, no model is called and no job is queued", async () => {
    must(px.saveConfig(slug, { enabled: true, events: [{ type: "lead.captured", enabled: true }] }, admin, T0)); // no standing instructions needed
    emitAgentEvent("lead.captured", { name: "Dental Clinic", city: "Pune" }, null, T0 + HOUR);
    const before = triageCalls.length;
    const r = await runProactivityTick(T0 + HOUR, { triage: fakeTriage(ACT), signals: nothing });
    expect(r.events).toBeGreaterThanOrEqual(1);
    const w = px.listWakes(slug)[0];
    expect(w.decision).toBe("noted");
    expect(w.trigger).toBe("event");
    expect(w.usedModel).toBe(false);
    expect(w.reason).toContain("Dental Clinic");
    expect(triageCalls.length).toBe(before);
    expect(lt.listTasks(slug)).toHaveLength(0);
  });
  it("its standing conditions decide: an event that fails them is left alone, one that meets them is acted on, with the reason", async () => {
    must(px.saveConfig(slug, { enabled: true, events: [{ type: "audit.completed", enabled: true, cooldownMin: 1, conditions: [{ field: "city", op: "is", value: "Pune" }, { field: "score", op: "at-most", value: "70" }] }] }, admin, T0));
    expect(px.getConfig(slug).events.find((e) => e.type === "audit.completed")!.conditions).toHaveLength(2);
    emitAgentEvent("audit.completed", { name: "A", city: "Delhi", score: 40 }, null, T0 + HOUR);
    await runProactivityTick(T0 + HOUR, { triage: fakeTriage(ACT), signals: nothing });
    expect(px.listWakes(slug)[0].decision).toBe("not-worth-it");
    expect(px.listWakes(slug)[0].reason).toContain("city is Pune");
    emitAgentEvent("audit.completed", { name: "B", city: "pune", score: 55 }, null, T0 + 3 * HOUR);
    await runProactivityTick(T0 + 3 * HOUR, { triage: fakeTriage(ACT), signals: nothing });
    expect(px.listWakes(slug)[0].decision).toBe("noted");
    expect(px.listWakes(slug)[0].reason).toContain("conditions held");
    expect(triageCalls.length).toBe(0);
  });
  it("refuses a condition on something the event does not carry, a non-number for a number test, or too many", () => {
    const ev = (conditions: unknown) => px.saveConfig(slug, { enabled: true, events: [{ type: "lead.captured", enabled: true, conditions }] }, admin, T0).ok;
    expect(ev([{ field: "phone", op: "is", value: "x" }])).toBe(false);
    expect(ev([{ field: "city", op: "is", value: "" }])).toBe(false);
    expect(ev([{ field: "name", op: "at-least", value: "abc" }])).toBe(false);
    expect(ev(Array.from({ length: 6 }, () => ({ field: "city", op: "is", value: "x" })))).toBe(false);
    expect(ev([{ field: "city", op: "contains", value: "pun" }])).toBe(true);
  });
});

describe("the rules decision engine", () => {
  it("compares text without case, numbers as numbers, and treats a missing field as failing", async () => {
    const { holds, decideByRules } = await import("../decide");
    const data = { city: "Pune", score: 55 };
    expect(holds({ field: "city", op: "is", value: "pune" }, data)).toBe(true);
    expect(holds({ field: "city", op: "contains", value: "un" }, data)).toBe(true);
    expect(holds({ field: "score", op: "at-least", value: "50" }, data)).toBe(true);
    expect(holds({ field: "score", op: "at-most", value: "50" }, data)).toBe(false);
    expect(holds({ field: "category", op: "is", value: "dentist" }, data)).toBe(false);
    expect(holds({ field: "category", op: "is-not", value: "dentist" }, data)).toBe(true);
    expect(decideByRules([], data).act).toBe(true);
  });
});
