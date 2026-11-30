// Automation — "+" handles and polarity strings (plan §3–§8, §12.2).
//
// Pure graph operations behind the canvas interactions: attach / detach /
// re-route / insert-on-string, Simple↔Detailed outcome modes, classification
// overrides, "Stop here", the §8.1 routing precedence (detail → group →
// otherwise → unhandled) and the §7 graph-schema v1→v2 migration. Everything is
// a pure function returning a new graph, so the editor can wrap each op in one
// undo step (PS-17).

import type {
  WfEdge,
  WfEdgeKind,
  WfNode,
  WfNodeConfig,
  WfNodeKind,
  WfOutcomeGroup,
  WfPortTone,
  WorkflowGraph,
} from "./types";
import {
  GROUP_CONNECTED,
  GROUP_NOT_CONNECTED,
  OTHERWISE_PORT,
  groupHandleOf,
  makeNode,
  nodeDef,
  outcomeGroupOf,
  outputsOf,
  portTone,
  sentimentOf,
  stopHereSet,
} from "./catalog";
import { nodeMap, outgoing, resolveOutcomeEdge, triggersOf } from "./graph";

// ─── String metadata (derived, v1-tolerant) ─────────────────────────────────

export function edgeKindOf(node: WfNode, edge: WfEdge): WfEdgeKind {
  if (edge.kind) return edge.kind;
  const port = outputsOf(node).find((p) => p.id === edge.port);
  if (port?.kind) return port.kind;
  return edge.port === OTHERWISE_PORT ? "otherwise" : "primary";
}

export function edgePolarityOf(node: WfNode, edge: WfEdge): WfPortTone {
  return edge.polarity ?? portTone(node, edge.port);
}

export function edgeGroupOf(node: WfNode, edge: WfEdge): WfOutcomeGroup | null {
  return edge.group ?? outcomeGroupOf(node, edge.port);
}

// ─── §8.1 routing precedence ────────────────────────────────────────────────

export { resolveOutcomeEdge, coveredHandles } from "./graph";
export type { RouteResolution } from "./graph";

// ─── String operations (§12.2 store actions — pure, one undo step each) ─────

export interface OpResult {
  ok: boolean;
  error?: string;
  graph: WorkflowGraph;
  edgeId?: string;
}

function newEdgeId(): string {
  return `e_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

/** PS-4/PS-19 — attach a string between two handles with shared validation rules. */
export function attachString(graph: WorkflowGraph, fromKey: string, handleId: string, toKey: string): OpResult {
  const nodes = nodeMap(graph);
  const from = nodes.get(fromKey);
  const to = nodes.get(toKey);
  if (!from) return { ok: false, error: "Source node not found.", graph };
  if (!to) return { ok: false, error: "Target node not found.", graph };
  if (fromKey === toKey) return { ok: false, error: "A string cannot loop a node into itself without a wait and a loop cap.", graph };
  if (nodeDef(to.kind).category === "trigger") return { ok: false, error: "Trigger nodes can only be starting points — pick a step node.", graph };
  if (!outputsOf(from).some((p) => p.id === handleId)) return { ok: false, error: `Unknown handle “${handleId}”.`, graph };
  if (outgoing(graph, fromKey, handleId).length) {
    return { ok: false, error: "This handle already has a string — re-route or detach it first (one string per output handle).", graph };
  }
  const node = from;
  const edge: WfEdge = {
    id: newEdgeId(),
    from: fromKey,
    port: handleId,
    to: toKey,
    kind: edgeKindOf(node, { id: "", from: fromKey, port: handleId, to: toKey }),
    polarity: portTone(node, handleId),
    group: outcomeGroupOf(node, handleId) ?? undefined,
    sentiment: sentimentOf(node, handleId) ?? undefined,
    label: outputsOf(node).find((p) => p.id === handleId)?.label ?? handleId,
  };
  return { ok: true, graph: { ...graph, schemaVersion: 2, edges: [...graph.edges, edge] }, edgeId: edge.id };
}

/** PS-3 — create a node and attach its string in one step (one undo action). */
export function addNodeFromHandle(
  graph: WorkflowGraph,
  fromKey: string,
  handleId: string,
  kind: WfNodeKind,
  at: { x: number; y: number },
  label?: string,
): OpResult {
  const node = makeNode(kind, at.x, at.y, label);
  const withNode: WorkflowGraph = { ...graph, schemaVersion: 2, nodes: [...graph.nodes, node] };
  const attached = attachString(withNode, fromKey, handleId, node.key);
  if (!attached.ok) return { ok: false, error: attached.error, graph };
  return { ok: true, graph: attached.graph, edgeId: attached.edgeId };
}

export function detachString(graph: WorkflowGraph, edgeId: string): WorkflowGraph {
  return { ...graph, edges: graph.edges.filter((e) => e.id !== edgeId), ui: { ...graph.ui, collapsedEdges: graph.ui?.collapsedEdges?.filter((id) => id !== edgeId) } };
}

/** §5.2 — drag a string's end to another node. */
export function rerouteString(graph: WorkflowGraph, edgeId: string, newToKey: string): OpResult {
  const edge = graph.edges.find((e) => e.id === edgeId);
  if (!edge) return { ok: false, error: "String not found.", graph };
  const nodes = nodeMap(graph);
  const target = nodes.get(newToKey);
  if (!target) return { ok: false, error: "Target node not found.", graph };
  if (nodeDef(target.kind).category === "trigger") return { ok: false, error: "Strings cannot point at trigger nodes.", graph };
  if (edge.from === newToKey) return { ok: false, error: "A string cannot loop a node into itself.", graph };
  return { ok: true, graph: { ...graph, edges: graph.edges.map((e) => (e.id === edgeId ? { ...e, to: newToKey } : e)) } };
}

/** PS-5 — insert a node in the middle of a string, keeping polarity and label. */
export function insertOnString(graph: WorkflowGraph, edgeId: string, kind: WfNodeKind, at: { x: number; y: number }, label?: string): OpResult {
  const edge = graph.edges.find((e) => e.id === edgeId);
  if (!edge) return { ok: false, error: "String not found.", graph };
  const node = makeNode(kind, at.x, at.y, label);
  const inEdge: WfEdge = { ...edge, id: newEdgeId(), to: node.key };
  const firstOut = outputsOf(node)[0]?.id ?? "done";
  const outEdge: WfEdge = {
    id: newEdgeId(),
    from: node.key,
    port: firstOut,
    to: edge.to,
    kind: "primary",
    polarity: portTone(node, firstOut),
  };
  return {
    ok: true,
    graph: {
      ...graph,
      schemaVersion: 2,
      nodes: [...graph.nodes, node],
      edges: [...graph.edges.filter((e) => e.id !== edgeId), inEdge, outEdge],
    },
    edgeId: outEdge.id,
  };
}

/** PS-6 — Simple shows the two group strings; Detailed shows every outcome. */
export function setOutcomeMode(graph: WorkflowGraph, nodeKey: string, mode: "simple" | "detailed"): WorkflowGraph {
  return {
    ...graph,
    nodes: graph.nodes.map((n) => (n.key === nodeKey ? { ...n, ui: { outcomeMode: mode, collapsed: n.ui?.collapsed ?? false } } : n)),
  };
}

/** §4.4 — re-classify a detail outcome (shown with an override badge). */
export function reclassifyOutcome(
  graph: WorkflowGraph,
  nodeKey: string,
  portId: string,
  patch: { group?: WfOutcomeGroup; polarity?: WfPortTone },
): WorkflowGraph {
  return {
    ...graph,
    nodes: graph.nodes.map((n) =>
      n.key === nodeKey ? { ...n, portOverrides: { ...n.portOverrides, [portId]: { ...n.portOverrides?.[portId], ...patch } } } : n,
    ),
  };
}

/** §4.4 — rename a headline label without changing logic. */
export function renameGroupLabel(graph: WorkflowGraph, nodeKey: string, group: WfOutcomeGroup, label: string): WorkflowGraph {
  return {
    ...graph,
    nodes: graph.nodes.map((n) =>
      n.key === nodeKey ? { ...n, labels: { ...n.labels, [group === "connected" ? "group_connected" : "group_not_connected"]: label } } : n,
    ),
  };
}

/** §19.6 — park an outcome as "Stop here" (explicitly unattached, counts as handled). */
export function markStopHere(graph: WorkflowGraph, nodeKey: string, handleId: string): WorkflowGraph {
  return {
    ...graph,
    nodes: graph.nodes.map((n) =>
      n.key === nodeKey && !stopHereSet(n).has(handleId) ? { ...n, stopHere: [...(n.stopHere ?? []), handleId] } : n,
    ),
    edges: graph.edges.filter((e) => !(e.from === nodeKey && e.port === handleId)),
  };
}

export function unmarkStopHere(graph: WorkflowGraph, nodeKey: string, handleId: string): WorkflowGraph {
  return {
    ...graph,
    nodes: graph.nodes.map((n) => (n.key === nodeKey ? { ...n, stopHere: (n.stopHere ?? []).filter((h) => h !== handleId) } : n)),
  };
}

// ─── §5.4 — collapse branch ("⋯ N steps" pill) ──────────────────────────────

/** Fold everything downstream of a string into a single pill (still validated). */
export function toggleBranchCollapse(graph: WorkflowGraph, edgeId: string): WorkflowGraph {
  const collapsed = new Set(graph.ui?.collapsedEdges ?? []);
  if (collapsed.has(edgeId)) collapsed.delete(edgeId);
  else collapsed.add(edgeId);
  return { ...graph, ui: { ...graph.ui, collapsedEdges: [...collapsed] } };
}

function reachableFrom(graph: WorkflowGraph, start: string): Set<string> {
  const seen = new Set<string>();
  const queue = [start];
  while (queue.length) {
    const key = queue.shift()!;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const e of outgoing(graph, key)) queue.push(e.to);
  }
  return seen;
}

function reachableThrough(graph: WorkflowGraph, pass: (e: WfEdge) => boolean): Set<string> {
  const seen = new Set<string>();
  const queue = triggersOf(graph).map((n) => n.key);
  while (queue.length) {
    const key = queue.shift()!;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const e of outgoing(graph, key)) if (pass(e)) queue.push(e.to);
  }
  return seen;
}

/**
 * Nodes hidden by collapsed strings: downstream of a collapsed edge but no
 * longer reachable from a trigger through open strings. Work-in-progress nodes
 * that are simply unreachable stay visible on the canvas.
 */
export function hiddenNodeKeys(graph: WorkflowGraph): Set<string> {
  const collapsedIds = new Set(graph.ui?.collapsedEdges ?? []);
  const hidden = new Set<string>();
  if (!collapsedIds.size) return hidden;
  const open = reachableThrough(graph, (e) => !collapsedIds.has(e.id));
  for (const e of graph.edges) {
    if (!collapsedIds.has(e.id)) continue;
    for (const key of reachableFrom(graph, e.to)) if (!open.has(key)) hidden.add(key);
  }
  for (const t of triggersOf(graph)) hidden.delete(t.key);
  return hidden;
}

/** How many steps a collapsed string folds away (the "⋯ N steps" pill). */
export function collapsedBranchSize(graph: WorkflowGraph, edgeId: string): number {
  const edge = graph.edges.find((e) => e.id === edgeId);
  if (!edge) return 0;
  const hidden = hiddenNodeKeys(graph);
  let n = 0;
  for (const key of reachableFrom(graph, edge.to)) if (hidden.has(key)) n += 1;
  return n;
}

// ─── §5.3 — recommended handlers (one click, correctly wired) ───────────────

export type WfHandlerKey =
  | "retry_nudge"
  | "contact_cleanup"
  | "opt_out"
  | "respect_preference"
  | "human_escalation"
  | "defer_window"
  | "goal_nudge"
  | "end_path";

interface HandlerStep {
  kind: WfNodeKind;
  label: string;
  config?: WfNodeConfig;
}

interface HandlerSpec {
  label: string;
  steps: HandlerStep[];
}

/**
 * Handler sub-flows from the scenario catalog (§7). Every output of every step
 * is wired to the next, so inserting a handler can never leave a dangling
 * branch or a new validation error behind.
 */
const HANDLER_CHAINS: Record<WfHandlerKey, HandlerSpec> = {
  retry_nudge: {
    label: "Retry ladder — wait, nudge, owner task",
    steps: [
      { kind: "wait_duration", label: "Wait 30 min", config: { durationMs: 30 * 60000 } },
      {
        kind: "channel_sms",
        label: "Tried to reach you",
        config: {
          template: "Hi {{lead.first_name}}, we tried to reach you — {{business_name}}. When is a good time to talk?",
          continueOnDelivery: true,
          replyWindowHours: 48,
        },
      },
      { kind: "crm_task", label: "Owner follow-up", config: { title: "Could not reach lead — follow up", type: "follow_up", dueHours: 24 } },
      { kind: "stop", label: "End of path", config: { reason: "Retry handler completed" } },
    ],
  },
  contact_cleanup: {
    label: "Contact cleanup — tag, verify, end",
    steps: [
      { kind: "crm_add_tag", label: "Tag: bad contact", config: { tag: "contact_invalid" } },
      { kind: "crm_task", label: "Verify contact details", config: { title: "Verify contact details", type: "follow_up", dueHours: 24 } },
      { kind: "stop", label: "End of path", config: { reason: "Invalid contact — flagged for review" } },
    ],
  },
  opt_out: {
    label: "Respect opt-out — suppress and end",
    steps: [
      { kind: "crm_set_dnc", label: "Opt out", config: { scope: "all" } },
      { kind: "stop", label: "Stop — opted out", config: { reason: "Lead asked not to be contacted" } },
    ],
  },
  respect_preference: {
    label: "Respect the answer — tag and end",
    steps: [
      { kind: "crm_add_tag", label: "Tag: not interested", config: { tag: "not_interested" } },
      { kind: "stop", label: "Stop — not interested", config: { reason: "Not interested — no further outreach" } },
    ],
  },
  human_escalation: {
    label: "Human handoff — owner task",
    steps: [
      { kind: "crm_task", label: "Owner: review", config: { title: "Workflow needs a human — review lead", type: "follow_up", dueHours: 2 } },
      { kind: "stop", label: "End of path", config: { reason: "Handed to a human" } },
    ],
  },
  defer_window: {
    label: "Defer to the next allowed window",
    steps: [
      { kind: "wait_until", label: "Next day 10:00", config: { atLocalTime: "10:00", useVariable: false, maxWaitHours: 24 } },
      { kind: "crm_task", label: "Retry when allowed", config: { title: "Retry in the next allowed window", type: "follow_up", dueHours: 1 } },
      { kind: "stop", label: "End of path", config: { reason: "Deferred to the next allowed window" } },
    ],
  },
  goal_nudge: {
    label: "Hot path — tag, owner task, goal",
    steps: [
      { kind: "crm_add_tag", label: "Tag: hot lead", config: { tag: "hot_lead" } },
      { kind: "crm_task", label: "Owner: act now", config: { title: "Hot lead — act now", type: "callback", dueHours: 1 } },
      { kind: "goal_reached", label: "Goal: positive outcome", config: { reason: "Positive outcome handled" } },
    ],
  },
  end_path: {
    label: "End of path",
    steps: [{ kind: "stop", label: "End of path", config: { reason: "End of path" } }],
  },
};

/** §5.3 — which handler the scenario catalog prescribes for a handle. */
export function recommendedHandlerFor(node: WfNode, handleId: string): WfHandlerKey {
  switch (handleId) {
    case "do_not_contact":
    case "unsubscribed":
    case "complaint":
      return "opt_out";
    case "wrong_number":
    case "invalid_number":
    case "bounced_hard":
      return "contact_cleanup";
    case "connected_not_interested":
      return "respect_preference";
    case "needs_human":
    case "task_overdue":
      return "human_escalation";
    case "blocked":
      return "defer_window";
    case OTHERWISE_PORT:
      return "human_escalation";
  }
  const tone = portTone(node, handleId);
  const group = outcomeGroupOf(node, handleId);
  if (tone === "error") return "human_escalation";
  if (tone === "timeout" || (tone === "negative" && group === "not_connected")) return "retry_nudge";
  if (tone === "negative") return "respect_preference";
  if (tone === "positive") return "goal_nudge";
  return "human_escalation";
}

export function handlerLabel(key: WfHandlerKey): string {
  return HANDLER_CHAINS[key].label;
}

const snap10 = (v: number): number => Math.round(v / 10) * 10;

/**
 * PS-3/§5.3 — insert the recommended handler for a handle and attach its
 * string in one operation (one undo step). The sub-flow is fully wired: every
 * output of every inserted node leads somewhere.
 */
export function applyRecommendedHandler(
  graph: WorkflowGraph,
  nodeKey: string,
  handleId: string,
  at?: { x: number; y: number },
): OpResult {
  const source = nodeMap(graph).get(nodeKey);
  if (!source) return { ok: false, error: "Source node not found.", graph };
  const spec = HANDLER_CHAINS[recommendedHandlerFor(source, handleId)];
  const baseX = snap10(at?.x ?? source.x + 320);
  const baseY = snap10(at?.y ?? source.y + 120);

  let g: WorkflowGraph = graph;
  const keys: string[] = [];
  spec.steps.forEach((step, i) => {
    const node = makeNode(step.kind, baseX, baseY + i * 130, step.label);
    node.config = { ...node.config, ...(step.config ?? {}) };
    keys.push(node.key);
    g = { ...g, schemaVersion: 2, nodes: [...g.nodes, node] };
  });

  // Wire every output of every step to the next one — no branch may dangle.
  for (let i = 0; i < keys.length - 1; i += 1) {
    const node = g.nodes.find((n) => n.key === keys[i])!;
    for (const p of outputsOf(node)) {
      const edge: WfEdge = {
        id: newEdgeId(),
        from: keys[i],
        port: p.id,
        to: keys[i + 1],
        kind: edgeKindOf(node, { id: "", from: keys[i], port: p.id, to: keys[i + 1] }),
        polarity: portTone(node, p.id),
        group: outcomeGroupOf(node, p.id) ?? undefined,
        sentiment: sentimentOf(node, p.id) ?? undefined,
        label: p.label,
      };
      g = { ...g, edges: [...g.edges, edge] };
    }
  }

  const attached = attachString(g, nodeKey, handleId, keys[0]);
  if (!attached.ok) return { ok: false, error: attached.error, graph };
  return { ok: true, graph: attached.graph, edgeId: attached.edgeId };
}

// ─── §7 graph schema v1 → v2 migration ──────────────────────────────────────

/**
 * Infers string metadata from the handle catalog and collapses converging detail
 * strings into group strings where behaviour is unchanged (§7 migration rules).
 */
export function migrateGraphV2(graph: WorkflowGraph): { graph: WorkflowGraph; converted: number; collapsed: number } {
  if (graph.schemaVersion === 2) return { graph, converted: 0, collapsed: 0 };
  const nodes = nodeMap(graph);
  let converted = 0;
  let edges: WfEdge[] = graph.edges.map((e) => {
    const node = nodes.get(e.from);
    if (!node) return e;
    if (e.kind && e.polarity) return e;
    converted += 1;
    return {
      ...e,
      kind: edgeKindOf(node, e),
      polarity: portTone(node, e.port),
      group: outcomeGroupOf(node, e.port) ?? undefined,
      sentiment: sentimentOf(node, e.port) ?? undefined,
      label: e.label ?? outputsOf(node).find((p) => p.id === e.port)?.label ?? e.port,
    };
  });

  // Collapse: all detail strings of a group pointing at the same node → one group string.
  let collapsed = 0;
  for (const node of nodes.values()) {
    if (!nodeDef(node.kind).channel) continue;
    for (const group of ["connected", "not_connected"] as WfOutcomeGroup[]) {
      const handle = groupHandleOf(group);
      const details = outputsOf(node).filter((p) => p.kind === "detail" && outcomeGroupOf(node, p.id) === group);
      if (details.length < 2) continue;
      if (edges.some((e) => e.from === node.key && e.port === handle)) continue;
      const targets = details.map((p) => edges.find((e) => e.from === node.key && e.port === p.id)?.to ?? null);
      if (targets.some((t) => t === null) || new Set(targets).size !== 1) continue;
      const target = targets[0]!;
      edges = edges.filter((e) => !(e.from === node.key && details.some((p) => p.id === e.port)));
      edges.push({
        id: newEdgeId(),
        from: node.key,
        port: handle,
        to: target,
        kind: "group",
        polarity: group === "connected" ? "positive" : "negative",
        group,
        label: group === "connected" ? "Connected" : "Not connected",
      });
      collapsed += 1;
    }
  }

  return { graph: { ...graph, schemaVersion: 2, edges }, converted, collapsed };
}

// ─── §10 overlay: string counts and ✓/✗ ratios ──────────────────────────────

export interface NodeRatio {
  connected: number;
  notConnected: number;
  total: number;
}

/** ✓/✗ ratio per node from recorded executions (§10 node ratio bar). */
export function groupRatio(
  node: WfNode,
  executions: { nodeKey: string; outcomePort: string | null; outcomeGroup?: WfOutcomeGroup | null }[],
): NodeRatio {
  const rows = executions.filter((e) => e.nodeKey === node.key && e.outcomePort);
  let connected = 0;
  let notConnected = 0;
  for (const e of rows) {
    const group = e.outcomeGroup ?? (e.outcomePort ? outcomeGroupOf(node, e.outcomePort) : null);
    if (group === "connected") connected += 1;
    else if (group === "not_connected") notConnected += 1;
  }
  return { connected, notConnected, total: rows.length };
}

/** §10 — volume per string, resolved through the same precedence as the engine. */
export function stringCounts(
  graph: WorkflowGraph,
  executions: { nodeKey: string; outcomePort: string | null }[],
): Map<string, number> {
  const nodes = nodeMap(graph);
  const counts = new Map<string, number>();
  for (const e of executions) {
    if (!e.outcomePort) continue;
    const node = nodes.get(e.nodeKey);
    if (!node) continue;
    const { edge } = resolveOutcomeEdge(graph, node, e.outcomePort);
    if (edge) counts.set(edge.id, (counts.get(edge.id) ?? 0) + 1);
  }
  return counts;
}

/** §5.4 — depth-ordered outline used by the accessible Linear view. */
export function linearOutline(graph: WorkflowGraph): { node: WfNode; via: string; depth: number }[] {
  const out: { node: WfNode; via: string; depth: number }[] = [];
  const seen = new Set<string>();
  const walk = (key: string, via: string, depth: number) => {
    if (seen.has(key) || depth > 40) return;
    seen.add(key);
    const node = nodeMap(graph).get(key);
    if (!node) return;
    out.push({ node, via, depth });
    for (const e of outgoing(graph, key)) walk(e.to, e.label ?? e.port, depth + 1);
  };
  for (const t of triggersOf(graph)) walk(t.key, "start", 0);
  return out;
}

export { GROUP_CONNECTED, GROUP_NOT_CONNECTED };
