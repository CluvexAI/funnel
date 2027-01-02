// The funnel graph: a campaign node (where visitors come from) and one node per website page, joined by "next" arrows.
// Pure rules shared by the canvas and the server, so a graph the canvas allows is a graph the server accepts.

export const STEP_TYPES = ["landing", "optin", "sales", "upsell", "downsell", "webinar", "thankyou", "page"] as const;
export type StepType = (typeof STEP_TYPES)[number];

export const STEP_LABEL: Record<StepType, string> = {
  landing: "Landing page", optin: "Opt-in page", sales: "Sales page", upsell: "Upsell", downsell: "Downsell", webinar: "Webinar", thankyou: "Thank you", page: "Page",
};

export type FunnelNode =
  | { id: string; kind: "campaign"; x: number; y: number }
  /** `variantOf`: the step this one is a split-test variant of (a copy of its page with its own address), or unset for an ordinary step. */
  | { id: string; kind: "page"; x: number; y: number; stepType: StepType; pageId: string; variantOf?: string };

export interface FunnelEdge { id: string; from: string; to: string }

export interface FunnelGraph { nodes: FunnelNode[]; edges: FunnelEdge[] }

export const NODE_W = 260;
export const NODE_H = 118;
export const MAX_NODES = 100;
const MAX_EDGES = 300;
const LIMIT = 20_000;

const ID = /^[A-Za-z0-9_-]{1,80}$/;

export const emptyGraph = (): FunnelGraph => ({ nodes: [{ id: "campaign", kind: "campaign", x: 0, y: 0 }], edges: [] });

/** Would adding from → to close a loop? */
function reaches(edges: readonly FunnelEdge[], start: string, goal: string): boolean {
  const seen = new Set<string>();
  const todo = [start];
  while (todo.length) {
    const at = todo.pop()!;
    if (at === goal) return true;
    if (seen.has(at)) continue;
    seen.add(at);
    for (const e of edges) if (e.from === at) todo.push(e.to);
  }
  return false;
}

/** Why these two nodes can't be joined, or "" when they can. */
export function connectProblem(g: FunnelGraph, from: string, to: string): string {
  const a = g.nodes.find((n) => n.id === from);
  const b = g.nodes.find((n) => n.id === to);
  if (!a || !b) return "That step no longer exists.";
  if (from === to) return "A step can't lead to itself.";
  if (b.kind === "campaign") return "Nothing can lead back to the campaign.";
  if (g.edges.some((e) => e.from === from && e.to === to)) return "Those steps are already connected.";
  if (reaches(g.edges, to, from)) return "That would send visitors round in a loop.";
  return "";
}

/** Joins two nodes. A page has one "next" step, so its old arrow is replaced; the campaign can start on several pages. */
export function connect(g: FunnelGraph, from: string, to: string): FunnelGraph {
  const source = g.nodes.find((n) => n.id === from);
  const kept = source?.kind === "page" ? g.edges.filter((e) => e.from !== from) : g.edges;
  if (connectProblem({ nodes: g.nodes, edges: kept }, from, to)) return g;
  return { nodes: g.nodes, edges: [...kept, { id: `e_${from}_${to}`.slice(0, 80), from, to }] };
}

export function removeNode(g: FunnelGraph, id: string): FunnelGraph {
  if (g.nodes.find((n) => n.id === id)?.kind !== "page") return g;
  return { nodes: g.nodes.filter((n) => n.id !== id), edges: g.edges.filter((e) => e.from !== id && e.to !== id) };
}

/** Adds a page step under the lowest node and joins it to the last step in the chain, if there is an obvious one. */
export function addPageNode(g: FunnelGraph, node: { id: string; pageId: string; stepType: StepType }): FunnelGraph {
  if (g.nodes.length >= MAX_NODES || g.nodes.some((n) => n.kind === "page" && n.pageId === node.pageId)) return g;
  const lowest = g.nodes.reduce((a, b) => (b.y > a.y ? b : a));
  const next: FunnelGraph = { nodes: [...g.nodes, { ...node, kind: "page", x: lowest.x, y: lowest.y + NODE_H + 80 }], edges: g.edges };
  const leaf = lowest.kind === "page" ? !g.edges.some((e) => e.from === lowest.id) : g.edges.length === 0;
  return leaf ? connect(next, lowest.id, node.id) : next;
}

/** Lays the steps out in rows by their distance from the campaign; steps nothing leads to sit in a last row. */
export function autoLayout(g: FunnelGraph): FunnelGraph {
  const depth = new Map<string, number>();
  const starts = g.nodes.filter((n) => n.kind === "campaign").map((n) => n.id);
  for (const s of starts) depth.set(s, 0);
  // The graph has no loops, so a node's depth settles within nodes.length passes.
  for (let i = 0; i < g.nodes.length; i++) {
    for (const e of g.edges) {
      const d = depth.get(e.from);
      if (d !== undefined && (depth.get(e.to) ?? -1) < d + 1) depth.set(e.to, d + 1);
    }
  }
  const loose = Math.max(0, ...depth.values()) + 1;
  const rows = new Map<number, FunnelNode[]>();
  for (const n of g.nodes) {
    const d = depth.get(n.id) ?? loose;
    rows.set(d, [...(rows.get(d) ?? []), n]);
  }
  const at = new Map<string, { x: number; y: number }>();
  for (const [d, row] of rows) row.sort((a, b) => a.x - b.x).forEach((n, i) => at.set(n.id, { x: (i - (row.length - 1) / 2) * (NODE_W + 60), y: d * (NODE_H + 80) }));
  return { nodes: g.nodes.map((n) => ({ ...n, ...at.get(n.id)! })), edges: g.edges };
}

const coord = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.max(-LIMIT, Math.min(LIMIT, Math.round(v))) : 0);

/** Validates a graph from the browser (or a stored one) and rebuilds it from known fields only. Null when it breaks a rule. */
export function cleanGraph(raw: unknown): FunnelGraph | null {
  const r = raw as { nodes?: unknown; edges?: unknown } | null;
  if (!r || !Array.isArray(r.nodes) || !Array.isArray(r.edges) || r.nodes.length > MAX_NODES || r.edges.length > MAX_EDGES) return null;
  const nodes: FunnelNode[] = [];
  const ids = new Set<string>();
  const pages = new Set<string>();
  for (const n of r.nodes as Record<string, unknown>[]) {
    const id = typeof n?.id === "string" ? n.id : "";
    if (!ID.test(id) || ids.has(id)) return null;
    ids.add(id);
    if (n.kind === "campaign") nodes.push({ id, kind: "campaign", x: coord(n.x), y: coord(n.y) });
    else if (n.kind === "page") {
      const pageId = typeof n.pageId === "string" ? n.pageId : "";
      const stepType = STEP_TYPES.find((t) => t === n.stepType);
      if (!pageId || pageId.length > 80 || pages.has(pageId) || !stepType) return null;
      pages.add(pageId);
      const variantOf = typeof n.variantOf === "string" && ID.test(n.variantOf) && n.variantOf !== id ? n.variantOf : undefined;
      nodes.push({ id, kind: "page", x: coord(n.x), y: coord(n.y), stepType, pageId, ...(variantOf ? { variantOf } : {}) });
    } else return null;
  }
  if (nodes.filter((n) => n.kind === "campaign").length !== 1) return null;
  // A variant points at a step that is still there (and is not itself a variant); otherwise it is an ordinary step
  const masters = new Set(nodes.filter((n) => n.kind === "page" && !n.variantOf).map((n) => n.id));
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.kind === "page" && n.variantOf && !masters.has(n.variantOf)) { const { variantOf: _gone, ...rest } = n; void _gone; nodes[i] = rest; }
  }
  let g: FunnelGraph = { nodes, edges: [] };
  for (const e of r.edges as Record<string, unknown>[]) {
    const id = typeof e?.id === "string" ? e.id : "";
    const from = typeof e?.from === "string" ? e.from : "";
    const to = typeof e?.to === "string" ? e.to : "";
    if (!ID.test(id) || g.edges.some((x) => x.id === id) || connectProblem(g, from, to)) return null;
    if (nodes.find((n) => n.id === from)?.kind === "page" && g.edges.some((x) => x.from === from)) return null;
    g = { nodes, edges: [...g.edges, { id, from, to }] };
  }
  return g;
}
