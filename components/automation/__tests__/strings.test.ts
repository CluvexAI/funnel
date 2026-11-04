// Automation — "+" handles & polarity strings (plan §3–§9, §12.2): catalog
// resolution, §8.1 routing precedence, string operations, graph v1→v2 migration,
// polarity-aware coverage and the overlay ratios.

import { describe, expect, it } from "vitest";
import {
  attachString,
  coveredHandles,
  detachString,
  edgeKindOf,
  edgePolarityOf,
  groupRatio,
  insertOnString,
  linearOutline,
  markStopHere,
  migrateGraphV2,
  addNodeFromHandle,
  applyRecommendedHandler,
  collapsedBranchSize,
  hiddenNodeKeys,
  reclassifyOutcome,
  recommendedHandlerFor,
  renameGroupLabel,
  rerouteString,
  resolveOutcomeEdge,
  setOutcomeMode,
  stringCounts,
  toggleBranchCollapse,
} from "../strings";
import { GROUP_CONNECTED, GROUP_NOT_CONNECTED, makeNode, nodeDef, outcomeGroupOf, outputsOf, portTone, groupLabelsOf, sentimentOf, suggestedNextSteps } from "../catalog";
import { autoLayout, coverageReport, defaultGuards, simulateWalk, validateGraph } from "../graph";
import type { WfEdge, WfNode, WfNodeKind, WorkflowGraph } from "../types";

function graphOf(nodes: WfNode[], edges: WfEdge[]): WorkflowGraph {
  return { schemaVersion: 2, nodes, edges, guards: defaultGuards() };
}

const edge = (from: string, port: string, to: string): WfEdge => ({ id: `e_${from}_${port}`, from, port, to });

function callGraph(): { g: WorkflowGraph; call: WfNode; trigger: WfNode; hot: WfNode; cold: WfNode; stop: WfNode } {
  const trigger = makeNode("trigger_lead_created", 0, 0);
  const call = makeNode("channel_call_ai", 200, 0);
  call.config = { ...call.config, goal: "qualify" };
  const hot = makeNode("crm_move_stage", 500, -60);
  hot.config = { ...hot.config, laneId: "lane_hot", reason: "interested" };
  const cold = makeNode("crm_move_stage", 500, 120);
  cold.config = { ...cold.config, laneId: "lane_cold", reason: "no contact" };
  const stop = makeNode("stop", 700, 0);
  return {
    // handler nodes terminate explicitly so only the tested wiring produces issues
    g: graphOf([trigger, call, hot, cold, stop], [edge(hot.key, "done", stop.key), edge(cold.key, "done", stop.key)]),
    trigger,
    call,
    hot,
    cold,
    stop,
  };
}

describe("port catalog resolution (§4)", () => {
  it("maps outcomes to reachability groups with sentiment inside Connected", () => {
    const { call } = callGraph();
    expect(outcomeGroupOf(call, "connected_interested")).toBe("connected");
    expect(outcomeGroupOf(call, "no_answer")).toBe("not_connected");
    expect(sentimentOf(call, "connected_interested")).toBe("positive");
    expect(sentimentOf(call, "connected_not_interested")).toBe("negative");
    expect(sentimentOf(call, "call_later")).toBe("timing");
    expect(sentimentOf(call, "no_answer")).toBeNull();
  });

  it("honours per-node re-classification and renames (§4.4)", () => {
    const { g, call } = callGraph();
    const overridden = reclassifyOutcome(g, call.key, "voicemail", { group: "connected", polarity: "positive" });
    const node = overridden.nodes.find((n) => n.key === call.key)!;
    expect(outcomeGroupOf(node, "voicemail")).toBe("connected");
    expect(portTone(node, "voicemail")).toBe("positive");

    const renamed = renameGroupLabel(g, call.key, "connected", "Answered");
    const labels = groupLabelsOf(renamed.nodes.find((n) => n.key === call.key)!);
    expect(labels.connected).toBe("Answered");
    expect(labels.not_connected).toBe("Not connected");
  });

  it("suggests next steps by handle polarity (§5.3)", () => {
    const { call } = callGraph();
    expect(suggestedNextSteps(call, GROUP_CONNECTED)).toContain("crm_move_stage");
    expect(suggestedNextSteps(call, GROUP_NOT_CONNECTED)).toContain("wait_duration");
    expect(suggestedNextSteps(call, "call_later")).toContain("wait_until");
    expect(suggestedNextSteps(call, "blocked")).toContain("wait_until");
    expect(suggestedNextSteps(call, "unknown_handle").length).toBeGreaterThan(0);
  });
});

describe("string operations (§5.2, §12.2)", () => {
  it("attaches a string with polarity metadata and refuses invalid targets", () => {
    const { g, trigger, call, hot } = callGraph();
    const res = attachString(g, call.key, "connected_interested", hot.key);
    expect(res.ok).toBe(true);
    const e = res.graph.edges.find((x) => x.id === res.edgeId)!;
    expect(e.polarity).toBe("positive");
    expect(e.kind).toBe("detail");
    expect(e.group).toBe("connected");

    // PS-19 refusals
    expect(attachString(res.graph, call.key, "connected_interested", hot.key).error).toMatch(/already has a string/);
    expect(attachString(res.graph, call.key, "no_answer", call.key).error).toMatch(/loop/i);
    expect(attachString(res.graph, call.key, "no_answer", trigger.key).error).toMatch(/trigger/i);
    expect(attachString(res.graph, call.key, "not_a_handle", hot.key).error).toMatch(/unknown handle/i);
  });

  it("creates a node and its string in one operation (PS-3)", () => {
    const { g, trigger } = callGraph();
    const res = addNodeFromHandle(g, trigger.key, "start", "channel_sms", { x: 300, y: 300 });
    expect(res.ok).toBe(true);
    expect(res.graph.nodes.length).toBe(g.nodes.length + 1);
    const created = res.graph.nodes.find((n) => n.x === 300)!;
    expect(res.graph.edges.some((e) => e.from === trigger.key && e.to === created.key)).toBe(true);
  });

  it("inserts a step in the middle of a string, keeping polarity and label (PS-5)", () => {
    const { g, trigger, call, stop } = callGraph();
    const wired = attachString(g, trigger.key, "start", call.key);
    const startEdge = wired.graph.edges.find((e) => e.from === trigger.key)!;
    const res = insertOnString(wired.graph, startEdge.id, "wait_duration", { x: 150, y: 200 }, "Pause");
    expect(res.ok).toBe(true);
    const inEdge = res.graph.edges.find((e) => e.from === trigger.key)!;
    const wait = res.graph.nodes.find((n) => n.label === "Pause")!;
    const outEdge = res.graph.edges.find((e) => e.from === wait.key)!;
    expect(inEdge.to).toBe(wait.key);
    expect(inEdge.polarity).toBe(startEdge.polarity);
    expect(outEdge.to).toBe(call.key);
    expect(res.graph.edges.some((e) => e.id === startEdge.id)).toBe(false);
    void stop;
  });

  it("re-routes and detaches strings", () => {
    const { g, trigger, call, hot, cold } = callGraph();
    const res = attachString(g, trigger.key, "start", call.key);
    const e = res.graph.edges.find((x) => x.from === trigger.key)!;
    const rerouted = rerouteString(res.graph, e.id, hot.key);
    expect(rerouted.graph.edges.find((x) => x.id === e.id)!.to).toBe(hot.key);
    expect(rerouteString(res.graph, e.id, cold.key).ok).toBe(true);
    const detached = detachString(res.graph, e.id);
    expect(detached.edges.some((x) => x.id === e.id)).toBe(false);
  });

  it("parks an outcome as “Stop here” and counts it as covered (§19.6)", () => {
    const { g, call, hot } = callGraph();
    const wired = attachString(g, call.key, "connected_interested", hot.key);
    const before = coveredHandles(call, wired.graph);
    expect(before.has("no_answer")).toBe(false);
    const stopped = markStopHere(wired.graph, call.key, "no_answer");
    expect(coveredHandles(stopped.nodes.find((n) => n.key === call.key)!, stopped).has("no_answer")).toBe(true);
  });

  it("switches outcome modes (PS-6)", () => {
    const { g, call } = callGraph();
    const simple = setOutcomeMode(g, call.key, "simple");
    expect(simple.nodes.find((n) => n.key === call.key)!.ui?.outcomeMode).toBe("simple");
  });
});

describe("routing precedence (§8.1)", () => {
  it("resolves detail → group → otherwise → unhandled", () => {
    const { g, call, hot, cold, stop } = callGraph();
    // group string only
    const withGroups = attachString(
      attachString(g, call.key, GROUP_CONNECTED, hot.key).graph,
      call.key,
      GROUP_NOT_CONNECTED,
      cold.key,
    ).graph;
    let r = resolveOutcomeEdge(withGroups, call, "no_answer");
    expect(r.via).toBe("group");
    expect(r.edge!.to).toBe(cold.key);
    r = resolveOutcomeEdge(withGroups, call, "connected_interested");
    expect(r.via).toBe("group");

    // a dedicated detail string wins over the group string
    const withDetail = attachString(withGroups, call.key, "no_answer", stop.key).graph;
    r = resolveOutcomeEdge(withDetail, call, "no_answer");
    expect(r.via).toBe("detail");
    expect(r.edge!.to).toBe(stop.key);
    r = resolveOutcomeEdge(withDetail, call, "busy");
    expect(r.via).toBe("group");

    // Otherwise covers outcomes outside both groups; nothing attached → unhandled
    const withOtherwise = attachString(withDetail, call.key, "otherwise", stop.key).graph;
    expect(resolveOutcomeEdge(withOtherwise, call, "voicemail").via).toBe("group"); // group string wins over Otherwise
    expect(resolveOutcomeEdge(withOtherwise, call, "blocked").via).toBe("otherwise"); // system outcome has no group
    expect(resolveOutcomeEdge(g, call, "no_answer").via).toBe("unhandled");
  });

  it("covers group handles when every outcome in the group is handled individually", () => {
    const { g, trigger, call, stop } = callGraph();
    const details = ["connected_interested", "connected_not_interested", "call_later", "send_info", "needs_human", "no_answer", "busy", "unreachable", "voicemail", "wrong_number", "invalid_number", "hung_up_early", "do_not_contact", "blocked", "failed"];
    let wired = attachString(g, trigger.key, "start", call.key).graph;
    for (const p of details) {
      const res = attachString(wired, call.key, p, stop.key);
      expect(res.ok, res.error).toBe(true);
      wired = res.graph;
    }
    const covered = coveredHandles(wired.nodes.find((n) => n.key === call.key)!, wired);
    expect(covered.has(GROUP_CONNECTED)).toBe(true);
    expect(covered.has(GROUP_NOT_CONNECTED)).toBe(true);
    expect(validateGraph(wired).filter((i) => i.severity === "error")).toEqual([]);
  });
});

describe("graph migration v1 → v2 (§7)", () => {
  it("infers string metadata from the handle catalog", () => {
    const trigger = makeNode("trigger_lead_created", 0, 0);
    const sms = makeNode("channel_sms", 200, 0);
    sms.config = { ...sms.config, template: "hi" };
    const stop = makeNode("stop", 400, 0);
    const v1: WorkflowGraph = {
      nodes: [trigger, sms, stop],
      edges: [edge(trigger.key, "start", sms.key), edge(sms.key, "replied", stop.key), edge(sms.key, "otherwise", stop.key)],
      guards: defaultGuards(),
    };
    const { graph, converted } = migrateGraphV2(v1);
    expect(graph.schemaVersion).toBe(2);
    expect(converted).toBe(3);
    const replied = graph.edges.find((e) => e.port === "replied")!;
    expect(replied.polarity).toBe("positive");
    expect(replied.kind).toBe("detail");
    expect(replied.group).toBe("connected");
    expect(graph.edges.find((e) => e.port === "otherwise")!.kind).toBe("otherwise");
    // idempotent
    expect(migrateGraphV2(graph).converted).toBe(0);
  });

  it("collapses converging detail strings into a group string without behaviour change", () => {
    const { g, call, cold, stop } = callGraph();
    // every not_connected outcome points at the same node
    const notConnected = ["no_answer", "busy", "unreachable", "voicemail", "wrong_number", "invalid_number", "hung_up_early"];
    let edges = g.edges;
    for (const p of notConnected) edges = [...edges, edge(call.key, p, cold.key)];
    edges = [...edges, edge(call.key, "connected_interested", stop.key), edge(call.key, "connected_not_interested", stop.key), edge(call.key, "call_later", stop.key), edge(call.key, "send_info", stop.key), edge(call.key, "needs_human", stop.key), edge(call.key, "do_not_contact", stop.key), edge(call.key, "blocked", stop.key), edge(call.key, "failed", stop.key)];
    const v1: WorkflowGraph = { nodes: g.nodes, edges, guards: defaultGuards() };

    const { graph, collapsed } = migrateGraphV2(v1);
    expect(collapsed).toBe(2); // both groups converged on one target
    expect(graph.edges.some((e) => e.from === call.key && e.port === GROUP_NOT_CONNECTED && e.to === cold.key)).toBe(true);
    expect(graph.edges.some((e) => e.from === call.key && e.port === GROUP_CONNECTED && e.to === stop.key)).toBe(true);
    expect(graph.edges.filter((e) => e.from === call.key && notConnected.includes(e.port)).length).toBe(0);
    // behaviour preserved: each of those outcomes still lands on the cold handler
    for (const p of notConnected) {
      expect(resolveOutcomeEdge(graph, graph.nodes.find((n) => n.key === call.key)!, p).edge!.to).toBe(cold.key);
    }
  });
});

describe("polarity-aware validation & coverage (§9)", () => {
  it("never reports reliable coverage while structural errors exist (AC6)", () => {
    // the screenshot case: handled scenarios but two unconnected triggers
    const t1 = makeNode("trigger_lead_created", 0, 0);
    const t2 = makeNode("trigger_stage_enter", 0, 200);
    t2.config = { ...t2.config, laneId: "lane_x" };
    const sms = makeNode("channel_sms", 200, 0);
    sms.config = { ...sms.config, template: "hi" };
    const stop = makeNode("stop", 400, 0);
    const cond = makeNode("condition", 300, 0);
    cond.config = { ...cond.config, left: "{{intent}}", op: "equals", right: "positive" };
    const stop2 = makeNode("stop", 500, 200);
    const edges = [
      edge(sms.key, "replied", cond.key),
      edge(cond.key, "true", stop.key),
      edge(cond.key, "false", stop2.key),
    ];
    for (const p of ["delivered", "clicked", "no_response", "failed", "blocked", "otherwise"]) edges.push(edge(sms.key, p, stop.key));
    const g = graphOf([t1, t2, sms, cond, stop, stop2], edges);

    const report = coverageReport(g);
    expect(report.coveragePct).toBe(100);
    expect(report.reliable).toBe(false); // the panel must say "not reliable — fix 2 errors"
    expect(report.errors).toBe(2);
  });

  it("is reliable once the triggers are connected and reports the polarity breakdown", () => {
    const { g, trigger, call, hot, cold, stop } = callGraph();
    let wired = attachString(g, trigger.key, "start", call.key).graph;
    wired = attachString(wired, call.key, GROUP_CONNECTED, hot.key).graph;
    wired = attachString(wired, call.key, GROUP_NOT_CONNECTED, cold.key).graph;
    for (const p of ["do_not_contact", "blocked", "failed", "otherwise"]) {
      wired = attachString(wired, call.key, p, cold.key).graph;
    }
    // replies need a router (§8 intents) before the reply scenario counts as handled
    const sw = makeNode("switch_outcome", 400, 300);
    sw.config = { ...sw.config, variable: "{{intent}}", cases: "positive" };
    wired = {
      ...wired,
      nodes: [...wired.nodes, sw],
      edges: [
        ...wired.edges,
        edge(sw.key, "positive", hot.key),
        edge(sw.key, "default", cold.key),
      ],
    };
    const report = coverageReport(wired);
    expect(report.reliable).toBe(true);
    expect(report.breakdown.positiveTotal).toBeGreaterThan(0);
    expect(report.breakdown.negativeTotal).toBeGreaterThan(0);
    expect(report.breakdown.systemTotal).toBeGreaterThan(0);
    expect(report.gaps.map((x) => x.scenario)).toEqual([]);
    expect(report.coveragePct).toBe(100);
    void stop;
  });

  it("flags an unconnected trigger with the PS-11 message", () => {
    const { g, trigger, call, hot } = callGraph();
    const wired = attachString(g, call.key, "connected_interested", hot.key).graph;
    const issues = validateGraph(wired);
    expect(issues.some((i) => i.severity === "error" && i.nodeKey === trigger.key && /Start handle/.test(i.message))).toBe(true);
  });

  it("notes redundant and converging strings as info (§9.1)", () => {
    const { g, call, stop } = callGraph();
    let wired = attachString(g, call.key, "no_answer", stop.key).graph;
    wired = attachString(wired, call.key, GROUP_NOT_CONNECTED, stop.key).graph;
    wired = attachString(wired, call.key, "connected_interested", stop.key).graph;
    wired = attachString(wired, call.key, "connected_not_interested", stop.key).graph;
    const infos = validateGraph(wired).filter((i) => i.severity === "info").map((i) => i.message);
    expect(infos.some((m) => /redundant/.test(m))).toBe(true);
    expect(infos.some((m) => /Join node/.test(m))).toBe(true);
  });
});

describe("overlay & linear view (§5.4, §10)", () => {
  it("computes ✓/✗ ratios and per-string volumes from executions", () => {
    const { g, call, hot, cold } = callGraph();
    let wired = attachString(g, call.key, "connected_interested", hot.key).graph;
    wired = attachString(wired, call.key, GROUP_NOT_CONNECTED, cold.key).graph;
    const node = wired.nodes.find((n) => n.key === call.key)!;
    const execs = [
      { nodeKey: call.key, outcomePort: "connected_interested", outcomeGroup: "connected" as const },
      { nodeKey: call.key, outcomePort: "no_answer", outcomeGroup: "not_connected" as const },
      { nodeKey: call.key, outcomePort: "busy", outcomeGroup: "not_connected" as const },
    ];
    const ratio = groupRatio(node, execs);
    expect(ratio).toEqual({ connected: 1, notConnected: 2, total: 3 });

    const counts = stringCounts(wired, execs);
    const hotEdge = wired.edges.find((e) => e.to === hot.key)!;
    const groupEdge = wired.edges.find((e) => e.port === GROUP_NOT_CONNECTED)!;
    expect(counts.get(hotEdge.id)).toBe(1);
    expect(counts.get(groupEdge.id)).toBe(2); // busy resolves through the group string
  });

  it("renders a depth-indented outline for the accessible linear view", () => {
    const { g, trigger, call, hot } = callGraph();
    const wired = attachString(attachString(g, trigger.key, "start", call.key).graph, call.key, "connected_interested", hot.key).graph;
    const outline = linearOutline(wired);
    expect(outline[0].node.key).toBe(trigger.key);
    expect(outline[0].depth).toBe(0);
    expect(outline.find((o) => o.node.key === call.key)?.depth).toBe(1);
    expect(outline.find((o) => o.node.key === hot.key)?.depth).toBe(2);
  });

  it("orders polarity lanes positive-first when grouped (§5.4)", () => {
    const { g, trigger, call, hot, cold } = callGraph();
    let wired = attachString(g, trigger.key, "start", call.key).graph;
    wired = attachString(wired, call.key, "connected_interested", hot.key).graph;
    wired = attachString(wired, call.key, "no_answer", cold.key).graph;
    const layout = autoLayout(wired, undefined, { groupByPolarity: true });
    const hotPos = layout.nodes.find((n) => n.key === hot.key)!;
    const coldPos = layout.nodes.find((n) => n.key === cold.key)!;
    expect(hotPos.y).toBeLessThan(coldPos.y);
    expect(edgePolarityOf(layout.nodes.find((n) => n.key === call.key)!, layout.edges.find((e) => e.to === hot.key)!)).toBe("positive");
    expect(edgeKindOf(layout.nodes.find((n) => n.key === call.key)!, layout.edges.find((e) => e.to === cold.key)!)).toBe("detail");
    void call;
    void trigger;
  });

  it("keeps setOutcomeMode and outcome ports stable for v1 graphs", () => {
    const kind: WfNodeKind = "channel_sms";
    const sms = makeNode(kind, 0, 0);
    sms.config = { ...sms.config, template: "hi" };
    expect(outcomeGroupOf(sms, "delivered")).toBe("connected");
    expect(outcomeGroupOf(sms, "window_closed")).toBeNull();
  });
});

// ─── §5.3 — recommended handlers (one click, correctly wired) ───────────────

describe("recommended handlers (§5.3)", () => {
  it("prescribes the scenario-catalog handler per handle", () => {
    const { call } = callGraph();
    expect(recommendedHandlerFor(call, "no_answer")).toBe("retry_nudge");
    expect(recommendedHandlerFor(call, "busy")).toBe("retry_nudge");
    expect(recommendedHandlerFor(call, "do_not_contact")).toBe("opt_out");
    expect(recommendedHandlerFor(call, "wrong_number")).toBe("contact_cleanup");
    expect(recommendedHandlerFor(call, "invalid_number")).toBe("contact_cleanup");
    expect(recommendedHandlerFor(call, "connected_not_interested")).toBe("respect_preference");
    expect(recommendedHandlerFor(call, "blocked")).toBe("defer_window");
    expect(recommendedHandlerFor(call, "needs_human")).toBe("human_escalation");
    expect(recommendedHandlerFor(call, "connected_interested")).toBe("goal_nudge");
    expect(recommendedHandlerFor(call, "otherwise")).toBe("human_escalation");
  });

  it("inserts the handler wired end to end and attaches its string (PS-3)", () => {
    const { g, call } = callGraph();
    const before = validateGraph(g).filter((i) => i.severity === "error").length;
    const res = applyRecommendedHandler(g, call.key, "no_answer");
    expect(res.ok).toBe(true);
    const next = res.graph;

    // the handle carries its string to the handler entry …
    const entry = next.edges.find((e) => e.from === call.key && e.port === "no_answer");
    expect(entry).toBeTruthy();

    // … and every inserted node is attached: no dangling outputs anywhere
    const inserted = next.nodes.filter((n) => !g.nodes.some((o) => o.key === n.key));
    expect(inserted.length).toBeGreaterThanOrEqual(2);
    for (const n of inserted) {
      for (const p of outputsOf(n)) {
        expect(next.edges.some((e) => e.from === n.key && e.port === p.id)).toBe(true);
      }
    }

    // inserting a handler never introduces a new validation error
    const after = validateGraph(next).filter((i) => i.severity === "error");
    expect(after.length).toBeLessThanOrEqual(before);
    for (const n of inserted) {
      expect(after.some((i) => i.nodeKey === n.key)).toBe(false);
    }
  });

  it("covers the mandatory negative outcomes via the inserted handler", () => {
    const { g, call } = callGraph();
    const res = applyRecommendedHandler(g, call.key, "no_answer");
    const node = res.graph.nodes.find((n) => n.key === call.key)!;
    expect(coveredHandles(node, res.graph).has("no_answer")).toBe(true);
  });
});

// ─── §5.4 — collapse branch ("⋯ N steps") ───────────────────────────────────

describe("collapse branch (§5.4)", () => {
  it("folds the downstream of a string into a pill and back out", () => {
    const { g, call, hot, cold, stop, trigger } = callGraph();
    let w = attachString(g, trigger.key, "start", call.key).graph;
    w = attachString(w, call.key, GROUP_CONNECTED, hot.key).graph;
    w = attachString(w, call.key, GROUP_NOT_CONNECTED, cold.key).graph;
    const e = w.edges.find((x) => x.port === GROUP_NOT_CONNECTED)!;

    expect(hiddenNodeKeys(w).size).toBe(0);
    w = toggleBranchCollapse(w, e.id);
    const hidden = hiddenNodeKeys(w);
    expect(hidden.has(cold.key)).toBe(true);
    // the shared stop node stays visible through the open positive path
    expect(hidden.has(stop.key)).toBe(false);
    expect(collapsedBranchSize(w, e.id)).toBe(1);

    w = toggleBranchCollapse(w, e.id);
    expect(hiddenNodeKeys(w).size).toBe(0);
    expect(collapsedBranchSize(w, e.id)).toBe(0);
  });

  it("keeps validation intact while a branch is collapsed", () => {
    const { g, call, cold, trigger } = callGraph();
    let w = attachString(g, trigger.key, "start", call.key).graph;
    w = attachString(w, call.key, GROUP_NOT_CONNECTED, cold.key).graph;
    const e = w.edges.find((x) => x.port === GROUP_NOT_CONNECTED)!;
    const before = validateGraph(w).filter((i) => i.severity === "error").length;
    w = toggleBranchCollapse(w, e.id);
    expect(validateGraph(w).filter((i) => i.severity === "error").length).toBe(before);
  });
});

// ─── §9.4 — simulation: per-node outcomes + traversed strings ───────────────

describe("simulation path recording (§9.4)", () => {
  it("records the traversed string ids and honours per-node outcome choices", () => {
    const { g, call, hot, cold, trigger } = callGraph();
    let w = attachString(g, trigger.key, "start", call.key).graph;
    w = attachString(w, call.key, GROUP_CONNECTED, hot.key).graph;
    w = attachString(w, call.key, GROUP_NOT_CONNECTED, cold.key).graph;

    const sim = simulateWalk(w, {
      id: "manual",
      label: "Manual",
      description: "",
      choices: [],
      nodeChoices: { [call.key]: "no_answer" },
    });
    const callStep = sim.steps.find((s) => s.nodeKey === call.key);
    expect(callStep?.port).toBe("no_answer");
    const coldEdge = w.edges.find((e) => e.port === GROUP_NOT_CONNECTED)!;
    expect(sim.edgeIds).toContain(coldEdge.id);
    expect(sim.edgeIds.length).toBe(sim.steps.length - 1);
  });

  it("takes the group string for group outcomes and the detail string when wired", () => {
    const { g, call, hot, cold, trigger } = callGraph();
    let w = attachString(g, trigger.key, "start", call.key).graph;
    w = attachString(w, call.key, GROUP_CONNECTED, hot.key).graph;
    w = attachString(w, call.key, GROUP_NOT_CONNECTED, cold.key).graph;

    const viaDetail = simulateWalk(w, {
      id: "m",
      label: "m",
      description: "",
      choices: [],
      nodeChoices: { [call.key]: "connected_interested" },
    });
    const hotEdge = w.edges.find((e) => e.port === GROUP_CONNECTED)!;
    expect(viaDetail.edgeIds).toContain(hotEdge.id);
    expect(nodeDef(call.kind).category).toBe("channel");
  });
});
