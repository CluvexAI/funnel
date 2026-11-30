import { describe, expect, it } from "vitest";
import {
  axisOf,
  dropCheck,
  gapRect,
  insertionIndex,
  isDescendantOf,
  moveIntoContainer,
  planDrop,
  rowDepthOf,
  validDropPositions,
  wrapInSection,
  type Rect,
} from "../dnd";
import {
  childrenOf,
  createRow,
  createSection,
  createElementNode,
  insertNode,
  updateNode,
  type AnyNode,
  type ContainerNode,
} from "../model";

const rect = (left: number, top: number, width: number, height: number): Rect => ({ left, top, width, height });

describe("insertion math (plan §5.5)", () => {
  const cols = [rect(0, 0, 100, 40), rect(110, 0, 100, 40), rect(220, 0, 100, 40)];

  it("picks the index from child midpoints", () => {
    expect(insertionIndex(cols, { x: 10, y: 10 }, "horizontal")).toBe(0);
    expect(insertionIndex(cols, { x: 105, y: 10 }, "horizontal")).toBe(1);
    expect(insertionIndex(cols, { x: 310, y: 10 }, "horizontal")).toBe(3);
  });

  it("keeps the previous index within the hysteresis band", () => {
    // Boundary between index 0 and 1 is child 0's midpoint (x=50).
    expect(insertionIndex(cols, { x: 46, y: 10 }, "horizontal", 1)).toBe(1);
    expect(insertionIndex(cols, { x: 30, y: 10 }, "horizontal", 1)).toBe(0);
  });

  it("draws the indicator line across the container", () => {
    const container = rect(0, 0, 320, 40);
    const line = gapRect(container, cols, 1, "horizontal");
    expect(line.height).toBeGreaterThan(10);
    expect(line.left + line.width / 2).toBeCloseTo(105, 1);
    const empty = gapRect(container, [], 0, "vertical");
    expect(empty.width).toBeGreaterThan(10);
  });

  it("knows container orientation", () => {
    expect(axisOf("row")).toBe("horizontal");
    expect(axisOf("column")).toBe("vertical");
    expect(axisOf("section")).toBe("vertical");
  });
});

/**
 * Section → Row1 → Column1 [headline, paragraph]
 *          → Row2 → Column2 [] Column3 [button]
 */
function fixture() {
  const section = createSection(1);
  const row1 = section.children[0] as ContainerNode;
  const col1 = row1.children[0] as ContainerNode;
  const headline = createElementNode("headline", { text: "H" });
  const paragraph = createElementNode("paragraph", { text: "P" });
  col1.children.push(headline, paragraph);

  const row2 = createRow(2);
  const col2 = row2.children[0] as ContainerNode;
  const col3 = row2.children[1] as ContainerNode;
  const button = createElementNode("button", { label: "Go" });
  col3.children.push(button);

  const tree = insertNode([section], section.id, 1, row2);
  return { tree, section, row1, row2, col1, col2, col3, headline, paragraph, button };
}

describe("drop rules (plan §5.2)", () => {
  it("sections drop at page level only", () => {
    const { tree, section, col1 } = fixture();
    expect(dropCheck(tree, "section", null).ok).toBe(true);
    expect(dropCheck(tree, "section", section).ok).toBe(false);
    expect(dropCheck(tree, "section", col1).ok).toBe(false);
  });

  it("rows drop in sections, and in columns up to nesting depth 2", () => {
    const { tree, section, col1 } = fixture();
    expect(dropCheck(tree, "row-2", section).ok).toBe(true);
    expect(dropCheck(tree, "row-2", col1).ok).toBe(true);
    expect(rowDepthOf(tree, col1.id)).toBe(1);

    const nested = createRow(1);
    const nestedCol = nested.children[0];
    const deepTree = insertNode(tree, col1.id, 0, nested);
    expect(rowDepthOf(deepTree, nestedCol.id)).toBe(2);
    expect(dropCheck(deepTree, "row-1", nestedCol).ok).toBe(false);
  });

  it("elements drop in columns; at root or section level they auto-wrap", () => {
    const { tree, section, col1 } = fixture();
    expect(dropCheck(tree, "headline", col1).ok).toBe(true);
    const rootCheck = dropCheck(tree, "headline", null);
    expect(rootCheck.ok && rootCheck.wrap === "section").toBe(true);
    const sectionCheck = dropCheck(tree, "headline", section);
    expect(sectionCheck.ok && sectionCheck.wrap === "section").toBe(true);
  });

  it("columns reorder inside their row only", () => {
    const { tree, row1, col1 } = fixture();
    expect(dropCheck(tree, "column", row1).ok).toBe(true);
    expect(dropCheck(tree, "column", col1).ok).toBe(false);
    expect(dropCheck(tree, "column", null).ok).toBe(false);
  });

  it("treats section width presets as page-level sections", () => {
    const { tree, col1, headline } = fixture();
    for (const width of ["full", "wide", "medium", "small"]) {
      expect(dropCheck(tree, `section-${width}`, null).ok).toBe(true);
      expect(dropCheck(tree, `section-${width}`, col1).ok).toBe(false);
    }
    const plan = planDrop(tree, "section-medium", headline.id, "after");
    expect(plan?.wrap).toBeNull();
    expect(plan?.parentId).toBeNull();
  });
});

describe("planDrop (plan §5.5 resolution)", () => {
  it("inserts before/after siblings and inside containers", () => {
    const { tree, col1, headline, paragraph } = fixture();
    expect(planDrop(tree, "button", headline.id, "after")).toMatchObject({ parentId: col1.id, index: 1, wrap: null });
    expect(planDrop(tree, "button", paragraph.id, "before")).toMatchObject({ parentId: col1.id, index: 1, wrap: null });
    expect(planDrop(tree, "button", col1.id, "inside", { insideIndex: 1 })).toMatchObject({ parentId: col1.id, index: 1 });
  });

  it("resolves section drops into the section's nearest column", () => {
    const { tree, section, col1 } = fixture();
    // Dropping an element anywhere on a section lands in its column — so moving
    // an element to another section of the same page always works.
    const plan = planDrop(tree, "button", section.id, "before");
    expect(plan?.wrap).toBeNull();
    expect(plan?.parentId).toBe(col1.id);
  });

  it("moves elements and rows into another section of the same page", () => {
    const { tree, headline, row1 } = fixture();
    const second = createSection(2);
    const tree2 = insertNode(tree, null, 1, second);
    const targetCol = childrenOf(childrenOf(second)[0])[0];

    // An element lands in the target section's nearest column…
    const elementSpot = moveIntoContainer(tree2, headline.id, second.id);
    expect(elementSpot?.parentId).toBe(targetCol.id);

    // …a row lands directly in the target section.
    const rowSpot = moveIntoContainer(tree2, row1.id, second.id);
    expect(rowSpot?.parentId).toBe(second.id);

    // Illegal moves are refused.
    expect(moveIntoContainer(tree2, second.id, second.id)).toBeNull();
    expect(moveIntoContainer(tree2, second.id, targetCol.id)).toBeNull(); // into its own subtree
    expect(moveIntoContainer(tree2, headline.id, "missing")).toBeNull();
  });

  it("refuses drops into the dragged subtree and onto hidden layers", () => {
    const { tree, col1, headline } = fixture();
    expect(planDrop(tree, "column", col1.id, "inside", { moveId: col1.id })).toBeNull();

    const hiddenTree = updateNode(tree, headline.id, (n) => ({ ...n, hiddenDevices: ["desktop"] }));
    expect(planDrop(hiddenTree, "button", headline.id, "after", { device: "desktop" })).toBeNull();
    expect(planDrop(hiddenTree, "button", headline.id, "after", { device: "mobile" })).not.toBeNull();
  });

  it("tracks ancestry", () => {
    const { tree, col1, headline } = fixture();
    expect(isDescendantOf(tree, col1.id, headline.id)).toBe(true);
    expect(isDescendantOf(tree, headline.id, col1.id)).toBe(false);
  });
});

describe("keyboard positions (plan §5.6)", () => {
  it("enumerates every valid spot for the payload", () => {
    const { tree, col1, col2, col3 } = fixture();
    const spots = validDropPositions(tree, "button");
    // exact column slots: col1 (2 children → 3), col2 (1), col3 (2)
    const exact = spots.filter((s) => !s.wrap);
    const counts = exact.reduce<Record<string, number>>((acc, s) => ({ ...acc, [String(s.parentId)]: (acc[String(s.parentId)] ?? 0) + 1 }), {});
    expect(exact).toHaveLength(6);
    expect(counts[col1.id]).toBe(3);
    expect(counts[col2.id]).toBe(1);
    expect(counts[col3.id]).toBe(2);
    // plus page-level auto-wrap slots
    const wrapped = spots.filter((s) => s.wrap === "section");
    expect(wrapped).toHaveLength(2);
    expect(wrapped.every((s) => s.parentId === null)).toBe(true);
  });

  it("offers page-level spots for sections", () => {
    const { tree } = fixture();
    const spots = validDropPositions(tree, "section");
    expect(spots.every((s) => s.parentId === null)).toBe(true);
    expect(spots.map((s) => s.index)).toEqual([0, 1]);
    expect(spots.every((s) => s.wrap === null)).toBe(true);
  });

  it("wraps an element in a fresh Section → Row → Column", () => {
    const headline = createElementNode("headline", { text: "Hi" });
    const section = wrapInSection(headline);
    expect(section.type).toBe("section");
    const row = childrenOf(section)[0];
    const column = childrenOf(row)[0];
    expect(childrenOf(column)[0].id).toBe(headline.id);
    const ids = new Set<string>();
    const collect = (nodes: AnyNode[]) => nodes.forEach((n) => (ids.add(n.id), collect(childrenOf(n))));
    collect([section]);
    expect(ids.size).toBe(4); // section + row + column + element, all fresh ids
  });
});
