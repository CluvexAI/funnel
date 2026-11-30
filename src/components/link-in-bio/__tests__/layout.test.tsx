// @vitest-environment jsdom
// Rows and sections on the page, and the editor's save helpers (what is sent, how new ids are matched back).

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { BioBlock, LeafBlock, SectionWidth } from "@/lib/link-in-bio/shared";
import { BioRenderer, SAMPLE_PAGE, type RenderPage } from "../bio-renderer";
import { adoptIds, blankLeaf, blankRow, blankSection, countDraft, idsOf, previewBlocks, pruneForSave, toDraftBlock, stripBlock, type DraftBlock, type DraftLeaf } from "../content-tab";

const page = (blocks: BioBlock[]): RenderPage => ({ ...SAMPLE_PAGE, slug: "asha", name: "Asha", template: "kraft", blocks });
const html = (blocks: BioBlock[], mode: "live" | "preview" = "live") => renderToStaticMarkup(<BioRenderer page={page(blocks)} mode={mode} />);
const link = (id: string, title: string, enabled = true): LeafBlock => ({ type: "link", id, title, url: "https://a.com", enabled, clicks: 0 });
const EVIL = `<img src=x onerror=alert(1)><script>alert(1)</script>`;

describe("rows on the page", () => {
  const row = (columns: number, cells: BioBlock[][]): BioBlock => ({ type: "row", id: "r1", columns, cells: cells as never, enabled: true });

  it("lay the columns side by side in a grid with exactly that many columns", () => {
    for (const n of [1, 2, 3, 4, 5, 6]) {
      const out = html([row(n, Array.from({ length: n }, (_, i) => [link(`l${i}`, `Link ${i}`)]))]);
      expect(out, `${n}`).toContain(`grid-template-columns:repeat(${n}, minmax(0, 1fr))`);
      for (let i = 0; i < n; i++) expect(out).toContain(`Link ${i}`);
    }
  });

  it("links in a column still go through the click counter, and switched-off ones are left out", () => {
    const out = html([row(2, [[link("a", "Shown")], [link("b", "Hidden", false)]])]);
    expect(out).toContain('href="/api/bio/asha/go/a"');
    expect(out).not.toContain("Hidden");
  });

  it("an empty row, or one whose content is all switched off, takes no space", () => {
    expect(html([row(3, [[], [], []])])).not.toContain("grid-template-columns");
    expect(html([row(2, [[link("x", "Off", false)], []])])).not.toContain("grid-template-columns");
  });

  it("narrow rows (3+ columns) use a smaller button, wide ones the normal size", () => {
    expect(html([row(1, [[link("a", "One")]])])).toContain("font-size:0.95rem");
    expect(html([row(4, [[link("a", "A")], [], [], []])])).toContain("font-size:0.8rem");
  });
});

describe("sections on the page", () => {
  const section = (children: BioBlock[], title = "Find us", enabled = true, width: SectionWidth = "column"): BioBlock => ({ type: "section", id: "s1", title, width, children: children as never, enabled });

  it("draw a box with the title and what is inside", () => {
    const out = html([section([link("a", "Maps"), { type: "row", id: "r", columns: 2, cells: [[link("b", "Call")], [link("c", "Mail")]], enabled: true }])]);
    expect(out).toContain("<section");
    expect(out).toContain("Find us");
    for (const t of ["Maps", "Call", "Mail"]) expect(out).toContain(t);
  });

  it("a switched-off section hides everything in it; an empty untitled one draws nothing", () => {
    expect(html([section([link("a", "Inside")], "T", false)])).not.toContain("Inside");
    expect(html([section([], "")])).not.toContain("<section");
  });

  it("text in rows and sections is escaped, never HTML", () => {
    const blocks: BioBlock[] = [section([{ type: "text", id: "t", text: EVIL, enabled: true }, { type: "row", id: "r", columns: 1, cells: [[{ type: "heading", id: "h", text: EVIL, enabled: true }]] as never, enabled: true }], EVIL)];
    for (const mode of ["live", "preview"] as const) {
      const doc = new DOMParser().parseFromString(`<body>${html(blocks, mode)}</body>`, "text/html");
      expect(doc.querySelector("script,svg"), mode).toBeNull();
      expect([...doc.querySelectorAll("*")].flatMap((el) => [...el.attributes].map((a) => a.name)).filter((n) => n.startsWith("on")), mode).toEqual([]);
    }
  });
});

describe("section width on the page", () => {
  const sec = (width: SectionWidth, children: BioBlock[] = [link("a", "Hello")]): BioBlock => ({ type: "section", id: "s1", title: "T", width, children: children as never, enabled: true });
  const row = (columns: number): BioBlock => ({ type: "row", id: "r", columns, cells: Array.from({ length: columns }, (_, i) => [link(`l${i}`, `L${i}`)]) as never, enabled: true });

  it("the default stays in the 480 px page column", () => {
    const out = html([sec("column")]);
    expect(out).toContain("max-width:480px");
    expect(out).toContain('data-section-width="column"');
  });

  it("a pixel width centres the section and never exceeds it (850, 1000, 1200, or your own)", () => {
    for (const w of [850, 1000, 1200, 733]) {
      const out = html([sec(w)]);
      expect(out, `${w}`).toContain(`max-width:${w}px`);
      expect(out, `${w}`).toContain(`data-section-width="${w}"`);
    }
  });

  it("full width runs edge to edge, past the page's side padding, with square corners and no side borders", () => {
    const out = html([sec("full")]);
    expect(out).toContain("width:calc(100% + 2rem)");
    expect(out).toContain("max-width:1920px"); // full width stops at 1920 px on a very large screen
    expect(out).toContain("border-left:none");
    expect(out).toContain("border-radius:0");
  });

  it("a wide section gives many columns room: 6 columns are small at the default width but normal at 1200 px", () => {
    const narrow = html([sec("column", [row(6)])]);
    const wide = html([sec(1200, [row(6)])]);
    expect(narrow).toContain("font-size:0.8rem"); // compact buttons
    expect(wide).not.toContain("font-size:0.8rem");
    expect(wide).toContain("font-size:0.95rem");
  });

  it("a lone link in a wide section keeps a readable width instead of stretching across the screen", () => {
    expect(html([sec(1200)])).toMatch(/max-width:480px;margin:0 auto/);
  });

  it("a blank or unknown width is the default column (older sections have none)", () => {
    const old = { type: "section", id: "s1", title: "T", children: [link("a", "x")], enabled: true } as unknown as BioBlock;
    expect(html([old])).toContain('data-section-width="column"');
  });

  it("the page header never stretches with a wide section", () => {
    const out = html([sec("full")]);
    expect(out).toContain("max-width:480px"); // the brand name is capped
  });
});

describe("editor save helpers", () => {
  const complete = (title = "A"): DraftLeaf => ({ ...blankLeaf("link"), title, url: "https://a.com" }) as DraftLeaf;

  it("send containers with only the content that is complete; unfinished content waits or keeps its saved version", () => {
    const row = blankRow(2);
    row.cells[0].push(complete("Done"));
    row.cells[1].push(blankLeaf("link")); // not finished
    const savedLeaf = { type: "link", id: "keep", title: "Old", url: "https://old.com", enabled: true, clicks: 3 } as BioBlock;
    const unfinishedWithSaved = { ...blankLeaf("link"), id: "keep", title: "", url: "" } as DraftLeaf;
    row.cells[1].push(unfinishedWithSaved);
    const saved = new Map<string, BioBlock>([["keep", savedLeaf]]);
    const sent = pruneForSave(row, saved);
    expect(sent && sent.type === "row" && sent.cells.map((c) => c.map((b) => b.type === "link" && b.title))).toEqual([["Done"], ["Old"]]);
    expect(JSON.stringify(sent)).not.toContain('"ck":');
    expect(pruneForSave(blankSection(), saved)).toMatchObject({ type: "section", children: [] }); // a new empty section is still saved
  });

  it("match the ids the server gave back to the blocks in the editor, at every level", () => {
    const section = blankSection();
    const row = blankRow(2);
    const a = complete("A"); const b = complete("B");
    row.cells[0].push(a); row.cells[1].push(b);
    section.children.push(row);
    const top = complete("Top");
    const draft: DraftBlock[] = [top, section];
    const sent = draft.map((d) => pruneForSave(d, new Map())!) as BioBlock[];
    // The server returns the same shape with its own ids.
    const server = JSON.parse(JSON.stringify(sent)) as BioBlock[];
    let n = 0;
    const rename = (x: BioBlock) => { x.id = `srv${++n}`; if (x.type === "section") x.children.forEach(rename); else if (x.type === "row") x.cells.forEach((c) => c.forEach(rename)); };
    server.forEach(rename);
    const map = new Map<string, string>();
    const sentIds = idsOf(sent); const serverIds = idsOf(server);
    sentIds.forEach((id, i) => map.set(id, serverIds[i]));
    const adopted = adoptIds(draft, map);
    expect(idsOf(adopted.map(stripBlock))).toEqual(serverIds);
    expect(idsOf(adopted.map(stripBlock))).toHaveLength(5); // top, section, row, A, B
  });

  it("count every block, containers included", () => {
    const section = blankSection();
    const row = blankRow(3);
    row.cells[0].push(complete("A"));
    section.children.push(row, complete("B"));
    expect(countDraft([complete("T"), section])).toBe(1 + 1 + 1 + 1 + 1);
  });

  it("show a banner without a picture nowhere in the preview, even inside a column", () => {
    const row = blankRow(1);
    row.cells[0].push(blankLeaf("banner"), complete("Kept"));
    const shown = previewBlocks([row]);
    expect(shown[0].type === "row" && shown[0].cells[0].map((b) => b.type)).toEqual(["link"]);
  });

  it("round-trip a saved page into editor blocks and back", () => {
    const saved: BioBlock[] = [{ type: "section", id: "s", title: "T", width: 1000, enabled: true, children: [{ type: "row", id: "r", columns: 2, enabled: true, cells: [[link("a", "A")], []] }] }];
    const draft = toDraftBlock(saved[0]);
    expect(JSON.parse(JSON.stringify(stripBlock(draft)))).toEqual(saved[0]);
  });
});
