// The sequence canvas's layout and link rules: pure, so they can be tested without a browser.
import type { Step } from "@/lib/outreach/model";

export const NODE_W = 210;
export const NODE_H = 78;
const GAP_X = 70, GAP_Y = 52;

/** Where a step goes, with the implicit "next in the list" made explicit. */
export function normalize(steps: Step[]): Step[] {
  const after = (i: number) => steps[i + 1]?.id ?? "end";
  return steps.map((s, i) => (s.type === "condition" ? { ...s, yes: s.yes ?? after(i), no: s.no ?? after(i) } : s.type === "goal" ? s : { ...s, next: s.next ?? after(i) }));
}

export const edgesOf = (s: Step): { to: string; kind: "next" | "yes" | "no" }[] =>
  s.type === "condition" ? [{ to: s.yes ?? "end", kind: "yes" }, { to: s.no ?? "end", kind: "no" }] : s.type === "goal" ? [] : [{ to: s.next ?? "end", kind: "next" }];

/** A tidy starting layout: columns by distance from the first step, rows within a column. Unreached steps go in a last column. */
export function autoLayout(steps: Step[]): Record<string, { x: number; y: number }> {
  const depth = new Map<string, number>();
  const queue: string[] = steps[0] ? [steps[0].id] : [];
  if (steps[0]) depth.set(steps[0].id, 0);
  while (queue.length) {
    const id = queue.shift()!;
    const s = steps.find((x) => x.id === id);
    for (const e of s ? edgesOf(s) : []) if (e.to !== "end" && !depth.has(e.to) && steps.some((x) => x.id === e.to)) { depth.set(e.to, (depth.get(id) ?? 0) + 1); queue.push(e.to); }
  }
  const last = Math.max(0, ...depth.values()) + 1;
  const rows = new Map<number, number>();
  const out: Record<string, { x: number; y: number }> = {};
  for (const s of steps) {
    const d = depth.get(s.id) ?? last;
    const r = rows.get(d) ?? 0;
    rows.set(d, r + 1);
    out[s.id] = { x: 20 + d * (NODE_W + GAP_X), y: 20 + r * (NODE_H + GAP_Y) };
  }
  return out;
}

// ── The vertical flow (Snov-style): Start on top, steps below, a condition splits into No (left) and Yes (right) ──────────────────

export const FLOW = { cardW: 230, cardH: 64, colW: 270, rowH: 132, top: 150, pad: 40 };
export type Slot = { from: string; kind: "next" | "yes" | "no" };
export interface FlowLayout {
  /** x = centre of the card, y = top of the card. */
  pos: Record<string, { x: number; y: number }>;
  width: number;
  height: number;
  /** Where the Start card sits (above the first step). */
  startX: number;
  /** Outputs that lead nowhere yet: the "+" buttons go here. */
  openEnds: Slot[];
}

const kidsOf = (s: Step): (string | undefined)[] => (s.type === "condition" ? [s.no, s.yes] : s.type === "goal" ? [] : [s.next]);

export function treeLayout(steps: Step[]): FlowLayout {
  const byId = new Map(steps.map((s) => [s.id, s]));
  const placed = new Set<string>();
  interface Node { id: string; depth: number; kids: Node[]; cx: number }
  const build = (id: string, depth: number): Node => {
    placed.add(id);
    const n: Node = { id, depth, kids: [], cx: 0 };
    for (const k of kidsOf(byId.get(id)!)) if (k && k !== "end" && byId.has(k) && !placed.has(k)) n.kids.push(build(k, depth + 1));
    return n;
  };
  const roots: Node[] = [];
  if (steps[0]) roots.push(build(steps[0].id, 0));
  for (const s of steps) if (!placed.has(s.id)) roots.push(build(s.id, 0)); // steps nothing leads to get their own column
  let cursor = 0, maxDepth = 0;
  const assign = (n: Node): void => {
    maxDepth = Math.max(maxDepth, n.depth);
    if (!n.kids.length) { n.cx = cursor + 0.5; cursor += 1; return; }
    n.kids.forEach(assign);
    n.cx = (n.kids[0].cx + n.kids[n.kids.length - 1].cx) / 2;
  };
  roots.forEach(assign);
  const pos: FlowLayout["pos"] = {};
  const walk = (n: Node) => { pos[n.id] = { x: FLOW.pad + n.cx * FLOW.colW, y: FLOW.top + n.depth * FLOW.rowH }; n.kids.forEach(walk); };
  roots.forEach(walk);
  const openEnds: Slot[] = [];
  for (const s of steps) {
    if (s.type === "goal") continue;
    for (const e of edgesOf(s)) if (e.to === "end" || !byId.has(e.to)) openEnds.push({ from: s.id, kind: e.kind });
  }
  const first = steps[0] ? pos[steps[0].id] : undefined;
  return {
    pos, openEnds,
    width: Math.max(560, FLOW.pad * 2 + Math.max(1, cursor) * FLOW.colW),
    height: FLOW.top + (steps.length ? maxDepth + 1 : 0) * FLOW.rowH + 120,
    startX: first ? first.x : FLOW.pad + FLOW.colW / 2,
  };
}

/** Put a new step at an open end (the chosen one, else the first). Without any step yet it simply becomes the first. */
export function addStepAt(steps: Step[], slot: Slot | null, made: Step): Step[] {
  if (!steps.length) return [made];
  const open = treeLayout(steps).openEnds;
  const at = slot && open.some((o) => o.from === slot.from && o.kind === slot.kind) ? slot : open[0];
  if (!at) return [...steps, made]; // every path already ends in a goal: the new step starts a separate branch
  return [...steps.map((s) => (s.id === at.from ? { ...s, [at.kind]: made.id } : s)), made];
}

/** Take a step out and join what led to it to what followed it (a condition passes its Yes branch on), so nothing downstream is stranded. */
export function removeStepKeepFlow(steps: Step[], id: string): Step[] {
  const gone = steps.find((s) => s.id === id);
  if (!gone) return steps;
  const onward = gone.type === "condition" ? gone.yes ?? "end" : gone.type === "goal" ? "end" : gone.next ?? "end";
  const re = (v?: string) => (v === id ? onward : v);
  const rest = steps.filter((s) => s.id !== id).map((s) => ({ ...s, next: re(s.next), yes: re(s.yes), no: re(s.no) }));
  // The first step is where everyone starts: if it went, whatever followed becomes the first.
  if (steps[0]?.id === id && onward !== "end") {
    const i = rest.findIndex((s) => s.id === onward);
    if (i > 0) rest.unshift(...rest.splice(i, 1));
  }
  return rest;
}

/** The next free step id (s1, s2, ...). */
export const nextStepId = (steps: Step[]): string => `s${Math.max(0, ...steps.map((s) => Number(s.id.replace(/\D/g, "")) || 0)) + 1}`;
