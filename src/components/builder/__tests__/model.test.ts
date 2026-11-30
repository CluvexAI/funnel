import { describe, expect, it } from "vitest";
import {
  addPage,
  canAccept,
  childrenOf,
  createFunnelDoc,
  createElementNode,
  createRow,
  createSection,
  duplicateNode,
  duplicatePage,
  effectiveStyle,
  findNode,
  insertNode,
  isOverridden,
  isValidSlug,
  migrateDoc,
  moveNode,
  movePage,
  patchNode,
  propsOf,
  removeNode,
  removePage,
  seedPage,
  setStartPage,
  uniqueSlug,
  updateNode,
  withStylePatch,
  type AnyNode,
  type ContainerNode,
} from "../model";
import { baseStyleFor, containerQuery, elementPositionOf, elementPositionPatch, cssBlock, nodeCss, stepSizeValue } from "../styles";

function treeWithElement() {
  const section = createSection(1);
  const row = section.children[0] as ContainerNode;
  const column = row.children[0] as ContainerNode;
  const headline = createElementNode("headline", { text: "Hello" });
  column.children.push(headline);
  return { section, row, column, headline };
}

describe("document operations (plan §14)", () => {
  it("inserts nodes at root and inside containers with index placement", () => {
    const { section, column, headline } = treeWithElement();
    let tree: AnyNode[] = [section];
    const second = createSection(1);
    tree = insertNode(tree, null, 1, second);
    expect(tree.map((n) => n.id)).toEqual([section.id, second.id]);

    tree = insertNode(tree, column.id, 0, createElementNode("paragraph", { text: "intro" }));
    const kids = childrenOf(findNode(tree, column.id)!.node);
    expect(kids[0].type).toBe("paragraph");
    expect(kids[1].id).toBe(headline.id);
  });

  it("moves nodes across containers and adjusts in-parent indices", () => {
    const { section, column, headline } = treeWithElement();
    const paragraph = createElementNode("paragraph", { text: "p" });
    let tree: AnyNode[] = [section];
    tree = insertNode(tree, column.id, 1, paragraph);

    // move headline after paragraph inside the same column
    tree = moveNode(tree, headline.id, column.id, 2);
    const ids = childrenOf(findNode(tree, column.id)!.node).map((n) => n.id);
    expect(ids).toEqual([paragraph.id, headline.id]);

    // move paragraph to a new section
    const other = createSection(1);
    const otherCol = childrenOf(childrenOf(other)[0])[0];
    tree = insertNode(tree, null, 1, other);
    tree = moveNode(tree, paragraph.id, otherCol.id, 0);
    expect(childrenOf(findNode(tree, otherCol.id)!.node)[0].id).toBe(paragraph.id);
    expect(childrenOf(findNode(tree, column.id)!.node).map((n) => n.id)).toEqual([headline.id]);
  });

  it("duplicates a subtree with fresh ids", () => {
    const { section, headline } = treeWithElement();
    const tree = duplicateNode([section], headline.id);
    const columnId = childrenOf(childrenOf(section)[0])[0].id;
    const kids = childrenOf(findNode(tree, columnId)!.node);
    expect(kids).toHaveLength(2);
    expect(propsOf(kids[0]).text).toBe("Hello");
    expect(kids[1].id).not.toBe(headline.id);
  });

  it("removes and patches nodes", () => {
    const { section, headline } = treeWithElement();
    let tree = patchNode([section], headline.id, { props: { text: "Changed" } });
    expect(propsOf(findNode(tree, headline.id)!.node).text).toBe("Changed");
    tree = removeNode(tree, headline.id);
    expect(findNode(tree, headline.id)).toBeNull();
  });

  it("updates via updater function", () => {
    const { section, headline } = treeWithElement();
    const tree = updateNode([section], headline.id, (n) => ({ ...n, name: "H1" }));
    expect(findNode(tree, headline.id)!.node.name).toBe("H1");
  });

  it("enforces the section → row → column → element grammar", () => {
    const { section, column, headline } = treeWithElement();
    expect(canAccept(section, createRow(1))).toBe(true);
    expect(canAccept(section, headline)).toBe(false);
    expect(canAccept(column, headline)).toBe(true);
    expect(canAccept(null, section)).toBe(true);
    expect(canAccept(null, headline)).toBe(false);
    expect(canAccept(column, createRow(1))).toBe(false);
  });
});

describe("style engine (plan §7.2)", () => {
  it("compiles desktop styles and per-breakpoint overrides into container queries", () => {
    const { headline } = treeWithElement();
    headline.styles = {
      desktop: { fontSize: "32px", color: "#fff" },
      tablet: { fontSize: "26px" },
    };
    const css = nodeCss(headline);
    expect(css).toContain(`.b-${headline.id}{`);
    expect(css).toContain("font-size: 32px");
    expect(css).toContain(containerQuery("tablet")!);
    expect(css).toContain("font-size: 26px");
  });

  it("stacks columns on mobile and hides nodes per device", () => {
    const row = createRow(2);
    const column = row.children[0];
    column.hiddenDevices = ["mobile"];
    const css = nodeCss(column);
    expect(css).toContain(containerQuery("mobile")!);
    expect(css).toContain("flex-basis: 100%");
    expect(css).toContain("display:none!important;");
  });

  it("keeps per-device overrides isolated — mobile never leaks to desktop/tablet", () => {
    let node: AnyNode = createElementNode("headline", { text: "Hi" });
    node = withStylePatch(node, "desktop", { fontSize: "24px" });
    node = withStylePatch(node, "mobile", { fontSize: "12px" });
    const css = nodeCss(node);

    // The base rule (everything outside container queries) is desktop-only…
    const baseRule = css.split("@container")[0];
    expect(baseRule).toContain("font-size: 24px");
    expect(baseRule).not.toContain("font-size: 12px");
    // …and the mobile value lives only inside the mobile container query.
    expect(css).toContain(`${containerQuery("mobile")}{.b-${node.id}{font-size: 12px;}}`);

    // Editing one device never touches the others' effective styles.
    expect(effectiveStyle(node, "desktop").fontSize).toBe("24px");
    expect(effectiveStyle(node, "tablet").fontSize).toBe("24px");
    expect(effectiveStyle(node, "mobile").fontSize).toBe("12px");
    expect(isOverridden(node, "desktop", "fontSize")).toBe(true);
    expect(isOverridden(node, "tablet", "fontSize")).toBe(false);
    expect(isOverridden(node, "mobile", "fontSize")).toBe(true);
  });

  it("fits multi-column rows exactly so columns never wrap", () => {
    for (const n of [1, 2, 3, 4, 5, 6]) {
      const row = createRow(n);
      const total = childrenOf(row).reduce((sum, c) => sum + ((c as ContainerNode).width ?? 0), 0);
      expect(total, `${n} columns`).toBeCloseTo(100, 5);
    }
    // Each column's basis subtracts its own 16px horizontal margins.
    const col = childrenOf(createRow(2))[0] as ContainerNode;
    const base = baseStyleFor(col);
    expect(base.flexBasis).toBe("calc(50% - 16px)");
    expect(base.maxWidth).toBe("calc(50% - 16px)");
    expect(base.margin).toBe("4px 8px");
  });

  it("creates sections with Full/Wide/Medium/Small content widths", () => {
    const full = createSection(1);
    expect(full.name).toContain("Full Width");
    expect((childrenOf(full)[0] as ContainerNode).styles.desktop?.maxWidth).toBeUndefined();

    const medium = createSection(2, "medium");
    expect(medium.name).toContain("Medium");
    const row = childrenOf(medium)[0] as ContainerNode;
    expect(row.styles.desktop?.maxWidth).toBe("860px");
    expect(row.styles.desktop?.marginLeft).toBe("auto");
    expect(row.styles.desktop?.marginRight).toBe("auto");
    expect(childrenOf(row)).toHaveLength(2);
  });

  it("gives layout containers default padding and margin so empty drops stay visible", () => {
    const section = createSection(1);
    const row = section.children[0] as ContainerNode;
    const column = row.children[0] as ContainerNode;
    for (const node of [section, row, column]) {
      const base = baseStyleFor(node);
      expect(base.padding, `${node.type} padding`).toBeTruthy();
      expect(base.margin, `${node.type} margin`).toBeTruthy();
      expect(base.boxSizing).toBe("border-box");
    }
    // The compiled rule must carry the spacing into the DOM.
    expect(nodeCss(section)).toContain("padding: 28px 20px");
    expect(nodeCss(row)).toContain("margin: 8px 0");
  });

  it("emits clean declarations", () => {
    expect(cssBlock(".x", { fontSize: "12px", lineHeight: "1.5", empty: "" })).toBe(".x{font-size: 12px; line-height: 1.5;}");
  });

  it("applies device style inheritance (desktop-first)", () => {
    const { headline } = treeWithElement();
    headline.styles = { desktop: { fontSize: "32px", color: "#fff" }, mobile: { fontSize: "22px" } };
    expect(effectiveStyle(headline, "desktop").fontSize).toBe("32px");
    expect(effectiveStyle(headline, "tablet").fontSize).toBe("32px");
    expect(effectiveStyle(headline, "mobile").fontSize).toBe("22px");
    expect(effectiveStyle(headline, "mobile").color).toBe("#fff");
  });

  it("tracks per-device overrides and clears empty values", () => {
    const { headline } = treeWithElement();
    const styled = withStylePatch(headline, "mobile", { fontSize: "22px" });
    expect(isOverridden(styled, "mobile", "fontSize")).toBe(true);
    expect(isOverridden(styled, "desktop", "fontSize")).toBe(false);
    const cleared = withStylePatch(styled, "mobile", { fontSize: "" });
    expect(isOverridden(cleared, "mobile", "fontSize")).toBe(false);
  });

  it("emits text alignment overrides", () => {
    const { headline } = treeWithElement();
    const centered = withStylePatch(headline, "desktop", { textAlign: "center" });
    expect(nodeCss(centered)).toContain("text-align: center;");
    const right = withStylePatch(headline, "desktop", { textAlign: "right" });
    expect(nodeCss(right)).toContain("text-align: right;");
    const cleared = withStylePatch(centered, "desktop", { textAlign: "" });
    expect(nodeCss(cleared)).not.toContain("text-align:");
  });

  it("steps font sizes up and down without losing the unit", () => {
    expect(stepSizeValue("16px", 1)).toBe("17px");
    expect(stepSizeValue("16px", -1)).toBe("15px");
    expect(stepSizeValue("1.5rem", 1)).toBe("1.6rem");
    expect(stepSizeValue("1.2rem", -1)).toBe("1.1rem");
    expect(stepSizeValue("2em", -1)).toBe("1.9em");
    // never below the floor
    expect(stepSizeValue("1px", -1)).toBe("1px");
    expect(stepSizeValue("0.1rem", -1)).toBe("0.1rem");
    // empty or non-numeric values (clamp(...)) fall back to 16px
    expect(stepSizeValue("", 1)).toBe("17px");
    expect(stepSizeValue("clamp(1.9rem, 4vw, 3rem)", -1)).toBe("15px");
  });

  it("positions elements left, center, right and justify", () => {
    expect(elementPositionOf({})).toBe("left");
    expect(elementPositionOf({ marginLeft: "auto", marginRight: "auto" })).toBe("center");
    expect(elementPositionOf({ marginLeft: "auto" })).toBe("right");
    expect(elementPositionOf({ width: "100%" })).toBe("justify");

    // auto margins place a shrink-to-fit element; justify stretches it
    expect(elementPositionPatch("center")).toEqual({ marginLeft: "auto", marginRight: "auto" });
    expect(elementPositionPatch("right")).toEqual({ marginLeft: "auto", marginRight: "0" });
    expect(elementPositionPatch("left")).toEqual({ marginLeft: "0", marginRight: "auto" });
    expect(elementPositionPatch("justify")).toEqual({ width: "100%", marginLeft: "auto", marginRight: "auto" });
    // stretched elements shrink to fit when positioned; explicit widths stay
    expect(elementPositionPatch("center", "100%")).toEqual({ marginLeft: "auto", marginRight: "auto", width: "fit-content" });
    expect(elementPositionPatch("center", "300px")).toEqual({ marginLeft: "auto", marginRight: "auto" });
  });
});

describe("pages & funnel (plan §5.7)", () => {
  const doc = createFunnelDoc("lm9", "Test funnel", "plum-pink");

  it("seeds an Opt-in page and a system Thank-you page", () => {
    expect(doc.pages.map((p) => p.pageType)).toEqual(["optin", "thankyou"]);
    expect(doc.pages[1].isSystem).toBe(true);
    expect(doc.startPageId).toBe(doc.pages[0].id);
  });

  it("adds, duplicates and reorders pages", () => {
    let next = addPage(doc, seedPage("content", "Extra"));
    expect(next.pages).toHaveLength(3);
    next = duplicatePage(next, next.pages[0].id);
    expect(next.pages).toHaveLength(4);
    expect(next.pages[1].name).toBe("Opt-in copy");
    next = movePage(next, next.pages[3].id, -2);
    expect(next.pages.map((p) => p.name)).toEqual(["Opt-in", "Extra", "Opt-in copy", "Thank you!"]);
  });

  it("keeps unique slugs", () => {
    const next = addPage(doc, { ...seedPage("content", "S"), slug: "opt-in" });
    expect(next.pages.map((p) => p.slug)).toContain("opt-in-2");
    expect(isValidSlug("opt-in-2")).toBe(true);
    expect(isValidSlug("Bad Slug!")).toBe(false);
    expect(uniqueSlug(doc.pages, "Opt In Page")).toBe("opt-in-page");
  });

  it("refuses to delete the start page or the only Thank-you page", () => {
    expect(removePage(doc, doc.startPageId)).toBe(doc);
    expect(removePage(doc, doc.pages[1].id)).toBe(doc);
    const withExtra = addPage(doc, seedPage("content", "Extra"));
    const removed = removePage(withExtra, withExtra.pages[2].id);
    expect(removed.pages).toHaveLength(2);
  });

  it("moves the start page pointer", () => {
    const next = setStartPage(doc, doc.pages[1].id);
    expect(next.startPageId).toBe(doc.pages[1].id);
  });
});

describe("migration (plan §7.2)", () => {
  it("fills defaults and repairs slugs from legacy payloads", () => {
    const migrated = migrateDoc({
      pages: [{ id: "p1", name: "Home", slug: "Home Page!", pageType: "optin", tree: [] }],
      startPageId: "missing",
    });
    expect(migrated).not.toBeNull();
    expect(migrated!.schemaVersion).toBe(1);
    expect(migrated!.pages[0].slug).toBe("home-page");
    expect(migrated!.startPageId).toBe("p1");
    expect(migrated!.global.accent).toBeTruthy();
  });

  it("rejects payloads without pages", () => {
    expect(migrateDoc(null)).toBeNull();
    expect(migrateDoc({ pages: [] })).toBeNull();
  });
});
