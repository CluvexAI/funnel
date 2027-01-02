// Turns a parsed Markdown report (markdown.ts) into the shape the report page draws: numbered sections, their subsections, and the few
// tables that get their own look (scores, market size, risks, yearly figures). Nothing is added or dropped, and nothing here is particular
// to one business: a block that matches no pattern is drawn as it is. Pure: works in the browser and on the server.

import type { Block, Inline } from "./markdown";

export interface Part { title: Inline[] | null; blocks: Block[] }
export interface ReportSection { title: string; tone: Tone; /** What comes before the first subsection. */ lead: Block[]; parts: Part[] }
export interface Layout { title: string; intro: Block[]; sections: ReportSection[] }
export type Tone = "bad" | "good" | "warn" | "info";
export type Table = Block & { t: "table" };

export const textOf = (nodes: Inline[]): string => nodes.map((n) => (n.t === "text" || n.t === "code" ? n.v : textOf(n.c))).join("");

export const toneOf = (title: string): Tone =>
  /problem|fear|risk|objection|caution/i.test(title) ? "bad"
    : /dream|outcome|recommend|verdict|assessment|transformation|feel/i.test(title) ? "good"
      : /challenge|compet|pric|revenue|importan/i.test(title) ? "warn" : "info";

export function layoutReport(blocks: Block[]): Layout {
  let title = "";
  const intro: Block[] = [];
  const sections: ReportSection[] = [];
  for (const b of blocks) {
    const current = sections[sections.length - 1];
    if (b.t === "h" && b.level === 1 && !title && !current) { title = textOf(b.c); continue; }
    if (b.t === "h" && b.level <= 2) {
      // The report's own numbering is replaced by the page's
      const name = textOf(b.c).replace(/^\s*\d+[.)]\s*/, "");
      sections.push({ title: name, tone: toneOf(name), lead: [], parts: [] });
      continue;
    }
    if (!current) { intro.push(b); continue; }
    if (b.t === "h" && b.level === 3) { current.parts.push({ title: b.c, blocks: [] }); continue; }
    if (b.t === "hr") continue;
    const part = current.parts[current.parts.length - 1];
    (part ? part.blocks : current.lead).push(b);
  }
  return { title, intro, sections };
}

/** A number written the way reports write them: "₹50,000", "1,00,000", "8/10", "5,000 Crore". Null when the cell is not one number. */
export function amount(cell: string): number | null {
  const plain = cell.replace(/\*/g, "").trim(), minus = plain.startsWith("-");
  const m = /^[^\d-]{0,4}(-?\d[\d,]*(?:\.\d+)?)\s*(crores?|cr|lakhs?|million|billion|[kmb])?$/i.exec(minus ? plain.slice(1) : plain);
  if (!m) return null;
  const unit = (m[2] ?? "").toLowerCase();
  const by = unit.startsWith("cr") ? 1e7 : unit.startsWith("lakh") ? 1e5 : unit === "million" || unit === "m" ? 1e6 : unit === "billion" || unit === "b" ? 1e9 : unit === "k" ? 1e3 : 1;
  return Number(m[1].replace(/,/g, "")) * by * (minus ? -1 : 1);
}

export interface Score { label: string; score: number }
/** The rows of a table that scores things out of 10, or null. */
export function scoreRows(t: Table): Score[] | null {
  if (t.head.length !== 2 || !/score/i.test(textOf(t.head[1])) || !t.rows.length) return null;
  const rows = t.rows.map((r) => ({ label: textOf(r[0] ?? []), m: /^\s*(\d+(?:\.\d+)?)\s*(?:\/\s*10)?\s*$/.exec(textOf(r[1] ?? [])) }));
  return rows.every((r) => r.m && Number(r.m[1]) <= 10) ? rows.map((r) => ({ label: r.label, score: Number(r.m![1]) })) : null;
}

export interface MarketCard { key: "TAM" | "SAM" | "SOM"; value: string; details: { label: string; text: string }[]; /** Set when customers times yearly spend does not give the stated value. */ mismatch: number | null }
/** TAM, SAM and SOM rows as cards, or null when the table is not a market size table. */
export function marketCards(t: Table): MarketCard[] | null {
  const head = t.head.map(textOf);
  const value = head.findIndex((h) => /value|size/i.test(h));
  if (value < 1) return null;
  const customers = head.findIndex((h) => /customers|buyers|people/i.test(h)), spend = head.findIndex((h) => /spend|price/i.test(h));
  const cards: MarketCard[] = [];
  for (const r of t.rows) {
    const cells = r.map(textOf);
    const key = /\b(TAM|SAM|SOM)\b/.exec(cells[0] ?? "")?.[1] as MarketCard["key"] | undefined;
    if (!key) return null;
    const n = customers > 0 ? amount(cells[customers] ?? "") : null, each = spend > 0 ? amount(cells[spend] ?? "") : null, said = amount(cells[value] ?? "");
    const product = n !== null && each !== null ? n * each : null;
    cards.push({
      key, value: cells[value] ?? "",
      details: head.map((label, i) => ({ label, text: cells[i] ?? "" })).filter((d, i) => i > 0 && i !== value && d.text),
      mismatch: product !== null && said !== null && said > 0 && Math.abs(product - said) / said > 0.05 ? product : null,
    });
  }
  return cards.length >= 2 ? cards : null;
}

export interface Series { label: string; points: { label: string; value: number; text: string }[] }
/** The revenue and profit columns of a year-by-year table, for one chart. A loss is a negative value. */
export function yearSeries(t: Table): Series[] {
  if (!/year/i.test(textOf(t.head[0] ?? [])) || t.rows.length < 2) return [];
  return t.head.map(textOf).flatMap((label, col) => {
    if (col === 0 || !/^(total |operating |net )?(revenue|profit)/i.test(label)) return [];
    const points = t.rows.map((r) => ({ label: textOf(r[0] ?? []), text: textOf(r[col] ?? []), value: amount(textOf(r[col] ?? [])) }));
    return points.every((p) => p.value !== null) && points.some((p) => p.value) ? [{ label, points: points as Series["points"] }] : [];
  });
}

/** The average of the report's own scorecard (the evaluation's closing table), or null. */
export function overallScore(l: Layout): number | null {
  const section = l.sections.find((s) => /recommendation/i.test(s.title));
  if (!section) return null;
  for (const b of [...section.lead, ...section.parts.flatMap((p) => p.blocks)]) {
    const rows = b.t === "table" ? scoreRows(b) : null;
    if (rows) return Math.round((rows.reduce((n, r) => n + r.score, 0) / rows.length) * 10) / 10;
  }
  return null;
}
