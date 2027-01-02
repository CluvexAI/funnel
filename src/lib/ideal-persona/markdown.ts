// A small, safe Markdown reader for the ICP reports (headings, bold and italic, links, bullet and numbered lists with one or more levels,
// tables, quotes and rules): what an AI answer written "in markdown" uses. It turns text into a plain tree that the page renders as React
// elements, so nothing the AI writes is ever put into the page as HTML. Only http and https links are kept. Works in the browser and on the server.

export type Inline = { t: "text"; v: string } | { t: "b"; c: Inline[] } | { t: "i"; c: Inline[] } | { t: "code"; v: string } | { t: "a"; href: string; c: Inline[] };
export interface ListItem { c: Inline[]; sub: Block[] }
export type Block =
  | { t: "h"; level: 1 | 2 | 3 | 4 | 5 | 6; c: Inline[] }
  | { t: "p"; c: Inline[] }
  | { t: "list"; ordered: boolean; items: ListItem[] }
  | { t: "quote"; c: Inline[] }
  | { t: "hr" }
  | { t: "table"; head: Inline[][]; rows: Inline[][][] };

export const MAX_MARKDOWN = 150_000;

const INLINE = /\*\*([^*]+?)\*\*|__([^_]+?)__|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*([^*\s][^*]*?)\*/g;

export function inline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ t: "text", v: text.slice(last, at) });
    if (m[1] !== undefined || m[2] !== undefined) out.push({ t: "b", c: inline(m[1] ?? m[2]) });
    else if (m[3] !== undefined) out.push({ t: "code", v: m[3] });
    else if (m[4] !== undefined) out.push({ t: "a", href: m[5], c: inline(m[4]) });
    else out.push({ t: "i", c: inline(m[6]) });
    last = at + m[0].length;
  }
  if (last < text.length) out.push({ t: "text", v: text.slice(last) });
  return out;
}

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const LIST = /^(\s*)([-*+•]|\d+[.)])\s+(.*)$/;
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const cells = (line: string): string[] => {
  const t = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return t.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, "|").trim());
};

interface Entry { indent: number; ordered: boolean; text: string }

function buildList(entries: Entry[]): Block {
  const root: Block & { t: "list" } = { t: "list", ordered: entries[0].ordered, items: [] };
  const stack: { indent: number; list: Block & { t: "list" } }[] = [{ indent: entries[0].indent, list: root }];
  for (const e of entries) {
    while (stack.length > 1 && e.indent < stack[stack.length - 1].indent) stack.pop();
    let top = stack[stack.length - 1];
    if (e.indent > top.indent && top.list.items.length) {
      const sub: Block & { t: "list" } = { t: "list", ordered: e.ordered, items: [] };
      top.list.items[top.list.items.length - 1].sub.push(sub);
      stack.push({ indent: e.indent, list: sub });
      top = stack[stack.length - 1];
    }
    top.list.items.push({ c: inline(e.text), sub: [] });
  }
  return root;
}

export function parseMarkdown(source: string): Block[] {
  const lines = String(source ?? "").slice(0, MAX_MARKDOWN).replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) { blocks.push({ t: "p", c: inline(para.join(" ")) }); para = []; } };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) { flush(); continue; }
    const h = HEADING.exec(line);
    if (h) { flush(); blocks.push({ t: "h", level: h[1].length as 1 | 2 | 3 | 4 | 5 | 6, c: inline(h[2]) }); continue; }
    if (RULE.test(line)) { flush(); blocks.push({ t: "hr" }); continue; }
    if (line.includes("|") && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]) && lines[i + 1].includes("-")) {
      flush();
      const head = cells(line).map(inline);
      const rows: Inline[][][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) { rows.push(cells(lines[i]).map(inline)); i++; }
      i--;
      blocks.push({ t: "table", head, rows });
      continue;
    }
    if (/^\s*>/.test(line)) {
      flush();
      const q: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) { q.push(lines[i].replace(/^\s*>\s?/, "")); i++; }
      i--;
      blocks.push({ t: "quote", c: inline(q.join(" ")) });
      continue;
    }
    if (LIST.test(line)) {
      flush();
      const entries: Entry[] = [];
      while (i < lines.length) {
        const m = LIST.exec(lines[i]);
        if (m) entries.push({ indent: m[1].replace(/\t/g, "  ").length, ordered: /\d/.test(m[2]), text: m[3] });
        else if (lines[i].trim() && /^\s{2,}\S/.test(lines[i]) && entries.length && !HEADING.test(lines[i].trim())) entries[entries.length - 1].text += ` ${lines[i].trim()}`;
        else if (!lines[i].trim() && i + 1 < lines.length && LIST.test(lines[i + 1])) { /* a blank line inside a list */ }
        else break;
        i++;
      }
      i--;
      blocks.push(buildList(entries));
      continue;
    }
    para.push(line.trim());
  }
  flush();
  return blocks;
}

/** The text of a block tree with no markup, for a word count or a preview. */
export function plainText(source: string): string {
  return source.replace(/```[\s\S]*?```/g, " ").replace(/[#>*_`|]/g, " ").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\s+/g, " ").trim();
}
