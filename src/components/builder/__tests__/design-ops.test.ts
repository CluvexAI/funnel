// The AI Design Agent's operations: what is accepted from the model, and what each one does to the page.
import { describe, expect, it } from "vitest";
import { createFunnelDoc, isContainer, type FunnelDoc } from "../model";
import { applyOps, elementsOf, outlineOf, templateCatalogue, validateOps } from "../design-ops";
import { PREBUILT_SECTIONS } from "../prebuilt";

const KEY = PREBUILT_SECTIONS[0].templates[0].key;
const empty = (): { doc: FunnelDoc; pageId: string } => {
  const doc = createFunnelDoc("site", "Test", "navy-violet");
  return { doc: { ...doc, pages: doc.pages.map((p) => ({ ...p, tree: [] })) }, pageId: doc.startPageId };
};
const treeOf = (doc: FunnelDoc) => doc.pages.find((p) => p.id === doc.startPageId)!.tree;
const withTwo = () => {
  const { doc, pageId } = empty();
  return { doc: applyOps(doc, pageId, validateOps([{ op: "add", template: KEY }, { op: "add", template: KEY }])).doc, pageId };
};

describe("design agent operations", () => {
  it("drops unknown templates, markup props, unsafe links and unsafe CSS", () => {
    expect(validateOps([{ op: "add", template: "nope" }, { op: "publish" }, "x"])).toEqual([]);
    expect(validateOps([{ op: "edit", id: "a", set: { svg: "<svg/>", src: "https://x", url: "javascript:alert(1)" }, style: { background: "url(https://t)", position: "fixed" } }])).toEqual([]);
    expect(validateOps([{ op: "edit", id: "a", set: { text: "<img onerror=x>Hello", url: "#book" } }])).toEqual([{ op: "edit", id: "a", set: { text: "Hello", url: "#book" }, style: {} }]);
  });

  it("adds a section with its own words, then edits one element of it", () => {
    const { doc, pageId } = empty();
    const slot = elementsOf(PREBUILT_SECTIONS[0].templates[0].build()).findIndex((e) => typeof e.props.text === "string");
    const added = applyOps(doc, pageId, validateOps([{ op: "add", template: KEY, content: [{ i: slot, set: { text: "Fresh bread daily" } }] }]));
    const section = treeOf(added.doc)[0];
    expect(isContainer(section)).toBe(true);
    const element = elementsOf(section)[slot];
    expect(element.props.text).toBe("Fresh bread daily");
    const edited = applyOps(added.doc, pageId, [{ op: "edit", id: element.id, set: { text: "Baked today" }, style: { color: "#111111" } }]);
    const after = elementsOf(treeOf(edited.doc)[0])[slot];
    expect(after.props.text).toBe("Baked today");
    expect(after.styles.desktop?.color).toBe("#111111");
  });

  it("moves, duplicates and removes whole sections", () => {
    const { doc, pageId } = withTwo();
    const [a, b] = treeOf(doc).map((s) => s.id);
    expect(treeOf(applyOps(doc, pageId, [{ op: "move", id: a, to: 1 }]).doc).map((s) => s.id)).toEqual([b, a]);
    expect(treeOf(applyOps(doc, pageId, [{ op: "move", id: b, to: 0 }]).doc).map((s) => s.id)).toEqual([b, a]);
    expect(treeOf(applyOps(doc, pageId, [{ op: "duplicate", id: a }]).doc)).toHaveLength(3);
    expect(treeOf(applyOps(doc, pageId, [{ op: "remove", id: a }]).doc).map((s) => s.id)).toEqual([b]);
  });

  it("counts what it could not do and leaves the page alone", () => {
    const { doc, pageId } = withTwo();
    const out = applyOps(doc, pageId, [{ op: "remove", id: "gone" }, { op: "edit", id: treeOf(doc)[0].id, set: { text: "x" } }]);
    expect(out).toMatchObject({ done: [], skipped: 2 });
    expect(out.doc).toBe(doc);
  });

  it("describes the page and the library to the model", () => {
    const { doc } = withTwo();
    expect(outlineOf(treeOf(doc))).toHaveLength(2);
    expect(templateCatalogue()).toContain(`${KEY} [`);
  });
});
