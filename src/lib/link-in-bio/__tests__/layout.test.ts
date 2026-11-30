import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "bio-layout-"));
process.env.LINK_IN_BIO_STORE_PATH = path.join(dir, "bio.json");
process.env.LINK_IN_BIO_HOSTS_PATH = path.join(dir, "hosts.json");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const store = await import("../store");
const { MAX_BLOCKS, MAX_SECTION_WIDTH, MIN_SECTION_WIDTH, cleanSectionWidth, clampColumns, countBlocks, flattenBlocks, nominalWidth, visibleBlocks } = await import("../shared");
const { TEMPLATES, contrast, mix } = await import("../templates");
type Block = import("../shared").BioBlock;

const link = (title: string, extra: object = {}) => ({ type: "link", title, url: "https://example.com", ...extra });
const ok = (input: unknown, existing: Block[] = []) => {
  const r = store.sanitizeBlocks(input, existing);
  if (!r.ok) throw new Error(r.error);
  return r.blocks;
};

describe("rows", () => {
  it("keep 1 to 6 columns, with exactly one list of content per column", () => {
    const [row] = ok([{ type: "row", columns: 3, cells: [[link("A")], [link("B"), { type: "text", text: "hi" }], []] }]);
    expect(row).toMatchObject({ type: "row", columns: 3, enabled: true });
    expect(row.type === "row" && row.cells.map((c) => c.length)).toEqual([1, 2, 0]);
  });

  it("clamp the column count, and fit the columns to it", () => {
    expect([0, -3, "x", 99, 2.7].map(clampColumns)).toEqual([1, 1, 1, 6, 2]);
    const [wide] = ok([{ type: "row", columns: 99, cells: [[link("A")]] }]);
    expect(wide.type === "row" && wide.columns).toBe(6);
    expect(wide.type === "row" && wide.cells).toHaveLength(6);
    const [narrow] = ok([{ type: "row", columns: 1, cells: [[link("A")], [link("dropped")]] }]);
    expect(narrow.type === "row" && narrow.cells).toHaveLength(1);
  });

  it("only hold content: a row, section or unknown block in a column is refused", () => {
    for (const bad of [{ type: "row", columns: 1, cells: [[{ type: "row", columns: 1, cells: [] }]] }, { type: "row", columns: 1, cells: [[{ type: "section", children: [] }]] }, { type: "row", columns: 1, cells: [[{ type: "script" }]] }]) {
      expect(store.sanitizeBlocks([bad]).ok, JSON.stringify(bad)).toBe(false);
    }
  });

  it("re-validate what is inside: a bad link in a column stops the save with its own message", () => {
    const r = store.sanitizeBlocks([{ type: "row", columns: 2, cells: [[link("Fine")], [{ type: "link", title: "Evil", url: "javascript:alert(1)" }]]}]);
    expect(!r.ok && r.error).toContain("Evil");
  });
});

describe("sections", () => {
  it("hold content and rows, with an optional title", () => {
    const [s] = ok([{ type: "section", title: "  Find us  ", children: [link("Maps"), { type: "row", columns: 2, cells: [[link("A")], [link("B")]] }] }]);
    expect(s).toMatchObject({ type: "section", title: "Find us" });
    expect(s.type === "section" && s.children.map((c) => c.type)).toEqual(["link", "row"]);
    expect(ok([{ type: "section" }])[0]).toMatchObject({ type: "section", title: "", children: [] });
  });

  it("cannot hold another section", () => {
    expect(store.sanitizeBlocks([{ type: "section", children: [{ type: "section", children: [] }] }]).ok).toBe(false);
  });
});

describe("section width", () => {
  it("is the page column unless set to full width or a believable pixel width", () => {
    expect(cleanSectionWidth(undefined)).toBe("column");
    expect(cleanSectionWidth("column")).toBe("column");
    expect(cleanSectionWidth("full")).toBe("full");
    for (const w of [850, 1000, 1200]) expect(cleanSectionWidth(w)).toBe(w);
    expect(cleanSectionWidth("1000")).toBe(1000);
    expect(cleanSectionWidth(1234.6)).toBe(1235);
  });

  it("clamps a custom width to 320 to 1920 and ignores junk", () => {
    expect(cleanSectionWidth(50)).toBe(MIN_SECTION_WIDTH);
    expect(cleanSectionWidth(99999)).toBe(MAX_SECTION_WIDTH);
    expect(MAX_SECTION_WIDTH).toBe(1920);
    expect(cleanSectionWidth(1920)).toBe(1920);
    for (const junk of ["abc", "100%", "1e3", "-500", NaN, null, {}, [], true, "1000px", "javascript:1"]) expect(cleanSectionWidth(junk), String(junk)).toBe("column");
  });

  it("is saved with the section, and an older section without one becomes the default", () => {
    expect(ok([{ type: "section", width: 1000, children: [] }])[0]).toMatchObject({ type: "section", width: 1000 });
    expect(ok([{ type: "section", width: "full", children: [] }])[0]).toMatchObject({ width: "full" });
    expect(ok([{ type: "section", width: "evil; background:url(x)", children: [] }])[0]).toMatchObject({ width: "column" });
    expect(ok([{ type: "section", children: [] }])[0]).toMatchObject({ width: "column" });
  });

  it("only sections have a width: a row or content block ignores it", () => {
    const [row] = ok([{ type: "row", columns: 1, cells: [[]], width: 1200 }]);
    expect("width" in row).toBe(false);
  });

  it("nominal width for layout: a missing width or the column is 480, full is 1920, otherwise the pixels", () => {
    expect([undefined, "column", "full", 850].map((w) => nominalWidth(w as never))).toEqual([480, 480, 1920, 850]);
  });
});

describe("limits and ids", () => {
  it("rows and sections count toward the page limit, with what is inside them", () => {
    const blocks = ok([{ type: "section", children: [{ type: "row", columns: 2, cells: [[link("A")], [link("B")]] }] }]);
    expect(countBlocks(blocks)).toBe(4); // section + row + 2 links
    const many = Array.from({ length: MAX_BLOCKS }, (_, i) => link(`L${i}`));
    expect(store.sanitizeBlocks(many).ok).toBe(true);
    expect(store.sanitizeBlocks([{ type: "row", columns: 1, cells: [many] }]).ok).toBe(false); // the row itself is one more
  });

  it("a click count follows its block when it moves into a row, and cannot be set from outside", () => {
    const first = ok([link("Menu")]);
    const saved = first.map((b) => (b.type === "link" ? { ...b, clicks: 7 } : b));
    const id = saved[0].id;
    const moved = ok([{ type: "row", columns: 2, cells: [[], [{ ...link("Menu"), id, clicks: 999 }]] }], saved);
    const inner = flattenBlocks(moved).find((b) => b.type === "link");
    expect(inner).toMatchObject({ id, clicks: 7 });
  });

  it("an id that isn't a saved block of the same kind gets a fresh one, and an id is used once", () => {
    const saved = ok([link("Real")]);
    const id = saved[0].id;
    const out = ok([{ type: "row", columns: 2, cells: [[{ type: "text", id, text: "other kind" }], [{ ...link("dup"), id }, { ...link("dup2"), id }]] }], saved);
    const ids = flattenBlocks(out).map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((i) => i === id)).toHaveLength(1);
  });
});

describe("clicks and what is visible", () => {
  it("a link in a column counts and redirects; one inside a switched-off section does not", () => {
    const r = store.createPage({ name: "Layout test page" });
    if (!r.ok) throw new Error(r.error);
    const done = store.updatePage(r.page.id, {
      published: true,
      blocks: [
        { type: "row", columns: 2, cells: [[link("In a column")], []] },
        { type: "section", enabled: false, children: [link("Hidden by its section")] },
      ],
    });
    if (!done.ok) throw new Error(done.error);
    const [row, section] = done.page.blocks;
    const inCol = row.type === "row" ? row.cells[0][0] : null;
    const hidden = section.type === "section" ? section.children[0] : null;
    expect(store.recordClick(done.page.slug, inCol!.id)).toBe("https://example.com/");
    expect(store.getPageById(done.page.id)!.blocks.length).toBe(2);
    expect(visibleBlocks(store.getPageById(done.page.id)!.blocks).some((b) => b.id === hidden!.id)).toBe(false);
    expect(store.recordClick(done.page.slug, hidden!.id)).toBeNull();
    const counted = flattenBlocks(store.getPageById(done.page.id)!.blocks).find((b) => b.id === inCol!.id);
    expect(counted && "clicks" in counted && counted.clicks).toBe(1);
  });
});

describe("the boxed section stays readable on every template", () => {
  it("text on the section's tint keeps a 4.5:1 contrast against every background colour", () => {
    const bad: string[] = [];
    for (const t of TEMPLATES) {
      for (const c of t.bgColors) {
        const surface = mix(c, t.palette.card, 0.25); // the section draws its card colour at 25% over the page
        if (contrast(t.palette.text, surface) < 4.5) bad.push(`${t.name} ${c}: ${contrast(t.palette.text, surface).toFixed(2)}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
