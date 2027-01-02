// The figures of the idea evaluation. The AI only estimates the drivers (how many customers, what each pays, what things cost); every
// product, total and profit is worked out here, so the tables always add up. The tables are written as Markdown into the report. Pure.

import { obj } from "./text";

export const YEARS = 5;
export interface Stream { name: string; customers: number[]; price: number[] }
export interface Cost { name: string; amounts: number[] }
export interface MarketSize { customers: number; spend: number; who: string }
export interface Drivers { currency: string; market: { tam: MarketSize; sam: MarketSize; som: MarketSize }; streams: Stream[]; costs: Cost[]; assumptions: string[] }

/** What the writer is asked for. `price` is what one customer pays in that year. */
export const DRIVERS_SCHEMA = `{"currency":"symbol, e.g. ₹ or $","market":{"tam":{"customers":0,"spend":0,"who":""},"sam":{"customers":0,"spend":0,"who":""},"som":{"customers":0,"spend":0,"who":""}},"streams":[{"name":"","customers":[0,0,0,0,0],"price":[0,0,0,0,0]}],"costs":[{"name":"","amounts":[0,0,0,0,0]}],"assumptions":[""]}`;

const cell = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f|<>*#[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const whole = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/,/g, "")) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= 1e12 ? Math.round(n) : null;
};
const five = (v: unknown): number[] | null => {
  if (!Array.isArray(v) || v.length !== YEARS) return null;
  const out = v.map(whole);
  return out.every((n) => n !== null) ? (out as number[]) : null;
};

/** The drivers from the writer's answer (JSON, perhaps fenced), or null when they cannot be calculated with. Nothing is filled in. */
export function parseDrivers(text: string): Drivers | null {
  let raw: Record<string, unknown>;
  try { raw = obj(JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1))); } catch { return null; }
  const m = obj(raw.market);
  const size = (v: unknown): MarketSize | null => {
    const r = obj(v), customers = whole(r.customers), spend = whole(r.spend);
    return customers && spend ? { customers, spend, who: cell(r.who, 160) } : null;
  };
  const tam = size(m.tam), sam = size(m.sam), som = size(m.som);
  // Each market is a part of the one before it
  if (!tam || !sam || !som || sam.customers > tam.customers || som.customers > sam.customers) return null;
  const rows = (v: unknown) => (Array.isArray(v) ? v.slice(0, 8).map(obj) : []);
  const streams = rows(raw.streams).map((r) => ({ name: cell(r.name, 60), customers: five(r.customers), price: five(r.price) }));
  const costs = rows(raw.costs).map((r) => ({ name: cell(r.name, 60), amounts: five(r.amounts) }));
  if (!streams.length || !costs.length || streams.some((s) => !s.name || !s.customers || !s.price) || costs.some((c) => !c.name || !c.amounts)) return null;
  return {
    currency: cell(raw.currency, 6), market: { tam, sam, som }, streams: streams as Stream[], costs: costs as Cost[],
    assumptions: (Array.isArray(raw.assumptions) ? raw.assumptions : []).map((a) => cell(a, 240)).filter(Boolean).slice(0, 10),
  };
}

export interface YearTotal { year: number; byStream: number[]; revenue: number; costs: number; profit: number }
export function calculate(d: Drivers, firstYear: number): YearTotal[] {
  return Array.from({ length: YEARS }, (_, i) => {
    const byStream = d.streams.map((s) => s.customers[i] * s.price[i]);
    const revenue = byStream.reduce((a, b) => a + b, 0), costs = d.costs.reduce((a, c) => a + c.amounts[i], 0);
    return { year: firstYear + i, byStream, revenue, costs, profit: revenue - costs };
  });
}

const rupees = (c: string) => /₹|inr|rs/i.test(c);
/** An exact amount, grouped the way the currency is read. */
export const money = (n: number, currency: string): string => `${n < 0 ? "-" : ""}${currency}${/[a-z]$/i.test(currency) ? " " : ""}${Math.abs(n).toLocaleString(rupees(currency) ? "en-IN" : "en-US")}`;
/** A large amount in words, for a headline figure. */
export function shortMoney(n: number, currency: string): string {
  const units: [number, string][] = rupees(currency) ? [[1e7, "Crore"], [1e5, "Lakh"]] : [[1e9, "billion"], [1e6, "million"]];
  const unit = units.find(([by]) => n >= by);
  return unit ? `${money(Number((n / unit[0]).toFixed(2)), currency)} ${unit[1]}` : money(n, currency);
}

const row = (cells: string[]) => `| ${cells.join(" | ")} |`;
const table = (head: string[], rows: string[][]) => [row(head), row(head.map(() => "---")), ...rows.map(row)].join("\n");

export function marketMarkdown(d: Drivers): string {
  const count = (n: number) => n.toLocaleString(rupees(d.currency) ? "en-IN" : "en-US");
  return [
    "### Market size (calculated)",
    table(["Segment", "Who", "Potential customers", "Yearly spend", "Market value"], (["tam", "sam", "som"] as const).map((k) => {
      const s = d.market[k];
      return [`**${k.toUpperCase()}**`, s.who, count(s.customers), money(s.spend, d.currency), shortMoney(s.customers * s.spend, d.currency)];
    })),
    "Market value is potential customers × yearly spend. The number of customers and the spend are estimates.",
  ].join("\n\n");
}

export function projectionMarkdown(d: Drivers, firstYear: number): string {
  const years = calculate(d, firstYear);
  const cur = d.currency;
  const names = years.map((y) => String(y.year));
  const count = (n: number) => n.toLocaleString(rupees(cur) ? "en-IN" : "en-US");
  return [
    "### Drivers (estimates)",
    table(["Revenue stream", "Driver", ...names], d.streams.flatMap((s) => [[s.name, "Customers", ...s.customers.map(count)], [s.name, "Average price", ...s.price.map((p) => money(p, cur))]])),
    "### Five-year revenue by stream",
    table(["Year", ...d.streams.map((s) => s.name), "Total"], years.map((y) => [String(y.year), ...y.byStream.map((v) => money(v, cur)), money(y.revenue, cur)])),
    "### Operating costs",
    table(["Cost", ...names], d.costs.map((c) => [c.name, ...c.amounts.map((a) => money(a, cur))])),
    "### Operating profit",
    table(["Year", "Total revenue", "Operating costs", "Operating profit"], years.map((y) => [String(y.year), money(y.revenue, cur), money(y.costs, cur), money(y.profit, cur)])),
    d.assumptions.length ? `### What these figures assume\n\n${d.assumptions.map((a) => `- ${a}`).join("\n")}` : "",
    "Revenue is customers × average price, and operating profit is revenue less operating costs, before tax. All drivers are estimates, not a promise of results.",
  ].filter(Boolean).join("\n\n");
}

/**
 * Puts calculated tables at the end of a section of the written report, dropping any table the writer drew there for the same figures
 * (`own` says which). A report without that section gets the tables at its end, under the heading.
 */
export function placeInSection(markdown: string, heading: string, tables: string, own: (header: string, body: string) => boolean): string {
  const name = (l: string) => l.replace(/^#+\s*/, "").replace(/^\d+[.)]\s*/, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  const lines = markdown.split("\n");
  const at = lines.findIndex((l) => /^##\s/.test(l) && name(l).startsWith(name(heading)));
  if (at === -1) return `${markdown}\n\n## ${heading}\n\n${tables}`;
  const next = lines.findIndex((l, i) => i > at && /^#{1,2}\s/.test(l));
  const end = next === -1 ? lines.length : next;
  const kept: string[] = [];
  for (let i = at; i < end; i++) {
    if (!lines[i].trim().startsWith("|")) { kept.push(lines[i]); continue; }
    let j = i;
    while (j < end && lines[j].trim().startsWith("|")) j++;
    const block = lines.slice(i, j);
    if (!own(block[0], block.join("\n"))) kept.push(...block);
    i = j - 1;
  }
  return [...lines.slice(0, at), ...kept, "", tables, "", ...lines.slice(end)].join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
