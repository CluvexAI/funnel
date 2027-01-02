// The five-year figures: drivers in, tables out, and every total is the sum of its rows.

import { describe, expect, it } from "vitest";
import { parseMarkdown } from "../markdown";
import { calculate, marketMarkdown, money, parseDrivers, placeInSection, projectionMarkdown, shortMoney } from "../projections";
import { amount, marketCards, type Table, yearSeries } from "../report-layout";

const size = (customers: number) => ({ customers, spend: 50_000, who: "x|y" });
const raw = {
  currency: "₹", market: { tam: size(100_000), sam: size(15_000), som: size(5_000) },
  streams: [{ name: "Course", customers: [10, 20, 30, 40, 50], price: [999, 999, 1200, 1200, 1500] }, { name: "Coaching", customers: [1, 2, 3, 4, 5], price: ["25,000", 25_000, 25_000, 30_000, 30_000] }],
  costs: [{ name: "Team", amounts: [50_000, 60_000, 70_000, 80_000, 90_000] }, { name: "Ads", amounts: [5_000, 6_000, 7_000, 8_000, 9_000] }],
  assumptions: ["a"],
};
const d = parseDrivers("```json\n" + JSON.stringify(raw) + "\n```")!;
const tables = (md: string) => parseMarkdown(md).filter((b): b is Table => b.t === "table");

describe("figures", () => {
  it("adds up: every total is the sum of its rows", () => {
    for (const [i, y] of calculate(d, 2027).entries()) {
      expect(y.year).toBe(2027 + i);
      expect(y.revenue).toBe(d.streams.reduce((a, s) => a + s.customers[i] * s.price[i], 0));
      expect(y.costs).toBe(d.costs.reduce((a, c) => a + c.amounts[i], 0));
      expect(y.profit).toBe(y.revenue - y.costs);
    }
    const [, revenue] = tables(projectionMarkdown(d, 2027));
    for (const r of revenue.rows) {
      const v = r.map((c) => amount(c.map((n) => (n.t === "text" ? n.v : "")).join(""))!);
      expect(v.at(-1)).toBe(v.slice(1, -1).reduce((a, b) => a + b, 0));
    }
  });
  it("writes a market table whose cards agree with their own sums", () => {
    const cards = marketCards(tables(marketMarkdown(d))[0])!;
    expect(cards.map((c) => [c.key, c.value, c.mismatch])).toEqual([["TAM", "₹500 Crore", null], ["SAM", "₹75 Crore", null], ["SOM", "₹25 Crore", null]]);
  });
  it("charts revenue and profit, losses included", () => {
    const series = yearSeries(tables(projectionMarkdown(d, 2027)).at(-1)!);
    expect(series.map((s) => s.label)).toEqual(["Total revenue", "Operating profit"]);
    expect(series[1].points[0].value).toBeLessThan(0);
  });
  it("reads money in the currency's own way", () => {
    expect(money(-1234567, "₹")).toBe("-₹12,34,567");
    expect(shortMoney(2_500_000, "$")).toBe("$2.5 million");
  });
  it("refuses drivers it cannot calculate with", () => {
    expect(parseDrivers("nonsense")).toBeNull();
    expect(parseDrivers(JSON.stringify({ ...raw, streams: [{ name: "a", customers: [1, 2], price: [1, 2] }] }))).toBeNull();
    expect(parseDrivers(JSON.stringify({ ...raw, costs: [] }))).toBeNull();
    expect(parseDrivers(JSON.stringify({ ...raw, market: { ...raw.market, sam: size(200_000) } }))).toBeNull();
  });
});

describe("placing the tables", () => {
  it("replaces the writer's own table in that section only", () => {
    const md = "## 4. Total addressable market\n\ntext\n\n| S | v |\n|---|---|\n| TAM | 9 |\n\n## 5. Next\n\n| TAM |\n|---|";
    const out = placeInSection(md, "4. Total addressable market", "CALCULATED", (_h, t) => /TAM/.test(t));
    expect(out.indexOf("CALCULATED")).toBeLessThan(out.indexOf("## 5. Next"));
    expect(out).not.toContain("| TAM | 9 |");
    expect(out).toContain("## 5. Next\n\n| TAM |");
  });
});
