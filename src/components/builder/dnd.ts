/**
 * Drag & drop core (plan §5): pure hit-testing / insertion math, schema drop
 * rules (§5.2) and keyboard drop-position enumeration (§5.6). All functions are
 * DOM-free and unit-tested; the editor binds them to pointer events.
 */
import { childrenOf, createColumn, createRow, createSection, findNode, isContainer, type AnyNode, type ContainerNode, type DeviceKey, type NodeHit } from "./model";

export type Axis = "horizontal" | "vertical";

/** What is being dragged: a new widget from the library, or an existing node. */
export type DragPayload = { kind: "new"; type: string } | { kind: "move"; id: string };

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Pointer {
  x: number;
  y: number;
}

export interface DropSpot {
  parentId: string | null;
  index: number;
}

export interface DropPlan extends DropSpot {
  /** When set, the payload is wrapped in a new Section → Row → Column at the spot. */
  wrap: "section" | null;
  label: string;
}

export type DropCheck = { ok: true; wrap?: "section" } | { ok: false; reason: string };

/** Rows lay children out horizontally; sections and columns stack them. */
export function axisOf(parentType: string): Axis {
  return parentType === "row" ? "horizontal" : "vertical";
}

function extent(rect: Rect, axis: Axis): { start: number; end: number; mid: number } {
  return axis === "horizontal"
    ? { start: rect.left, end: rect.left + rect.width, mid: rect.left + rect.width / 2 }
    : { start: rect.top, end: rect.top + rect.height, mid: rect.top + rect.height / 2 };
}

/**
 * Insertion index among children from a pointer position (midpoint rule).
 * `prevIndex` adds 8 px hysteresis (§5.5) so the indicator does not flicker.
 */
export function insertionIndex(
  childRects: Rect[],
  pointer: Pointer,
  axis: Axis,
  prevIndex?: number,
  hysteresis = 8,
): number {
  const p = axis === "horizontal" ? pointer.x : pointer.y;
  let index = childRects.length;
  for (let i = 0; i < childRects.length; i++) {
    if (p < extent(childRects[i], axis).mid) {
      index = i;
      break;
    }
  }
  if (prevIndex != null && prevIndex !== index) {
    // Keep the previous index while the pointer is within `hysteresis` of the
    // boundary between the two territories (child midpoints).
    const boundaryIndex = Math.min(prevIndex, index);
    const boundary = boundaryIndex < childRects.length ? extent(childRects[boundaryIndex], axis).mid : p;
    if (Math.abs(p - boundary) <= hysteresis) return prevIndex;
  }
  return index;
}

/** Client-space rectangle for the insertion indicator at `index` inside `container`. */
export function gapRect(container: Rect, childRects: Rect[], index: number, axis: Axis): Rect {
  const band = 3;
  if (!childRects.length) {
    return axis === "horizontal"
      ? { left: container.left + container.width / 2 - band / 2, top: container.top + 6, width: band, height: Math.max(12, container.height - 12) }
      : { left: container.left + 6, top: container.top + container.height / 2 - band / 2, width: Math.max(12, container.width - 12), height: band };
  }
  const first = extent(childRects[0], axis);
  const last = extent(childRects[childRects.length - 1], axis);
  const at = (value: number): Rect =>
    axis === "horizontal"
      ? { left: value - band / 2, top: container.top + 4, width: band, height: Math.max(12, container.height - 8) }
      : { left: container.left + 4, top: value - band / 2, width: Math.max(12, container.width - 8), height: band };

  if (index <= 0) return at(first.start);
  if (index >= childRects.length) return at(last.end);
  const before = extent(childRects[index - 1], axis).end;
  const after = extent(childRects[index], axis).start;
  return at((before + after) / 2);
}

// ─── Tree helpers ─────────────────────────────────────────────────────────────

export function isDescendantOf(tree: AnyNode[], ancestorId: string, id: string): boolean {
  const hit = findNode(tree, ancestorId);
  if (!hit) return false;
  const walk = (nodes: AnyNode[]): boolean =>
    nodes.some((n) => n.id === id || (childrenOf(n).length > 0 && walk(childrenOf(n))));
  return walk([hit.node]);
}

/** How many row-ancestors a node has (nested row depth limit = 2, §5.2). */
export function rowDepthOf(tree: AnyNode[], id: string): number {
  let depth = 0;
  let currentId = id;
  for (let i = 0; i < 12; i++) {
    const hit = findNode(tree, currentId);
    if (!hit?.parent) break;
    if (hit.parent.type === "row") depth += 1;
    currentId = hit.parent.id;
  }
  return depth;
}

function rootIndexOf(tree: AnyNode[], id: string): number {
  return tree.findIndex((n) => n.id === id);
}

function kindOf(payloadType: string): "section" | "row" | "column" | "element" {
  if (payloadType === "section" || /^section-/.test(payloadType) || /^prebuilt:/.test(payloadType)) return "section";
  if (payloadType === "column") return "column";
  if (payloadType === "row" || /^row-\d$/.test(payloadType)) return "row";
  return "element";
}

// ─── Drop rules (plan §5.2) ───────────────────────────────────────────────────

export function dropCheck(tree: AnyNode[], payloadType: string, parent: AnyNode | null): DropCheck {
  const kind = kindOf(payloadType);
  switch (kind) {
    case "section":
      return parent === null ? { ok: true } : { ok: false, reason: "Sections can only drop at the page level." };
    case "column":
      return parent && parent.type === "row" ? { ok: true } : { ok: false, reason: "Columns can only be reordered inside their row." };
    case "row":
      if (!parent) return { ok: true, wrap: "section" };
      if (parent.type === "section") return { ok: true };
      if (parent.type === "column") {
        return rowDepthOf(tree, parent.id) < 2
          ? { ok: true }
          : { ok: false, reason: "Rows can nest up to 2 levels deep." };
      }
      return { ok: false, reason: "Rows drop inside sections." };
    case "element":
    default:
      if (!parent) return { ok: true, wrap: "section" };
      if (parent.type === "column") return { ok: true };
      if (parent.type === "section") return { ok: true, wrap: "section" };
      return { ok: false, reason: "Elements drop inside columns — try a column of a row." };
  }
}

/** Deepest container under `fromId` (inclusive) that accepts the payload directly. */
export function deepAcceptingContainer(tree: AnyNode[], payloadType: string, fromId: string): AnyNode | null {
  const start = findNode(tree, fromId)?.node ?? null;
  if (!start) return null;
  const queue: AnyNode[] = [start];
  while (queue.length) {
    const node = queue.shift()!;
    const check = dropCheck(tree, payloadType, node);
    if (check.ok && !check.wrap && isContainer(node)) return node;
    queue.push(...childrenOf(node));
  }
  return null;
}

/**
 * Resolve a "move to section" for `nodeId`: the target section itself (rows) or
 * its nearest accepting container (elements land in a column). Null when the
 * move is illegal (into itself/its own subtree, or nothing accepts it).
 */
export function moveIntoContainer(
  tree: AnyNode[],
  nodeId: string,
  targetId: string,
): { parentId: string; index: number } | null {
  const moved = findNode(tree, nodeId)?.node;
  const target = findNode(tree, targetId)?.node;
  if (!moved || !target || moved.id === target.id) return null;
  if (isDescendantOf(tree, nodeId, target.id)) return null;

  const direct = dropCheck(tree, moved.type, target);
  if (direct.ok && !direct.wrap && isContainer(target)) {
    return { parentId: target.id, index: childrenOf(target).length };
  }
  const deep = deepAcceptingContainer(tree, moved.type, target.id);
  return deep ? { parentId: deep.id, index: childrenOf(deep).length } : null;
}

/**
 * Resolve a drop over `hoveredId` into a concrete spot (§5.5 deepest-container +
 * walk-up rule). Elements dropped anywhere on a section land in its nearest
 * column — so dragging an element to another section of the same page works.
 */
export function planDrop(
  tree: AnyNode[],
  payloadType: string,
  hoveredId: string,
  side: "before" | "after" | "inside",
  options: { moveId?: string; device?: DeviceKey; insideIndex?: number } = {},
): DropPlan | null {
  const hit = findNode(tree, hoveredId);
  if (!hit) return null;
  const hovered = hit.node;
  if (options.moveId && (options.moveId === hoveredId || isDescendantOf(tree, options.moveId, hoveredId))) return null;
  if (options.device && hovered.hiddenDevices?.includes(options.device)) return null;

  const name = hovered.name || hovered.type;

  if (side === "inside" && isContainer(hovered)) {
    const check = dropCheck(tree, payloadType, hovered);
    if (check.ok && !check.wrap) {
      const index = Math.min(options.insideIndex ?? childrenOf(hovered).length, childrenOf(hovered).length);
      return { parentId: hovered.id, index, wrap: null, label: `inside ${name}` };
    }
    // A container that cannot take the payload itself (e.g. a section receiving
    // an element) hands it to its nearest accepting container.
    const deep = deepAcceptingContainer(tree, payloadType, hovered.id);
    if (deep) {
      return { parentId: deep.id, index: childrenOf(deep).length, wrap: null, label: `into ${deep.name}` };
    }
  }

  let childId = hoveredId;
  let cursor: NodeHit | null = hit;
  while (cursor) {
    const parent = cursor.parent;
    const check = dropCheck(tree, payloadType, parent);
    if (check.ok) {
      if (check.wrap === "section") {
        // Prefer landing inside the target section over auto-wrapping a new one
        // (cross-section moves must land where the user dropped).
        const deep = deepAcceptingContainer(tree, payloadType, childId);
        if (deep) {
          return { parentId: deep.id, index: childrenOf(deep).length, wrap: null, label: `into ${deep.name}` };
        }
        const index = parent
          ? Math.max(0, rootIndexOf(tree, parent.id) + (side === "after" ? 1 : 0))
          : Math.max(0, (cursor.index ?? 0) + (side === "after" ? 1 : 0));
        return { parentId: null, index, wrap: "section", label: `new section ${side} ${name}` };
      }
      const siblings: AnyNode[] = parent ? childrenOf(parent) : tree;
      const index = siblings.findIndex((n) => n.id === childId);
      return {
        parentId: parent ? parent.id : null,
        index: Math.max(0, side === "after" ? index + 1 : index),
        wrap: null,
        label: `${side} ${name}`,
      };
    }
    if (!parent) break;
    childId = parent.id;
    cursor = findNode(tree, childId);
  }
  return null;
}

/** A keyboard-drop spot (§5.6); `wrap` marks auto-wrap placements at page level. */
export interface KbdSpot extends DropSpot {
  wrap: "section" | null;
}

/** Every valid spot for the payload — the keyboard DnD cursor walks this list (§5.6). */
export function validDropPositions(tree: AnyNode[], payloadType: string, moveId?: string): KbdSpot[] {
  const spots: KbdSpot[] = [];
  const rootCheck = dropCheck(tree, payloadType, null);
  if (rootCheck.ok) {
    for (let i = 0; i <= tree.length; i++) {
      spots.push({ parentId: null, index: i, wrap: rootCheck.wrap === "section" ? "section" : null });
    }
  }
  const visitContainer = (container: AnyNode): void => {
    const kids = childrenOf(container);
    const check = dropCheck(tree, payloadType, container);
    if (check.ok && !check.wrap) {
      for (let i = 0; i <= kids.length; i++) spots.push({ parentId: container.id, index: i, wrap: null });
    }
    for (const kid of kids) {
      if (isContainer(kid) && !(moveId && isDescendantOf(tree, moveId, kid.id))) visitContainer(kid);
    }
  };
  for (const node of tree) {
    if (isContainer(node) && !(moveId && isDescendantOf(tree, moveId, node.id))) visitContainer(node);
  }
  return spots;
}

/** Wrap a payload node in a fresh Section → Row(1) → Column (plan §5.2 auto-wrap). */
export function wrapInSection(node: AnyNode): ContainerNode {
  const section = createSection(1);
  const row = section.children[0] as ContainerNode;
  const column = row.children[0] as ContainerNode;
  column.children = [node];
  return section;
}

export function makeRowPayload(columns: number): ContainerNode {
  return createRow(Math.max(1, Math.min(6, columns)));
}

export function makeColumnPayload(width = 100): ContainerNode {
  return createColumn(width);
}
