// The Markdown reader for the reports: what ChatGPT-style answers use, read into a tree that is never turned into HTML.

import { describe, expect, it } from "vitest";
import { inline, parseMarkdown } from "../markdown";

describe("inline text", () => {
  it("reads bold, italic, code and web links", () => {
    expect(inline("a **b** and *c* and `d`")).toEqual([
      { t: "text", v: "a " }, { t: "b", c: [{ t: "text", v: "b" }] }, { t: "text", v: " and " }, { t: "i", c: [{ t: "text", v: "c" }] }, { t: "text", v: " and " }, { t: "code", v: "d" },
    ]);
    expect(inline("[site](https://example.com/x)")).toEqual([{ t: "a", href: "https://example.com/x", c: [{ t: "text", v: "site" }] }]);
  });
  it("keeps only http and https links: anything else stays plain text", () => {
    expect(inline("[x](javascript:alert(1))").some((n) => n.t === "a")).toBe(false);
    expect(inline("[x](data:text/html,hi)").some((n) => n.t === "a")).toBe(false);
  });
  it("leaves HTML as plain text, never as markup", () => {
    expect(inline("<img src=x onerror=alert(1)>")).toEqual([{ t: "text", v: "<img src=x onerror=alert(1)>" }]);
  });
});

describe("blocks", () => {
  it("reads headings, paragraphs, rules and quotes", () => {
    const b = parseMarkdown("# Title\n\nSome words\nover two lines.\n\n---\n\n> a quote\n\n### Small");
    expect(b.map((x) => x.t)).toEqual(["h", "p", "hr", "quote", "h"]);
    expect(b[0]).toMatchObject({ t: "h", level: 1 });
    expect(b[1]).toMatchObject({ t: "p", c: [{ t: "text", v: "Some words over two lines." }] });
    expect(b[4]).toMatchObject({ level: 3 });
  });
  it("reads bullet and numbered lists, with nested levels", () => {
    const b = parseMarkdown("1. First\n2. Second\n   - nested a\n   - nested b\n3. Third");
    expect(b).toHaveLength(1);
    const list = b[0] as Extract<(typeof b)[number], { t: "list" }>;
    expect(list.ordered).toBe(true);
    expect(list.items).toHaveLength(3);
    const sub = list.items[1].sub[0] as Extract<(typeof b)[number], { t: "list" }>;
    expect(sub.ordered).toBe(false);
    expect(sub.items).toHaveLength(2);
    expect(parseMarkdown("- a\n- b\n\n- c")).toHaveLength(1); // a blank line inside a list does not split it
  });
  it("reads a table with its header and rows", () => {
    const b = parseMarkdown("| Segment | Priority |\n|---|---|\n| Aspiring | Highest |\n| Freelancers | High |");
    expect(b).toHaveLength(1);
    const t = b[0] as Extract<(typeof b)[number], { t: "table" }>;
    expect(t.head).toHaveLength(2);
    expect(t.rows).toHaveLength(2);
    expect(t.rows[1][0]).toEqual([{ t: "text", v: "Freelancers" }]);
  });
  it("reads a whole ChatGPT-style answer without losing a section", () => {
    const text = "# Business Evaluation\n\n## 1. Problem\n" + Array.from({ length: 12 }, (_, i) => `${i + 1}. Problem ${i + 1}: details`).join("\n") + "\n\n## 2. ICP\n- **Segment**: aspiring\n- Another\n\n| a | b |\n|---|---|\n| 1 | 2 |\n";
    const b = parseMarkdown(text);
    expect(b.filter((x) => x.t === "h")).toHaveLength(3);
    const first = b.find((x) => x.t === "list") as Extract<(typeof b)[number], { t: "list" }>;
    expect(first.items).toHaveLength(12);
    expect(b.some((x) => x.t === "table")).toBe(true);
  });
  it("copes with empty and oversized input", () => {
    expect(parseMarkdown("")).toEqual([]);
    expect(parseMarkdown("x ".repeat(100_000)).length).toBeGreaterThan(0);
  });
});
