// Automation — pure graph layer: validation lint, coverage gaps, estimator,
// auto-layout and the simulator walk (plan §7, §12).

import { describe, expect, it } from "vitest";
import {
  WF_SCENARIO_PACKS,
  autoLayout,
  coverageReport,
  defaultGuards,
  emptyGraph,
  estimateWorkflow,
  flowLayout,
  hasCycle,
  reachable,
  simulateWalk,
  validateGraph,
} from "../graph";
import { makeNode, outputsOf } from "../catalog";
import type { WfEdge, WfNode, WorkflowGraph } from "../types";

function graph(nodes: WfNode[], edges: WfEdge[]): WorkflowGraph {
  return { nodes, edges, guards: defaultGuards() };
}

/** trigger → sms → stop, with every mandatory SMS outcome wired. */
function smsGraph(): { g: WorkflowGraph; sms: WfNode } {
  const trigger = makeNode("trigger_lead_created", 0, 0);
  const sms = makeNode("channel_sms", 200, 0);
  sms.config.template = "Hi {{lead.first_name}}";
  const stop = makeNode("stop", 400, 0);
  const edges: WfEdge[] = [];
  for (const p of outputsOf(sms)) {
    edges.push({ id: `e_${p.id}`, from: sms.key, port: p.id, to: stop.key });
  }
  edges.push({ id: "e_start", from: trigger.key, port: "start", to: sms.key });
  return { g: graph([trigger, sms, stop], edges), sms };
}

describe("validateGraph (§12.3 lint)", () => {
  it("requires a trigger and flags dead ends", () => {
    const orphan = makeNode("stop", 0, 0);
    const issues = validateGraph(graph([orphan], []));
    expect(issues.some((i) => /trigger/i.test(i.message))).toBe(true);

    const trigger = makeNode("trigger_lead_created", 0, 0);
    const sms = makeNode("channel_sms", 200, 0);
    sms.config.template = "hello";
    const issues2 = validateGraph(graph([trigger, sms], [{ id: "a", from: trigger.key, port: "start", to: sms.key }]));
    expect(issues2.some((i) => i.severity === "error" && /dead end/i.test(i.message))).toBe(true);
  });

  it("flags unconnected mandatory outcomes and accepts the Otherwise fallback", () => {
    const trigger = makeNode("trigger_lead_created", 0, 0);
    const sms = makeNode("channel_sms", 200, 0);
    sms.config.template = "hello";
    const stop = makeNode("stop", 400, 0);
    // only one outcome connected → the mandatory ports complain
    const partial = graph(
      [trigger, sms, stop],
      [
        { id: "a", from: trigger.key, port: "start", to: sms.key },
        { id: "b", from: sms.key, port: "delivered", to: stop.key },
      ],
    );
    expect(validateGraph(partial).some((i) => /no response.*not connected/i.test(i.message))).toBe(true);

    // the Otherwise fallback covers the rest (§6.2)
    partial.edges.push({ id: "c", from: sms.key, port: "otherwise", to: stop.key });
    expect(validateGraph(partial).filter((i) => /not connected/.test(i.message))).toEqual([]);
    expect(validateGraph(partial).filter((i) => i.severity === "error")).toEqual([]);
  });

  it("flags unknown ports, unwired logic branches, duplicates and cycles", () => {
    const { g, sms } = smsGraph();
    g.edges.push({ id: "bad", from: sms.key, port: "not_a_port", to: sms.key });
    expect(validateGraph(g).some((i) => /Unknown outcome port/.test(i.message))).toBe(true);

    const cond = makeNode("condition", 0, 200);
    const stop = makeNode("stop", 200, 200);
    const g2 = graph([cond, stop], [{ id: "c", from: cond.key, port: "true", to: stop.key }]);
    expect(validateGraph(g2).some((i) => /branch “False” is not connected/.test(i.message))).toBe(true);

    const dup = smsGraph();
    dup.g.edges.push({ id: "dup", from: dup.sms.key, port: "delivered", to: dup.g.edges[0].to });
    expect(validateGraph(dup.g).some((i) => /Duplicate edge/.test(i.message))).toBe(true);

    const cyc = smsGraph();
    const loopTarget = cyc.g.nodes.find((n) => n.kind === "stop")!;
    cyc.g.edges = cyc.g.edges.filter((e) => !(e.from === cyc.sms.key && e.port === "delivered"));
    cyc.g.edges.push({ id: "loop", from: cyc.sms.key, port: "delivered", to: cyc.sms.key });
    expect(hasCycle(cyc.g)).toBe(true);
    expect(validateGraph(cyc.g).some((i) => /cycle/i.test(i.message))).toBe(true);
    void loopTarget;
  });

  it("warns about unreachable nodes", () => {
    const { g } = smsGraph();
    const floating = makeNode("crm_note", 600, 600);
    g.nodes.push(floating);
    const issues = validateGraph(g);
    expect(issues.some((i) => /unreachable/i.test(i.message) && i.nodeKey === floating.key)).toBe(true);
    expect([...reachable(g)]).not.toContain(floating.key);
  });
});

describe("coverage report (§7 / §12.3)", () => {
  it("reports the unhandled scenarios of a partial graph", () => {
    const trigger = makeNode("trigger_lead_created", 0, 0);
    const sms = makeNode("channel_sms", 200, 0);
    sms.config.template = "hi";
    const stop = makeNode("stop", 400, 0);
    const edges: WfEdge[] = [
      { id: "s", from: trigger.key, port: "start", to: sms.key },
      { id: "d", from: sms.key, port: "delivered", to: stop.key },
      { id: "r", from: sms.key, port: "replied", to: stop.key },
      { id: "n", from: sms.key, port: "no_response", to: stop.key },
      { id: "f", from: sms.key, port: "failed", to: stop.key },
      { id: "b", from: sms.key, port: "blocked", to: stop.key },
    ];
    const report = coverageReport(graph([trigger, sms, stop], edges));
    expect(report.coveragePct).toBeLessThan(100);
    const gapScenarios = report.gaps.map((g) => g.scenario);
    // reply routing is missing (no condition/switch) and so are the call-side scenarios (N/A) …
    expect(gapScenarios.some((s) => /Replies/.test(s))).toBe(true);
  });

  it("scores 100 % when every applicable scenario is handled", () => {
    const trigger = makeNode("trigger_lead_created", 0, 0);
    const sms = makeNode("channel_sms", 200, 0);
    sms.config.template = "hi";
    const cond = makeNode("condition", 400, 0);
    cond.config = { left: "{{intent}}", op: "equals", right: "positive" };
    const stopA = makeNode("stop", 600, 0);
    const stopB = makeNode("stop", 600, 120);
    const edges: WfEdge[] = [
      { id: "s", from: trigger.key, port: "start", to: sms.key },
      { id: "r", from: sms.key, port: "replied", to: cond.key },
      { id: "t", from: cond.key, port: "true", to: stopA.key },
      { id: "f", from: cond.key, port: "false", to: stopB.key },
    ];
    for (const p of outputsOf(sms)) {
      if (p.id !== "replied") edges.push({ id: `x_${p.id}`, from: sms.key, port: p.id, to: stopA.key });
    }
    const report = coverageReport(graph([trigger, sms, cond, stopA, stopB], edges));
    expect(report.gaps.map((g) => g.scenario)).toEqual([]);
    expect(report.coveragePct).toBe(100);
    expect(report.errors).toBe(0);
  });
});

describe("estimator & layout (§4.3, §12.4)", () => {
  it("counts touches and estimates cost per lead", () => {
    const { g } = smsGraph();
    const est = estimateWorkflow(g);
    expect(est.messagesPerLead).toBe(1);
    expect(est.costPerLead).toBeGreaterThan(0);
    expect(est.costPer1000).toBeCloseTo(est.costPerLead * 1000, 1);
  });

  it("auto-layouts by depth", () => {
    const { g } = smsGraph();
    const spread = autoLayout(g);
    const trigger = spread.nodes.find((n) => n.kind === "trigger_lead_created")!;
    const stop = spread.nodes.find((n) => n.kind === "stop")!;
    expect(trigger.x).toBeLessThan(stop.x);
  });
});

describe("simulator (§12.1 dry run)", () => {
  it("walks the graph, reports timing and effects without side effects", () => {
    const trigger = makeNode("trigger_lead_created", 0, 0);
    const sms = makeNode("channel_sms", 200, 0);
    sms.config = { ...sms.config, template: "hello", continueOnDelivery: true };
    const wait = makeNode("wait_duration", 400, 0);
    wait.config = { ...wait.config, durationMs: 24 * 3600 * 1000 };
    const tag = makeNode("crm_add_tag", 600, 0);
    tag.config = { ...tag.config, tag: "nurture_completed" };
    const stop = makeNode("stop", 800, 0);
    const edges: WfEdge[] = [{ id: "a", from: trigger.key, port: "start", to: sms.key }];
    for (const p of outputsOf(sms)) edges.push({ id: `e_${p.id}`, from: sms.key, port: p.id, to: wait.key });
    edges.push({ id: "b", from: wait.key, port: "done", to: tag.key }, { id: "c", from: tag.key, port: "done", to: stop.key });

    const sim = simulateWalk(
      graph([trigger, sms, wait, tag, stop], edges),
      { id: "s", label: "s", description: "", choices: [{ kind: "channel_sms", port: "delivered" }] },
    );
    expect(sim.steps.map((s) => s.kind)).toEqual(["trigger_lead_created", "channel_sms", "wait_duration", "crm_add_tag", "stop"]);
    expect(sim.steps[3].effects[0]).toContain("nurture_completed");
    expect(sim.exited).toBe(true);
    expect(sim.estimatedCost).toBeGreaterThan(0);
    const times = sim.steps.map((s) => s.atMs);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it("honours scenario exit points (STOP / opt-out)", () => {
    const { g } = smsGraph();
    const sim = simulateWalk(g, {
      id: "stop",
      label: "STOP",
      description: "",
      choices: [{ kind: "channel_sms", port: "replied" }],
      vars: { intent: "stop" },
      exitAt: { kind: "channel_sms", reason: "STOP received — Global Guard exit + suppression" },
    });
    expect(sim.exited).toBe(true);
    expect(sim.exitReason).toContain("STOP");
    expect(sim.steps.some((s) => s.port === null)).toBe(true);
  });

  it("ships scenario packs that all terminate", () => {
    const { g } = smsGraph();
    for (const pack of WF_SCENARIO_PACKS) {
      const sim = simulateWalk(g, pack);
      expect(sim.steps.length).toBeGreaterThan(0);
      const counts = new Map<string, number>();
      for (const s of sim.steps) counts.set(s.nodeKey, (counts.get(s.nodeKey) ?? 0) + 1);
      expect(Math.max(...counts.values())).toBeLessThan(8);
    }
  });

  it("builds an empty graph with default guards", () => {
    const g = emptyGraph();
    expect(g.nodes).toHaveLength(1);
    expect(g.guards.some((x) => x.locked && x.event === "stop_dnd")).toBe(true);
  });
});

describe("vertical flow layout (builder canvas)", () => {
  it("keeps the Triggers row on top and stacks the action chain below", () => {
    const trigger = makeNode("trigger_lead_created", 0, 0, "Lead created");
    const call = makeNode("channel_call_ai", 0, 0, "AI call");
    const task = makeNode("crm_task", 0, 0, "Owner: close now");
    const g = graph(
      [trigger, call, task],
      [
        { id: "e1", from: trigger.key, port: "start", to: call.key },
        { id: "e2", from: call.key, port: "group:connected", to: task.key },
      ],
    );
    const pos = flowLayout(g);
    const t = pos.get(trigger.key)!;
    const c = pos.get(call.key)!;
    const k = pos.get(task.key)!;
    expect(t.y).toBeLessThan(c.y);
    expect(c.y).toBeLessThan(k.y);
    // the trigger's next action hangs directly under it
    expect(c.x).toBe(t.x);
    expect(k.x).toBe(t.x);
  });

  it("fans branches into columns below their parent", () => {
    const trigger = makeNode("trigger_lead_created", 0, 0, "Lead created");
    const call = makeNode("channel_call_ai", 0, 0, "AI call");
    const hot = makeNode("crm_task", 0, 0, "Hot");
    const cold = makeNode("crm_task", 0, 0, "Cold");
    const g = graph(
      [trigger, call, hot, cold],
      [
        { id: "e1", from: trigger.key, port: "start", to: call.key },
        { id: "e2", from: call.key, port: "group:connected", to: hot.key },
        { id: "e3", from: call.key, port: "group:not_connected", to: cold.key },
      ],
    );
    const pos = flowLayout(g);
    const h = pos.get(hot.key)!;
    const c = pos.get(cold.key)!;
    const callPos = pos.get(call.key)!;
    expect(h.y).toBe(c.y);
    expect(h.y).toBeGreaterThan(callPos.y);
    expect(h.x).not.toBe(c.x);
  });

  it("keeps work-in-progress nodes visible below the flow", () => {
    const trigger = makeNode("trigger_lead_created", 0, 0, "Lead created");
    const orphan = makeNode("channel_sms", 0, 0, "Draft SMS");
    const g = graph([trigger, orphan], []);
    const pos = flowLayout(g);
    expect(pos.get(orphan.key)!.y).toBeGreaterThan(pos.get(trigger.key)!.y);
  });
});
