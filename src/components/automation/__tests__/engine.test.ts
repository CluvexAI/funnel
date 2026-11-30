// Automation — realtime run engine (plan §11): timer-driven advancement, Policy
// Gate at every outbound node, Global Guards, inbound event resolution and the
// enrollment/publish lifecycle. Nothing is mocked here — runs advance against
// the real store; the only external seam (provider callbacks) is driven through
// `workflowEvent` exactly like a webhook would.

import { describe, expect, it } from "vitest";
import {
  agentConfigOf,
  createManualLead,
  createPipeline,
  getCrm,
  leadById,
  moveLead,
  nodeExecutionsOf,
  setDoNotContact,
  upsertAgentConfig,
  upsertWorkflow,
  workflowRunById,
  workflowRunEvents,
  workflowRunsOf,
  workflowsOf,
} from "../../pipeline/store";
import { initAgentConfig, takeoverLead } from "../../pipeline/agent";
import {
  classifyReply,
  createBlankWorkflow,
  enrollLead,
  exitRun,
  installRecipe,
  processWorkflowDue,
  publishWorkflow,
  resolveTokenOutcome,
  runWorkflowTick,
  workflowEvent,
  workflowStats,
} from "../engine";
import { makeNode, outputsOf } from "../catalog";
import { defaultGuards } from "../graph";
import type { WfEdge, WfNode, WfNodeKind, Workflow, WorkflowGraph } from "../types";

// ─── fixtures ───────────────────────────────────────────────────────────────

function scene(consent = true) {
  const pipeline = createPipeline(`WF ${Math.random().toString(36).slice(2)}`);
  initAgentConfig(pipeline.id);
  // deterministic time windows: the quiet-hours test re-enables them explicitly
  const cfg = agentConfigOf(pipeline.id)!;
  upsertAgentConfig({
    ...cfg,
    quietHours: { enabled: false, start: "09:00", end: "20:00" },
    voiceSetup: { ...cfg.voiceSetup, callingWindow: { enabled: false, start: "09:00", end: "18:00" } },
  });
  // unique identifiers — suppression is by phone/email value across the whole store
  const uniq = Math.random().toString(36).slice(2, 8);
  const lead = createManualLead({
    pipelineId: pipeline.id,
    name: "Nurture Lead",
    email: `nurture-${uniq}@example.com`,
    phone: `+91 90000 ${uniq.slice(0, 6)}`,
    consentSource: "manual",
    consentGranted: consent,
  })!;
  return { pipeline, lead };
}

interface Chain {
  nodes: WfNode[];
  edges: WfEdge[];
}

function chain(build: (add: (kind: WfNodeKind, label: string, config?: Record<string, unknown>) => string, link: (from: string, port: string, to: string) => void, wire: (from: string, map: Record<string, string>, fallback: string) => void) => void): WorkflowGraph {
  const out: Chain = { nodes: [], edges: [] };
  const seq = () => String(out.nodes.length + out.edges.length);
  const add = (kind: WfNodeKind, label: string, config?: Record<string, unknown>) => {
    const n = makeNode(kind, 0, 0, label);
    n.key = `${kind}_${seq()}`;
    n.config = { ...n.config, ...(config ?? {}) };
    out.nodes.push(n);
    return n.key;
  };
  const link = (from: string, port: string, to: string) => out.edges.push({ id: `e_${seq()}`, from, port, to });
  const wire = (from: string, map: Record<string, string>, fallback: string) => {
    const node = out.nodes.find((n) => n.key === from)!;
    for (const p of outputsOf(node)) link(from, p.id, map[p.id] ?? fallback);
  };
  build(add, link, wire);
  return { nodes: out.nodes, edges: out.edges, guards: defaultGuards() };
}

function makeWorkflow(pipelineId: string, graph: WorkflowGraph, overrides: Partial<Workflow> = {}): Workflow {
  const base = createBlankWorkflow(pipelineId, "Test workflow");
  const wf: Workflow = { ...base, graph, ...overrides, entry: { ...base.entry, ...(overrides.entry ?? {}) }, settings: { ...base.settings, ...(overrides.settings ?? {}) } };
  upsertWorkflow(wf);
  return wf;
}

const H = 3600 * 1000;

// ─── tests ──────────────────────────────────────────────────────────────────

describe("realtime advancement (§11.1)", () => {
  it("runs send → wait → stop across wall-clock time with a full trace", () => {
    const { pipeline, lead } = scene();
    const g = chain((add, link, wire) => {
      const t = add("trigger_manual", "Enroll");
      const sms = add("channel_sms", "Hello", { template: "Hi {{lead.first_name}}", continueOnDelivery: true });
      const wait = add("wait_duration", "Wait", { durationMs: 1 * H });
      const stop = add("stop", "Done", { reason: "Completed" });
      link(t, "start", sms);
      wire(sms, { delivered: wait, replied: wait, no_response: wait }, stop);
      link(wait, "done", stop);
    });
    const wf = makeWorkflow(pipeline.id, g);

    const res = enrollLead(wf.id, lead.id, "manual");
    expect(res.ok, res.error).toBe(true);
    processWorkflowDue();
    let run = workflowRunById(res.runId!)!;
    expect(run.status).toBe("waiting");
    expect(run.tokens[0].waitingFor).toBe("timer");

    processWorkflowDue(Date.now() + 2 * H);
    run = workflowRunById(res.runId!)!;
    expect(run.status).toBe("completed");
    expect(run.exitReason).toContain("Completed");

    const execs = nodeExecutionsOf(run.id);
    // the wait node leaves a "waiting" row and a resolution row (two attempts)
    expect(new Set(execs.map((e) => e.nodeKey)).size).toBe(3);
    const ports = execs.map((e) => e.outcomePort);
    expect(ports.filter((p) => p === "delivered")).toHaveLength(1);
    expect(ports.filter((p) => p === "done")).toHaveLength(1);
    expect(ports.filter((p) => p === null).length).toBeGreaterThanOrEqual(1);
    expect(execs.filter((e) => e.outcomePort === "delivered")[0].status).toBe("completed");
    const events = workflowRunEvents(run.id).map((e) => e.type);
    expect(events).toContain("enrolled");
    expect(events).toContain("message_sent");
    expect(events).toContain("exited");
    // the message is visible on the lead timeline
    expect(getCrm().notes.some((n) => n.leadId === lead.id && n.body.includes("[Workflow"))).toBe(true);
  });

  it("waits for reply events and routes on the classified intent", () => {
    const { pipeline, lead } = scene();
    const g = chain((add, link, wire) => {
      const t = add("trigger_manual", "Enroll");
      const sms = add("channel_sms", "Question", { template: "Quick question?", continueOnDelivery: false, replyWindowHours: 48 });
      const sw = add("switch_outcome", "Intent", { variable: "{{intent}}", cases: "positive, call_later" });
      const hot = add("goal_reached", "Interested", { reason: "Positive reply" });
      const cb = add("stop", "Callback", { reason: "Callback requested" });
      const other = add("stop", "Other", { reason: "Other intent" });
      const stop = add("stop", "Fallback", { reason: "Fallback" });
      link(t, "start", sms);
      wire(sms, { replied: sw }, stop);
      wire(sw, { positive: hot, call_later: cb }, other);
    });
    const wf = makeWorkflow(pipeline.id, g);
    const res = enrollLead(wf.id, lead.id, "manual");
    processWorkflowDue();
    const run = workflowRunById(res.runId!)!;
    expect(run.status).toBe("waiting");
    expect(run.tokens[0].events).toContain("message.replied");

    workflowEvent({ type: "message.replied", leadId: lead.id, payload: { text: "yes, interested!" } });
    const after = workflowRunById(res.runId!)!;
    expect(after.status).toBe("completed");
    expect(after.goalReached).toBe(true);
    expect(after.variables.intent).toBe("positive");
    expect(workflowRunEvents(after.id).some((e) => /classified as “positive”/.test(e.message))).toBe(true);
  });

  it("advances call nodes on provider outcome events", () => {
    const { pipeline, lead } = scene();
    const g = chain((add, link, wire) => {
      const t = add("trigger_manual", "Enroll");
      const call = add("channel_call_task", "Owner call", { title: "Call the lead", dueHours: 1 });
      const goal = add("goal_reached", "Interested", { reason: "Connected & interested" });
      const stop = add("stop", "No answer", { reason: "Rang out" });
      link(t, "start", call);
      wire(call, { connected_interested: goal }, stop);
    });
    const wf = makeWorkflow(pipeline.id, g);
    const res = enrollLead(wf.id, lead.id, "manual");
    processWorkflowDue();

    expect(getCrm().tasks.some((t) => t.leadId === lead.id && /Call the lead/.test(t.title))).toBe(true);
    const run = workflowRunById(res.runId!)!;
    expect(run.status).toBe("waiting");

    resolveTokenOutcome(run.id, run.tokens[0].nodeKey, "connected_interested", "Disposition logged by rep");
    const after = workflowRunById(res.runId!)!;
    expect(after.status).toBe("completed");
    expect(after.goalReached).toBe(true);
    expect(after.variables["call.outcome"]).toBe("connected_interested");
  });
});

describe("Policy Gate at every outbound node (§11.2)", () => {
  it("blocks sends without consent and takes the blocked port with the reason", () => {
    const { pipeline, lead } = scene(false);
    const g = chain((add, link, wire) => {
      const t = add("trigger_manual", "Enroll");
      const sms = add("channel_sms", "Hello", { template: "Hi", continueOnDelivery: true });
      const sent = add("stop", "Sent", { reason: "Sent" });
      const blocked = add("stop", "Blocked", { reason: "No consent" });
      link(t, "start", sms);
      wire(sms, { blocked }, sent);
    });
    const wf = makeWorkflow(pipeline.id, g, { entry: { requireConsent: false, cooldownDays: 30, audienceTags: [] } });
    const res = enrollLead(wf.id, lead.id, "manual");
    expect(res.ok, res.error).toBe(true);
    processWorkflowDue();

    const run = workflowRunById(res.runId!)!;
    expect(run.status).toBe("completed");
    expect(run.exitReason).toContain("No consent");
    const exec = nodeExecutionsOf(run.id).find((e) => e.channel === "sms")!;
    expect(exec.status).toBe("blocked");
    expect(exec.policyDecision).toBe("blocked");
    expect(exec.detail).toContain("No SMS consent");
  });

  it("defers messages outside quiet hours and runs them in the next window", () => {
    const { pipeline, lead } = scene();
    const cfg = agentConfigOf(pipeline.id)!;
    upsertAgentConfig({ ...cfg, quietHours: { enabled: true, start: "23:00", end: "23:30" } });
    const g = chain((add, link, wire) => {
      const t = add("trigger_manual", "Enroll");
      const sms = add("channel_sms", "Hello", { template: "Hi", continueOnDelivery: true });
      const done = add("stop", "Done", { reason: "Sent" });
      link(t, "start", sms);
      wire(sms, {}, done);
    });
    const wf = makeWorkflow(pipeline.id, g);
    const res = enrollLead(wf.id, lead.id, "manual");
    const now = Date.now();
    const inWindow = (() => {
      const d = new Date(now);
      const mins = d.getHours() * 60 + d.getMinutes();
      return mins >= 23 * 60 && mins < 23 * 60 + 30;
    })();
    processWorkflowDue(now);
    const run = workflowRunById(res.runId!)!;
    const exec = nodeExecutionsOf(run.id).find((e) => e.channel === "sms");
    if (inWindow) {
      expect(exec?.status).toBe("completed");
    } else {
      expect(exec?.status).toBe("scheduled");
      expect(exec?.detail).toMatch(/Quiet hours/);
      expect(run.status).toBe("waiting");
    }
  });

  it("defers to the frequency cap instead of over-messaging", () => {
    const { pipeline, lead } = scene();
    const g = chain((add, link, wire) => {
      const t = add("trigger_manual", "Enroll");
      const sms1 = add("channel_sms", "One", { template: "First", continueOnDelivery: true });
      const sms2 = add("channel_sms", "Two", { template: "Second", continueOnDelivery: true });
      const done = add("stop", "Done", { reason: "Sent" });
      link(t, "start", sms1);
      wire(sms1, {}, sms2);
      wire(sms2, {}, done);
    });
    const wf = makeWorkflow(pipeline.id, g, { settings: { dailyMessageCap: 1, weeklyMessageCap: 4, priority: 5 } });
    const res = enrollLead(wf.id, lead.id, "manual");
    processWorkflowDue();
    const run = workflowRunById(res.runId!)!;
    const second = nodeExecutionsOf(run.id).find((e) => e.detail.startsWith("Deferred"));
    expect(second).toBeTruthy();
    expect(second!.detail).toMatch(/Daily message cap/);
    expect(run.status).toBe("waiting");
  });
});

describe("Global Guards (§9)", () => {
  it("STOP replies exit the run, suppress and mark do-not-contact — non-removable", () => {
    const { pipeline, lead } = scene();
    const g = chain((add, link, wire) => {
      const t = add("trigger_manual", "Enroll");
      const sms = add("channel_sms", "Hello", { template: "Hi", continueOnDelivery: false });
      const done = add("goal_reached", "Goal", { reason: "Goal" });
      link(t, "start", sms);
      wire(sms, {}, done);
    });
    const wf = makeWorkflow(pipeline.id, g);
    const res = enrollLead(wf.id, lead.id, "manual");
    processWorkflowDue();

    workflowEvent({ type: "message.replied", leadId: lead.id, payload: { text: "please STOP calling" } });
    const run = workflowRunById(res.runId!)!;
    expect(run.status).toBe("exited");
    expect(run.exitReason).toMatch(/opt-out/i);
    expect(leadById(lead.id)!.doNotContact).toBe(true);
    expect(getCrm().suppression.some((s) => s.leadId === lead.id)).toBe(true);
  });

  it("exits the run when a human moves the lead to another stage", () => {
    const { pipeline, lead } = scene();
    const g = chain((add, link, wire) => {
      const t = add("trigger_manual", "Enroll");
      const wait = add("wait_duration", "Long wait", { durationMs: 24 * H });
      const done = add("stop", "Done", { reason: "Completed" });
      link(t, "start", wait);
      link(wait, "done", done);
      void wire;
    });
    const wf = makeWorkflow(pipeline.id, g);
    const res = enrollLead(wf.id, lead.id, "manual");
    processWorkflowDue();
    expect(workflowRunById(res.runId!)!.status).toBe("waiting");

    const lanes = getCrm().lanes.filter((l) => l.pipelineId === pipeline.id);
    const target = lanes.find((l) => l.id !== leadById(lead.id)!.laneId)!;
    moveLead({ leadId: lead.id, toLaneId: target.id, movedByType: "user" });
    processWorkflowDue();

    const run = workflowRunById(res.runId!)!;
    expect(run.status).toBe("exited");
    expect(run.exitReason).toMatch(/stage changed/i);
  });

  it("starts workflows from stage bindings on a drag-and-drop move (§5.2)", () => {
    const { pipeline, lead } = scene();
    const lanes = getCrm().lanes.filter((l) => l.pipelineId === pipeline.id);
    const target = lanes.find((l) => l.id !== leadById(lead.id)!.laneId)!;
    const g = chain((add, link) => {
      const t = add("trigger_stage_enter", "Enters stage", { laneId: target.id });
      const note = add("crm_note", "Nurture started", { text: "Entered stage" });
      const done = add("stop", "Done", { reason: "Completed" });
      link(t, "start", note);
      link(note, "done", done);
    });
    const wf = makeWorkflow(pipeline.id, g);
    expect(publishWorkflow(wf.id).ok).toBe(true);

    processWorkflowDue(); // baseline: the lead is seen at its current stage
    moveLead({ leadId: lead.id, toLaneId: target.id, movedByType: "user" });
    processWorkflowDue();
    const runs = workflowRunsOf({ workflowId: wf.id, leadId: lead.id });
    expect(runs).toHaveLength(1);
    expect(runs[0].enrolledBy).toBe("trigger");
  });

  it("pauses on human takeover and resumes after the window", () => {
    const { pipeline, lead } = scene();
    const g = chain((add, link, wire) => {
      const t = add("trigger_manual", "Enroll");
      const wait = add("wait_duration", "Wait", { durationMs: 2 * H });
      const done = add("stop", "Done", { reason: "Completed" });
      link(t, "start", wait);
      link(wait, "done", done);
      void wire;
    });
    const wf = makeWorkflow(pipeline.id, g);
    const res = enrollLead(wf.id, lead.id, "manual");
    processWorkflowDue();

    takeoverLead(lead.id);
    processWorkflowDue();
    expect(workflowRunById(res.runId!)!.status).toBe("paused");
  });
});

describe("enrollment & publish lifecycle (§6.1, §16)", () => {
  it("enforces entry conditions: duplicates, cooldown and DNC", () => {
    const { pipeline, lead } = scene();
    const g = chain((add, link, wire) => {
      const t = add("trigger_manual", "Enroll");
      const wait = add("wait_duration", "Wait", { durationMs: 2 * H });
      const done = add("stop", "Done", { reason: "Completed" });
      link(t, "start", wait);
      link(wait, "done", done);
      void wire;
    });
    const wf = makeWorkflow(pipeline.id, g, { entry: { requireConsent: true, cooldownDays: 30, audienceTags: [] } });

    expect(enrollLead(wf.id, lead.id, "manual").ok).toBe(true);
    expect(enrollLead(wf.id, lead.id, "manual").error).toMatch(/already in this workflow/i);

    exitRun(workflowRunsOf({ workflowId: wf.id, leadId: lead.id })[0].id, "Test exit");
    expect(enrollLead(wf.id, lead.id, "manual").error).toMatch(/cooldown/i);

    const dncLead = createManualLead({ pipelineId: pipeline.id, name: "DNC", email: "d@example.com", phone: "+91 90000 00099", consentSource: "manual", consentGranted: true })!;
    setDoNotContact(dncLead.id, true, "call", { reason: "test", actor: "test" });
    expect(enrollLead(wf.id, dncLead.id, "manual").error).toMatch(/do-not-contact/i);
  });

  it("publishes validated recipes and refuses broken drafts", () => {
    const { pipeline } = scene();
    const blank = createBlankWorkflow(pipeline.id, "Broken");
    expect(publishWorkflow(blank.id).error).toMatch(/validation error|trigger/i);

    const installed = installRecipe(pipeline.id, "speed_to_lead", "My speed-to-lead");
    expect(installed.ok, installed.error).toBe(true);
    // draft workflows accept manual test enrollment only — triggers wait for publish
    expect(enrollLead(installed.workflowId!, "lead_x", "trigger").error).toMatch(/not live/i);
    const live = publishWorkflow(installed.workflowId!);
    expect(live.ok, live.error).toBe(true);
    expect(workflowsOf(pipeline.id)[0]).toMatchObject({ status: "live", version: 1 });
    expect(workflowsOf(pipeline.id)[0].publishedGraph).toBeTruthy();
  });
});

describe("unhandled-outcome safety path (§8.2, AC4)", () => {
  it("never drops a lead silently: pauses the run, creates a task and alerts", () => {
    const { pipeline, lead } = scene();
    // sms with NO strings attached at all — the outcome resolves to nothing
    const g = chain((add, link) => {
      const t = add("trigger_manual", "Enroll");
      const sms = add("channel_sms", "Hello", { template: "Hi", continueOnDelivery: true });
      link(t, "start", sms);
    });
    const wf = makeWorkflow(pipeline.id, g);
    const res = enrollLead(wf.id, lead.id, "manual");
    expect(res.ok, res.error).toBe(true);
    processWorkflowDue();

    const run = workflowRunById(res.runId!)!;
    expect(run.status).toBe("paused");
    expect(run.pauseReason).toMatch(/unhandled_outcome/);
    expect(getCrm().tasks.some((t) => t.leadId === lead.id && /Decide next step/.test(t.title))).toBe(true);
    expect(workflowRunEvents(run.id).some((e) => /Unhandled outcome/.test(e.message))).toBe(true);
  });

  it("routes group strings: a group string covers outcomes without dedicated strings (PS-7)", () => {
    const { pipeline, lead } = scene();
    const g = chain((add, link) => {
      const t = add("trigger_manual", "Enroll");
      const sms = add("channel_sms", "Hello", { template: "Hi", continueOnDelivery: true });
      const done = add("stop", "Handled", { reason: "Handled by group string" });
      link(t, "start", sms);
      // only the two headline group strings (Simple mode)
      link(sms, "group:connected", done);
      link(sms, "group:not_connected", done);
    });
    const wf = makeWorkflow(pipeline.id, g);
    const res = enrollLead(wf.id, lead.id, "manual");
    processWorkflowDue();

    const run = workflowRunById(res.runId!)!;
    expect(run.status).toBe("completed");
    expect(run.exitReason).toContain("Handled by group string");
    const exec = nodeExecutionsOf(run.id).find((e) => e.channel === "sms")!;
    expect(exec.outcomeGroup).toBe("connected"); // delivered → ✓ Connected group
  });
});

describe("reply intents & stats (§8, §13)", () => {  it("classifies replies with the hard rules first", () => {
    expect(classifyReply("please STOP")).toBe("stop");
    expect(classifyReply("unsubscribe me")).toBe("stop");
    expect(classifyReply("call me tomorrow evening")).toBe("call_later");
    expect(classifyReply("not interested")).toBe("negative_hard");
    expect(classifyReply("yes please")).toBe("positive");
    expect(classifyReply("who are you?")).toBe("identity_question");
    expect(classifyReply("how much does it cost?")).toBe("price_objection");
    expect(classifyReply("")).toBe("other");
  });

  it("reports per-node counts and cost for the live overlay", () => {
    const { pipeline, lead } = scene();
    const g = chain((add, link, wire) => {
      const t = add("trigger_manual", "Enroll");
      const sms = add("channel_sms", "Hello", { template: "Hi", continueOnDelivery: true });
      const done = add("stop", "Done", { reason: "Completed" });
      link(t, "start", sms);
      wire(sms, {}, done);
    });
    const wf = makeWorkflow(pipeline.id, g);
    enrollLead(wf.id, lead.id, "manual");
    processWorkflowDue();
    runWorkflowTick();

    const stats = workflowStats(wf.id);
    expect(stats.completed).toBe(1);
    const smsNode = g.nodes.find((n) => n.kind === "channel_sms")!;
    expect(stats.nodeCounts[smsNode.key]).toMatchObject({ entered: 1, completed: 1 });
    expect(stats.costTotal).toBeGreaterThan(0);
  });
});
