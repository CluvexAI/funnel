// Automation — pure graph layer (plan §7, §11.2 lint, §12 simulation & coverage).
// No state, no side effects: validation, the 360° coverage checker, cost
// estimation, auto-layout and the simulator walk all operate on a WorkflowGraph.

import type {
  WfCoverageGap,
  WfCoverageReport,
  WfEdge,
  WfGuardRule,
  WfNode,
  WfNodeKind,
  WfOutcomeGroup,
  WfSimulation,
  WfSimStep,
  WorkflowGraph,
} from "./types";
import {
  OTHERWISE_PORT,
  WF_COST_PER_TOUCH,
  channelOf,
  isChannel,
  makeNode,
  mandatoryPorts,
  nodeDef,
  outcomeGroupOf,
  outputsOf,
  portTone,
  stopHereSet,
  groupHandleOf,
} from "./catalog";

export interface WfIssue {
  severity: "error" | "warning" | "info";
  nodeKey: string | null;
  message: string;
}

// ─── Graph helpers ──────────────────────────────────────────────────────────

export function nodeMap(graph: WorkflowGraph): Map<string, WfNode> {
  return new Map(graph.nodes.map((n) => [n.key, n]));
}

export function outgoing(graph: WorkflowGraph, nodeKey: string, port?: string) {
  return graph.edges.filter((e) => e.from === nodeKey && (port === undefined || e.port === port));
}

/**
 * PS-10 / §8.1 — which handles of a node are covered: an attached string, the
 * node's group string, the Otherwise string or an explicit "Stop here". A group
 * handle is also covered when every outcome in it is handled individually.
 */
export function coveredHandles(node: WfNode, graph: WorkflowGraph): Set<string> {
  const covered = new Set<string>();
  for (const p of outputsOf(node)) {
    if (outgoing(graph, node.key, p.id).length) covered.add(p.id);
    if (stopHereSet(node).has(p.id)) covered.add(p.id);
  }
  if (outgoing(graph, node.key, OTHERWISE_PORT).length > 0) {
    for (const p of outputsOf(node)) covered.add(p.id);
    return covered;
  }
  for (const group of ["connected", "not_connected"] as WfOutcomeGroup[]) {
    const handle = groupHandleOf(group);
    const details = outputsOf(node).filter((p) => p.kind === "detail" && outcomeGroupOf(node, p.id) === group);
    const groupWired = outgoing(graph, node.key, handle).length > 0 || stopHereSet(node).has(handle);
    if (groupWired) {
      covered.add(handle);
      for (const p of details) covered.add(p.id);
    } else if (details.length > 0 && details.every((p) => covered.has(p.id))) {
      covered.add(handle);
    }
  }
  return covered;
}

export function triggersOf(graph: WorkflowGraph): WfNode[] {
  return graph.nodes.filter((n) => nodeDef(n.kind).category === "trigger");
}

export function reachable(graph: WorkflowGraph): Set<string> {
  const seen = new Set<string>();
  const queue = triggersOf(graph).map((n) => n.key);
  while (queue.length) {
    const key = queue.shift()!;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const e of outgoing(graph, key)) queue.push(e.to);
  }
  return seen;
}

export interface RouteResolution {
  edge: WfEdge | null;
  via: "detail" | "group" | "otherwise" | "unhandled";
}

/**
 * §8.1 — resolve the string an outcome travels:
 * detail string → group string → Otherwise string → unhandled (safety path).
 * Shared by the engine, the simulator and the overlay counters.
 */
export function resolveOutcomeEdge(graph: WorkflowGraph, node: WfNode, outcomePort: string): RouteResolution {
  const detail = outgoing(graph, node.key, outcomePort)[0];
  if (detail) return { edge: detail, via: "detail" };
  const group = outcomeGroupOf(node, outcomePort);
  if (group) {
    const groupEdge = outgoing(graph, node.key, groupHandleOf(group))[0];
    if (groupEdge) return { edge: groupEdge, via: "group" };
  }
  const otherwise = outgoing(graph, node.key, OTHERWISE_PORT)[0];
  if (otherwise) return { edge: otherwise, via: "otherwise" };
  return { edge: null, via: "unhandled" };
}

/** True when the graph contains a cycle (loops need explicit caps, §11.1). */
export function hasCycle(graph: WorkflowGraph): boolean {
  const state = new Map<string, "visiting" | "done">();
  const visit = (key: string): boolean => {
    const s = state.get(key);
    if (s === "visiting") return true;
    if (s === "done") return false;
    state.set(key, "visiting");
    for (const e of outgoing(graph, key)) if (visit(e.to)) return true;
    state.set(key, "done");
    return false;
  };
  return graph.nodes.some((n) => visit(n.key));
}

// ─── Validation (§12.3 lint) ────────────────────────────────────────────────

export function validateGraph(graph: WorkflowGraph): WfIssue[] {
  const issues: WfIssue[] = [];
  const nodes = nodeMap(graph);
  const err = (nodeKey: string | null, message: string) => issues.push({ severity: "error", nodeKey, message });
  const warn = (nodeKey: string | null, message: string) => issues.push({ severity: "warning", nodeKey, message });
  const note = (nodeKey: string | null, message: string) => issues.push({ severity: "info", nodeKey, message });

  if (!triggersOf(graph).length) err(null, "Add a trigger node — every workflow needs a start.");

  for (const node of graph.nodes) {
    const def = nodeDef(node.kind);
    if (isChannel(node.kind) && !String(node.config.template ?? "").trim() && node.kind !== "channel_call_ai" && node.kind !== "channel_call_task") {
      err(node.key, `${def.label}: message template is empty.`);
    }
    if (node.kind === "crm_move_stage" && !String(node.config.laneId ?? "").trim()) {
      err(node.key, "Move stage: pick a target stage.");
    }
    if (node.kind === "crm_add_tag" && !String(node.config.tag ?? "").trim()) {
      err(node.key, "Add tag: enter a tag.");
    }
    if (node.kind === "wait_duration" && Number(node.config.durationMs ?? 0) <= 0) {
      err(node.key, "Wait duration must be greater than zero.");
    }
    if (node.kind === "trigger_stage_enter" && !String(node.config.laneId ?? "").trim()) {
      warn(node.key, "Enters stage: no stage selected — the trigger never fires.");
    }

    const outs = outputsOf(node);
    for (const e of outgoing(graph, node.key)) {
      if (!nodes.has(e.to)) err(node.key, `Edge points at a missing node (${e.to}).`);
      if (!outs.some((p) => p.id === e.port)) err(node.key, `Unknown outcome port “${e.port}” on ${def.label}.`);
    }

    if (!def.terminal) {
      // Dead ends drop leads silently (§22) — always continue somewhere.
      const anyOut = outs.some((p) => outgoing(graph, node.key, p.id).length > 0);
      if (!anyOut) {
        if (def.category === "trigger") {
          err(node.key, `${def.label} has no outgoing string — attach a “+” to its Start handle (PS-11).`);
        } else {
          err(node.key, `${def.label} has no outgoing path (dead end).`);
        }
      }
      // Logic and wait nodes must route every branch — an unconnected false/timeout
      // port would drop the run at runtime.
      if (def.category === "logic" || def.category === "wait") {
        for (const p of outs) {
          if (!outgoing(graph, node.key, p.id).length) err(node.key, `${def.label}: branch “${p.label}” is not connected.`);
        }
      }
      // Duplicate edge from the same port to the same node.
      const seen = new Set<string>();
      for (const e of outgoing(graph, node.key)) {
        const id = `${e.port}->${e.to}`;
        if (seen.has(id)) err(node.key, `Duplicate edge ${e.port} → ${e.to}.`);
        seen.add(id);
      }
      // §9.1 informational hints (never blocking).
      const hints = new Set<string>();
      for (const e1 of outs.flatMap((p) => outgoing(graph, node.key, p.id))) {
        for (const e2 of outs.flatMap((p) => outgoing(graph, node.key, p.id))) {
          if (e1.id === e2.id || e1.to !== e2.to) continue;
          const groupish = (id: string) => id.startsWith("group:");
          if (groupish(e1.port) !== groupish(e2.port)) hints.add("Detail and group strings point at the same node — the detail string is redundant.");
          const t1 = portTone(node, e1.port);
          const t2 = portTone(node, e2.port);
          if ((t1 === "positive" && t2 === "negative") || (t1 === "negative" && t2 === "positive")) {
            hints.add("Positive and negative strings converge on the same node — consider a Join node.");
          }
        }
      }
      for (const h of hints) note(node.key, h);
      if (node.kind === "split_ab") {
        const pct = Number(node.config.percentA ?? 50);
        if (pct < 0 || pct > 100) err(node.key, "A/B split percentage must be 0–100.");
      }
    }

    // §6.2 / PS-10 — mandatory outcomes need their own string, their group string,
    // the Otherwise string or an explicit "Stop here".
    const covered = coveredHandles(node, graph);
    for (const port of mandatoryPorts(node)) {
      if (!covered.has(port)) {
        err(node.key, `${def.label}: outcome “${port.replace(/_/g, " ")}” is not connected — attach a string, use Otherwise, or set it to “Stop here”.`);
      }
    }
  }

  const reach = reachable(graph);
  for (const node of graph.nodes) {
    if (!reach.has(node.key)) warn(node.key, `${nodeDef(node.kind).label} is unreachable from any trigger.`);
  }
  if (hasCycle(graph)) warn(null, "Graph contains a cycle — make sure every loop has a bounded attempt counter (§11.1).");
  if (graph.nodes.length > 300) warn(null, `Large graph (${graph.nodes.length} nodes) — consider sub-flows for readability and performance.`);

  return issues;
}

// ─── 360° coverage (§7 scenario catalog) ────────────────────────────────────

export interface WfScenarioRow {
  id: string;
  group: string;
  scenario: string;
  /** §9.3 — polarity family used for the coverage breakdown. */
  family: "positive" | "negative" | "system";
  /** Ports that must be wired on a channel node of these kinds (any of). */
  kinds?: WfNodeKind[];
  ports?: string[];
  /** Guard-based handling (§9). */
  guard?: WfGuardRule["event"];
  /** Require a routing node (condition/switch) to actually branch. */
  needsRouting?: boolean;
}

/** §7 — the scenarios the coverage checker verifies. */
export const WF_SCENARIOS: WfScenarioRow[] = [
  { id: "no_answer", group: "Doesn't connect", family: "negative", scenario: "Doesn't pick up", kinds: ["channel_call_ai", "channel_call_task"], ports: ["no_answer"] },
  { id: "busy_unreachable", group: "Doesn't connect", family: "negative", scenario: "Busy / phone off", kinds: ["channel_call_ai", "channel_call_task"], ports: ["busy", "unreachable"] },
  { id: "voicemail", group: "Doesn't connect", family: "negative", scenario: "Voicemail", kinds: ["channel_call_ai", "channel_call_task"], ports: ["voicemail"] },
  { id: "hung_up", group: "Doesn't connect", family: "negative", scenario: "Hangs up immediately", kinds: ["channel_call_ai", "channel_call_task"], ports: ["hung_up_early"] },
  { id: "wrong_number", group: "Doesn't connect", family: "negative", scenario: "Wrong / invalid number", kinds: ["channel_call_ai", "channel_call_task"], ports: ["wrong_number", "invalid_number"] },
  { id: "policy_blocked", group: "Doesn't connect", family: "system", scenario: "Blocked by policy", ports: ["blocked"] },
  { id: "interested", group: "Connects", family: "positive", scenario: "Interested — wants to proceed", kinds: ["channel_call_ai", "channel_call_task"], ports: ["connected_interested"] },
  { id: "send_info", group: "Connects", family: "positive", scenario: "Asks for info / WhatsApp", kinds: ["channel_call_ai", "channel_call_task"], ports: ["send_info"] },
  { id: "call_later", group: "Connects", family: "positive", scenario: "Asks to call later", kinds: ["channel_call_ai", "channel_call_task"], ports: ["call_later"] },
  { id: "not_interested", group: "Connects", family: "negative", scenario: "Not interested (hard/soft/price)", kinds: ["channel_call_ai", "channel_call_task"], ports: ["connected_not_interested"] },
  { id: "needs_human", group: "Connects", family: "system", scenario: "Asks for a human / complains", kinds: ["channel_call_ai", "channel_call_task"], ports: ["needs_human"] },
  { id: "do_not_contact", group: "Connects", family: "system", scenario: "Asks to stop contact", kinds: ["channel_call_ai", "channel_call_task"], ports: ["do_not_contact"] },
  { id: "reply_handled", group: "Messaging", family: "positive", scenario: "Replies (any intent)", ports: ["replied"], needsRouting: true },
  { id: "reply_stop", group: "Messaging", family: "system", scenario: "Replies STOP", guard: "stop_dnd" },
  { id: "no_reply", group: "Messaging", family: "negative", scenario: "No reply", ports: ["no_response"] },
  { id: "send_failed", group: "Messaging", family: "negative", scenario: "Message failed / undelivered", ports: ["failed"] },
  { id: "email_bounce", group: "Messaging", family: "negative", scenario: "Email bounce / unsubscribe / complaint", kinds: ["channel_email"], ports: ["bounced_hard", "unsubscribed", "complaint"] },
  { id: "wa_window", group: "Messaging", family: "negative", scenario: "WhatsApp 24h window closed", kinds: ["channel_whatsapp"], ports: ["window_closed"] },
  { id: "stage_changed", group: "Lifecycle", family: "system", scenario: "Stage changed by human", guard: "stage_changed" },
  { id: "takeover", group: "Lifecycle", family: "system", scenario: "Human takes over", guard: "human_takeover" },
  { id: "terminal", group: "Lifecycle", family: "system", scenario: "Won / Lost terminal stage", guard: "terminal_stage" },
  { id: "timeout", group: "Lifecycle", family: "system", scenario: "Run exceeds max duration", guard: "max_duration" },
];

function portWired(graph: WorkflowGraph, kinds: WfNodeKind[] | undefined, port: string): boolean {
  // PS-7 — a group string (or Otherwise) handles the outcomes without a dedicated
  // detail string, so coverage resolves through the same precedence as the engine.
  return graph.nodes.some((n) => {
    if (kinds && !kinds.includes(n.kind)) return false;
    if (!isChannel(n.kind) && !kinds) return false;
    return resolveOutcomeEdge(graph, n, port).via !== "unhandled";
  });
}

function routingExists(graph: WorkflowGraph): boolean {
  return graph.nodes.some((n) => n.kind === "switch_outcome" || n.kind === "condition");
}

export function guardEnabled(graph: WorkflowGraph, event: WfGuardRule["event"]): boolean {
  return graph.guards.some((g) => g.event === event && (g.enabled || g.locked));
}

export function coverageReport(graph: WorkflowGraph): WfCoverageReport {
  const gaps: WfCoverageGap[] = [];
  const breakdown = {
    positiveHandled: 0,
    positiveTotal: 0,
    negativeHandled: 0,
    negativeTotal: 0,
    systemHandled: 0,
    systemTotal: 0,
  };
  const mark = (family: "positive" | "negative" | "system", ok: boolean) => {
    const totalKey = `${family}Total` as const;
    const handledKey = `${family}Handled` as const;
    breakdown[totalKey] += 1;
    if (ok) breakdown[handledKey] += 1;
  };
  let handled = 0;
  for (const row of WF_SCENARIOS) {
    // Scenario rows that need a channel of a kind the graph does not use are N/A → counted as handled.
    const relevantNodes = row.kinds ? graph.nodes.filter((n) => row.kinds!.includes(n.kind)) : graph.nodes.filter((n) => isChannel(n.kind));
    const na = row.kinds ? relevantNodes.length === 0 : !graph.nodes.some((n) => isChannel(n.kind));
    if (na && !row.guard) {
      handled += 1;
      mark(row.family, true);
      continue;
    }
    let ok = false;
    if (row.guard) {
      ok = guardEnabled(graph, row.guard);
    } else {
      ok = (row.ports ?? []).every((p) => portWired(graph, row.kinds, p));
      if (ok && row.needsRouting && !routingExists(graph)) ok = false;
    }
    mark(row.family, ok);
    if (ok) {
      handled += 1;
    } else {
      gaps.push({
        scenario: row.scenario,
        group: row.group,
        nodeKey: relevantNodes[0]?.key ?? null,
        port: row.ports?.[0] ?? null,
        message: row.guard
          ? `No handler for “${row.scenario}” — enable the ${row.guard.replace(/_/g, " ")} guard.`
          : `No path for “${row.scenario}” — connect ${(row.ports ?? []).map((p) => p.replace(/_/g, " ")).join(" / ")}${row.needsRouting ? " and route replies" : ""}.`,
      });
    }
  }

  const issues = validateGraph(graph);
  const deadEnds = issues
    .filter((i) => i.severity === "error" && /dead end|no outgoing string/.test(i.message))
    .map((i) => i.nodeKey ?? "")
    .filter(Boolean);
  const unreachable = issues.filter((i) => /unreachable/.test(i.message)).map((i) => i.nodeKey ?? "").filter(Boolean);
  const errors = issues.filter((i) => i.severity === "error").length;

  return {
    coveragePct: Math.round((handled / WF_SCENARIOS.length) * 100),
    gaps,
    deadEnds,
    unreachable,
    errors,
    // §9.3 — coverage is never "reliable" while structural errors exist (the
    // "100 % with 2 errors" inconsistency from the plan's screenshot).
    reliable: errors === 0,
    breakdown,
  };
}

// ─── Cost & volume estimator (§12.4) ────────────────────────────────────────

export interface WfEstimate {
  touchesPerLead: { channel: string; count: number }[];
  costPerLead: number;
  costPer1000: number;
  messagesPerLead: number;
  callsPerLead: number;
}

/** Expected-cost walk: assumes every branch is taken at most once along a path. */
export function estimateWorkflow(graph: WorkflowGraph): WfEstimate {
  const nodes = nodeMap(graph);
  const counts = new Map<string, number>();
  const visited = new Set<string>();
  const walk = (key: string, depth: number) => {
    if (depth > 60 || visited.has(key)) return;
    visited.add(key);
    const node = nodes.get(key);
    if (!node) return;
    const channel = channelOf(node.kind);
    if (channel) counts.set(channel, (counts.get(channel) ?? 0) + 1);
    const outs = outgoing(graph, key);
    for (const e of outs) walk(e.to, depth + 1);
  };
  for (const t of triggersOf(graph)) for (const e of outgoing(graph, t.key)) walk(e.to, 1);

  const touchesPerLead = [...counts.entries()].map(([channel, count]) => ({ channel, count }));
  const costPerLead = Math.round(touchesPerLead.reduce((s, t) => s + (WF_COST_PER_TOUCH[t.channel] ?? 0) * t.count, 0) * 100) / 100;
  return {
    touchesPerLead,
    costPerLead,
    costPer1000: Math.round(costPerLead * 1000 * 100) / 100,
    messagesPerLead: touchesPerLead.filter((t) => t.channel !== "call").reduce((s, t) => s + t.count, 0),
    callsPerLead: counts.get("call") ?? 0,
  };
}

// ─── Auto-layout (§4.3) ─────────────────────────────────────────────────────

/** Layered left→right layout by distance from the nearest trigger.
 *  `groupByPolarity` (§5.4) orders each column positive-first, negative-last. */
export function autoLayout(
  graph: WorkflowGraph,
  spacing = { x: 260, y: 130 },
  opts: { groupByPolarity?: boolean } = {},
): WorkflowGraph {
  const nodes = nodeMap(graph);
  const depth = new Map<string, number>();
  const queue: [string, number][] = triggersOf(graph).map((n) => [n.key, 0]);
  while (queue.length) {
    const [key, d] = queue.shift()!;
    if ((depth.get(key) ?? Infinity) <= d) continue;
    depth.set(key, d);
    for (const e of outgoing(graph, key)) queue.push([e.to, d + 1]);
  }
  const polarityRank = (key: string): number => {
    const ranks = graph.edges
      .filter((e) => e.to === key)
      .map((e) => {
        const tone = portTone(nodes.get(e.from) ?? ({ key: e.from } as WfNode), e.port);
        return tone === "positive" ? 0 : tone === "neutral" ? 1 : tone === "timeout" ? 2 : tone === "blocked" ? 2 : 3;
      });
    return ranks.length ? Math.min(...ranks) : 1;
  };
  const byDepth = new Map<number, string[]>();
  for (const node of graph.nodes) {
    const d = depth.get(node.key) ?? 0;
    byDepth.set(d, [...(byDepth.get(d) ?? []), node.key]);
  }
  const pos = new Map<string, { x: number; y: number }>();
  for (const [d, keys] of [...byDepth.entries()].sort((a, b) => a[0] - b[0])) {
    const ordered = opts.groupByPolarity
      ? [...keys].sort((a, b) => polarityRank(a) - polarityRank(b) || a.localeCompare(b))
      : keys;
    ordered.forEach((key, i) => pos.set(key, { x: 80 + d * spacing.x, y: 80 + i * spacing.y }));
  }
  return {
    ...graph,
    nodes: graph.nodes.map((n) => ({ ...n, ...(pos.get(n.key) ?? { x: n.x, y: n.y }) })),
  };
}

// ─── Simulation (§12.1 scenario tester) ─────────────────────────────────────

export interface WfScenarioChoice {
  /** Port to take when a node of this kind is reached. */
  kind: WfNodeKind;
  port: string;
  /** §9.4 — pin the choice to one specific node instead of a whole kind. */
  nodeKey?: string;
}

export interface WfScenario {
  id: string;
  label: string;
  description: string;
  /** Ordered outcome choices consumed as channel nodes are reached. */
  choices: WfScenarioChoice[];
  /** §9.4 — manual mode: outcome port per channel node (`nodeKey` → port id). */
  nodeChoices?: Record<string, string>;
  /** Run variables available to conditions (e.g. intent after replies). */
  vars?: Record<string, unknown>;
  /** Force the run to exit here (e.g. lead replies STOP). */
  exitAt?: { kind: WfNodeKind; reason: string };
}

/** §7 / §12 scenario packs shipped with the builder. */
export const WF_SCENARIO_PACKS: WfScenario[] = [
  {
    id: "no_answer_x3",
    label: "Doesn't pick up ×3",
    description: "All attempts ring out — the ladder should exhaust and fall back to messaging.",
    choices: [
      { kind: "channel_call_ai", port: "no_answer" },
      { kind: "channel_call_task", port: "no_answer" },
      { kind: "channel_call_ai", port: "no_answer" },
      { kind: "channel_call_task", port: "no_answer" },
      { kind: "channel_call_ai", port: "no_answer" },
      { kind: "channel_call_task", port: "no_answer" },
    ],
  },
  {
    id: "call_later",
    label: "Asks to call later",
    description: "The lead asks for a callback — expect a confirmation, wait and a new call.",
    choices: [
      { kind: "channel_call_ai", port: "call_later" },
      { kind: "channel_call_task", port: "call_later" },
      { kind: "channel_sms", port: "delivered" },
      { kind: "channel_whatsapp", port: "delivered" },
    ],
    vars: { intent: "call_later", callback_at: "tomorrow 17:30" },
  },
  {
    id: "interested",
    label: "Interested — wants to proceed",
    description: "Connected and interested — expect stage move, owner task and goal.",
    choices: [
      { kind: "channel_call_ai", port: "connected_interested" },
      { kind: "channel_call_task", port: "connected_interested" },
    ],
    vars: { intent: "positive" },
  },
  {
    id: "hard_no",
    label: "Not interested (hard no)",
    description: "Declines firmly — expect reason capture and a clean exit with no further pressure.",
    choices: [
      { kind: "channel_call_ai", port: "connected_not_interested" },
      { kind: "channel_call_task", port: "connected_not_interested" },
    ],
    vars: { intent: "negative_hard" },
    exitAt: { kind: "crm_set_dnc", reason: "Lead asked not to be contacted" },
  },
  {
    id: "stop_reply",
    label: "Replies STOP",
    description: "Opt-out keyword on a message — Global Guard must exit and suppress.",
    choices: [
      { kind: "channel_sms", port: "replied" },
      { kind: "channel_whatsapp", port: "replied" },
      { kind: "channel_email", port: "replied" },
    ],
    vars: { intent: "stop" },
    exitAt: { kind: "channel_sms", reason: "STOP received — Global Guard exit + suppression" },
  },
  {
    id: "no_reply",
    label: "No reply",
    description: "Messages land but nobody answers — expect the nurture cadence to continue.",
    choices: [
      { kind: "channel_sms", port: "delivered" },
      { kind: "channel_whatsapp", port: "delivered" },
      { kind: "channel_email", port: "delivered" },
    ],
    vars: { intent: "other" },
  },
];

const clock = (ms: number) => {
  const h = Math.floor(ms / 3600000);
  const d = Math.floor(h / 24);
  return d > 0 ? `+${d}d ${h % 24}h` : h > 0 ? `+${h}h` : `+${Math.round(ms / 60000)}m`;
};

/**
 * Walks the graph with scenario choices and produces a time-lapse trace.
 * Nothing is sent — this is the §12.1 dry run.
 */
export function simulateWalk(graph: WorkflowGraph, scenario: WfScenario): WfSimulation {
  const nodes = nodeMap(graph);
  const steps: WfSimStep[] = [];
  const touches = new Map<string, number>();
  const edgeIds: string[] = [];
  let atMs = 0;
  let cost = 0;
  let exited = false;
  let exitReason: string | null = null;
  let choiceIdx = 0;
  const vars: Record<string, unknown> = { ...(scenario.vars ?? {}) };
  const used = new Set<string>();
  const visits = new Map<string, number>();

  const effectsFor = (node: WfNode): string[] => {
    switch (node.kind) {
      case "crm_move_stage":
        return [`Move stage → ${String(node.config.laneId || "(unset)")}`];
      case "crm_add_tag":
        return [`Tag “${String(node.config.tag)}”`];
      case "crm_task":
        return [`Create task “${String(node.config.title)}”`];
      case "crm_note":
        return ["Write timeline note"];
      case "crm_set_dnc":
        return ["Mark do-not-contact + suppress"];
      case "crm_assign_owner":
        return [`Assign owner (${String(node.config.assignee)})`];
      case "goal_reached":
        return [`Goal: ${String(node.config.reason)}`];
      case "stop":
        return [`Exit: ${String(node.config.reason)}`];
      default:
        return [];
    }
  };

  const runNode = (key: string, depth: number): void => {
    if (exited || depth > 80) return;
    const node = nodes.get(key);
    if (!node) return;
    const def = nodeDef(node.kind);
    const channel = channelOf(node.kind);
    let port: string | null = null;
    let detail = def.label;

    // §11.1 — loops must be bounded; the dry run stops instead of spinning.
    const visit = (visits.get(key) ?? 0) + 1;
    visits.set(key, visit);
    if (visit > 3) {
      steps.push({ nodeKey: key, nodeLabel: node.label, kind: node.kind, port: null, atMs, detail: `Loop bound reached at ${node.label} — stopped`, effects: [] });
      exited = true;
      exitReason = `Loop bound reached at ${node.label}`;
      return;
    }

    if (scenario.exitAt && node.kind === scenario.exitAt.kind && !used.has(`exit:${key}`)) {
      used.add(`exit:${key}`);
      steps.push({ nodeKey: key, nodeLabel: node.label, kind: node.kind, port: null, atMs, detail: scenario.exitAt.reason, effects: [] });
      exited = true;
      exitReason = scenario.exitAt.reason;
      return;
    }

    if (def.category === "trigger") {
      port = "start";
      detail = `Trigger · ${def.label}`;
    } else if (channel) {
      // §9.4 — a per-node manual choice wins; then a pinned choice; then the next
      // scenario choice for this node kind (falls back to the first one).
      const pinned = scenario.nodeChoices?.[key] ?? scenario.choices.find((c, i) => i >= choiceIdx && c.nodeKey === key)?.port ?? scenario.choices.find((c) => c.nodeKey === key)?.port ?? null;
      let want = pinned;
      if (!want) {
        let idx = scenario.choices.findIndex((c, i) => i >= choiceIdx && !c.nodeKey && c.kind === node.kind);
        if (idx < 0) idx = scenario.choices.findIndex((c) => !c.nodeKey && c.kind === node.kind);
        want = idx >= 0 ? scenario.choices[idx].port : null;
        if (idx >= 0) choiceIdx = idx + 1;
      }
      port = want && outputsOf(node).some((p) => p.id === want) ? want : outputsOf(node).find((p) => p.id !== OTHERWISE_PORT)?.id ?? OTHERWISE_PORT;
      touches.set(channel, (touches.get(channel) ?? 0) + 1);
      cost += WF_COST_PER_TOUCH[channel] ?? 0;
      atMs += channel === "call" ? 3 * 60000 : 2 * 60000;
      detail = `${def.label} → ${port.replace(/_/g, " ")}`;
    } else if (node.kind === "wait_duration") {
      atMs += Number(node.config.durationMs ?? 0);
      port = "done";
      detail = `Wait ${clock(Number(node.config.durationMs ?? 0))}`;
    } else if (node.kind === "wait_until") {
      atMs += 6 * 3600000;
      port = "done";
      detail = `Wait until ${node.config.useVariable ? "{{callback_at}}" : String(node.config.atLocalTime)}`;
    } else if (node.kind === "wait_for_event") {
      const arrived = String(node.config.event) === "message.replied" && vars.intent && vars.intent !== "other";
      atMs += arrived ? 30 * 60000 : Number(node.config.timeoutHours ?? 48) * 3600000;
      port = arrived ? "done" : "timeout";
      detail = arrived ? `Event ${String(node.config.event)} arrived` : `No ${String(node.config.event)} within window`;
    } else if (node.kind === "condition") {
      const left = resolveVar(String(node.config.left ?? ""), vars);
      const right = String(node.config.right ?? "");
      const op = String(node.config.op ?? "equals");
      const result =
        op === "exists" ? left !== "" : op === "contains" ? left.includes(right) : op === "gt" ? Number(left) > Number(right) : op === "lt" ? Number(left) < Number(right) : op === "not_equals" ? left !== right : left === right;
      port = result ? "true" : "false";
      detail = `${String(node.config.left)} ${op} ${right} → ${port}`;
    } else if (node.kind === "switch_outcome") {
      const value = resolveVar(String(node.config.variable ?? ""), vars);
      const cases = String(node.config.cases ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      port = cases.includes(value) ? value : "default";
      detail = `${String(node.config.variable)} = ${value || "(unset)"} → ${port}`;
    } else if (node.kind === "split_ab") {
      port = "a";
      detail = `Split → A (${node.config.percentA}%)`;
    } else {
      port = outputsOf(node)[0]?.id ?? null;
      detail = def.label;
    }

    const effects = effectsFor(node);
    steps.push({ nodeKey: key, nodeLabel: node.label, kind: node.kind, port, atMs, detail, effects });
    if (def.terminal) {
      exited = true;
      exitReason = node.kind === "goal_reached" ? `Goal: ${String(node.config.reason)}` : String(node.config.reason);
      return;
    }
    // §8.1 — same routing precedence as the engine: detail → group → Otherwise.
    const resolution = resolveOutcomeEdge(graph, node, port ?? "");
    if (!resolution.edge) {
      exited = true;
      exitReason = `No string from ${node.label} on “${port}” — the engine would pause and create a task (§8.2)`;
      return;
    }
    edgeIds.push(resolution.edge.id);
    runNode(resolution.edge.to, depth + 1);
  };

  for (const t of triggersOf(graph)) {
    runNode(t.key, 0);
    if (exited) break;
  }

  return {
    steps,
    exited,
    exitReason,
    estimatedCost: Math.round(cost * 100) / 100,
    touches: [...touches.entries()].map(([channel, count]) => ({ channel, count })),
    edgeIds,
  };
}

function resolveVar(token: string, vars: Record<string, unknown>): string {
  const m = token.match(/^\{\{(.+)\}\}$/);
  if (!m) return token;
  const value = vars[m[1].trim()];
  return value === undefined || value === null ? "" : String(value);
}

/** Suggested handler sub-flow for a coverage gap ("Add handler", §12.3). */
export function handlerSuggestion(gap: WfCoverageGap): { kind: WfNodeKind; label: string } {
  if (gap.group === "Messaging") return { kind: "crm_task", label: "Create task for owner" };
  if (gap.group === "Lifecycle") return { kind: "stop", label: "Stop run with reason" };
  return { kind: "wait_duration", label: "Wait, then retry" };
}

// ─── Vertical flow layout (Triggers row + top-down action chain) ────────────

export interface FlowLayoutOptions {
  cardW?: number;
  cardH?: number;
  /** Vertical gap between one card's connector end and the next card's top. */
  vGap?: number;
  /** Horizontal gap between sibling branches. */
  hGap?: number;
  /** Extra height reserved under a branching card for its branch pills. */
  branchH?: number;
}

/**
 * The builder canvas is a vertical flow: trigger cards in a row at the top,
 * actions stacked top-down, branches fan into columns. Positions are derived
 * purely from graph topology (the trigger's next action hangs below it).
 */
export function flowLayout(graph: WorkflowGraph, opts: FlowLayoutOptions = {}): Map<string, { x: number; y: number }> {
  const cardW = opts.cardW ?? 232;
  const cardH = opts.cardH ?? 64;
  const vGap = opts.vGap ?? 92;
  const hGap = opts.hGap ?? 56;
  const branchH = opts.branchH ?? 34;
  const originX = 48;
  const triggerY = 28;
  const pos = new Map<string, { x: number; y: number }>();
  const nodes = nodeMap(graph);
  const branching = (key: string): boolean => (nodes.get(key) ? outputsOf(nodes.get(key)!).length > 1 : false);

  const childrenOf = (key: string): string[] => {
    const seen = new Set<string>();
    const kids: string[] = [];
    for (const e of outgoing(graph, key)) {
      if (seen.has(e.to) || pos.has(e.to) || nodes.get(e.to)?.kind && nodeDef(nodes.get(e.to)!.kind).category === "trigger") continue;
      seen.add(e.to);
      kids.push(e.to);
    }
    return kids;
  };

  const widthOf = (key: string, depth: number): number => {
    if (depth > 40) return cardW;
    const kids = childrenOf(key);
    if (!kids.length) return cardW;
    if (kids.length === 1) return Math.max(cardW, widthOf(kids[0], depth + 1));
    return kids.reduce((s, k) => s + widthOf(k, depth + 1), 0) + hGap * (kids.length - 1);
  };

  const place = (key: string, cx: number, y: number, depth: number): void => {
    if (depth > 40 || pos.has(key)) return;
    pos.set(key, { x: cx - cardW / 2, y });
    const kids = childrenOf(key);
    const childY = y + cardH + (branching(key) ? branchH : 0) + vGap;
    if (kids.length === 1) {
      place(kids[0], cx, childY, depth + 1);
    } else if (kids.length > 1) {
      const total = kids.reduce((s, k) => s + widthOf(k, depth + 1), 0) + hGap * (kids.length - 1);
      let left = cx - total / 2;
      for (const k of kids) {
        const w = widthOf(k, depth + 1);
        place(k, left + w / 2, childY, depth + 1);
        left += w + hGap;
      }
    }
  };

  // Triggers form the top row.
  const triggers = triggersOf(graph);
  triggers.forEach((t, i) => pos.set(t.key, { x: originX + i * (cardW + hGap), y: triggerY }));

  // The trigger's next action starts the chain below the row.
  const roots: string[] = [];
  for (const t of triggers) {
    for (const e of outgoing(graph, t.key)) {
      if (!roots.includes(e.to) && !triggers.some((x) => x.key === e.to)) roots.push(e.to);
    }
  }
  const rootY = triggerY + cardH + vGap;
  let left = originX;
  for (const r of roots) {
    const w = widthOf(r, 0);
    place(r, left + w / 2, rootY, 0);
    left += w + hGap;
  }

  // Work in progress (not reachable from a trigger yet) sits in its own row below.
  const orphanY = Math.max(triggerY, ...[...pos.values()].map((p) => p.y)) + cardH + vGap * 1.2;
  let orphanX = originX;
  for (const n of graph.nodes) {
    if (pos.has(n.key)) continue;
    pos.set(n.key, { x: orphanX, y: orphanY });
    orphanX += cardW + hGap;
  }
  return pos;
}

export function emptyGraph(): WorkflowGraph {
  const trigger = makeNode("trigger_lead_created", 80, 160, "Lead created");
  return {
    nodes: [trigger],
    edges: [],
    guards: defaultGuards(),
    viewport: { x: 0, y: 0, zoom: 1 },
  };
}

/** §9 — safety-critical guards ship enabled and locked. */
export function defaultGuards(): WfGuardRule[] {
  return [
    { id: "g_stop", event: "stop_dnd", action: "exit", enabled: true, locked: true },
    { id: "g_consent", event: "consent_revoked", action: "skip_channel", enabled: true, locked: true },
    { id: "g_takeover", event: "human_takeover", action: "pause", enabled: true },
    { id: "g_stage", event: "stage_changed", action: "exit", enabled: true },
    { id: "g_terminal", event: "terminal_stage", action: "exit", enabled: true, locked: true },
    { id: "g_goal", event: "goal_reached", action: "exit", enabled: true, locked: true },
    { id: "g_duration", event: "max_duration", action: "exit", enabled: true, days: 30 },
    { id: "g_budget", event: "budget_exhausted", action: "pause", enabled: false },
  ];
}
