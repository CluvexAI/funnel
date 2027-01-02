// The shape the report page draws: numbered sections and subsections, score bars, market cards (with their arithmetic checked), yearly bars.

import { describe, expect, it } from "vitest";
import { parseMarkdown } from "../markdown";
import { amount, layoutReport, marketCards, overallScore, scoreRows, type Table, yearSeries } from "../report-layout";

const table = (md: string) => parseMarkdown(md)[0] as Table;

describe("layoutReport", () => {
  it("splits into sections and subsections, dropping the report's own numbering", () => {
    const l = layoutReport(parseMarkdown("# Business evaluation: Acme\n\n## 1. The problem\n\n- one\n\n### Segment A\n\n- two\n\n## Final recommendation\n\n| Criteria | Score (Out of 10) |\n|---|---|\n| Demand | 9 |\n| Ease | 6/10 |"));
    expect(l.title).toBe("Business evaluation: Acme");
    expect(l.sections.map((s) => [s.title, s.tone])).toEqual([["The problem", "bad"], ["Final recommendation", "good"]]);
    expect(l.sections[0].lead).toHaveLength(1);
    expect(l.sections[0].parts).toHaveLength(1);
    expect(overallScore(l)).toBe(7.5);
  });
});

describe("special tables", () => {
  it("reads amounts, and refuses ranges and words", () => {
    expect(amount("₹50,000")).toBe(50_000);
    expect(amount("₹5,000 Crore")).toBe(5e10);
    expect(amount("₹25,000 - ₹30,000")).toBeNull();
    expect(amount("High")).toBeNull();
  });
  it("draws scores only for scores out of 10", () => {
    expect(scoreRows(table("| A | Score |\n|---|---|\n| x | 8 |"))).toEqual([{ label: "x", score: 8 }]);
    expect(scoreRows(table("| A | Score |\n|---|---|\n| x | 80 |"))).toBeNull();
  });
  it("flags a market value that does not match customers times spend", () => {
    const cards = marketCards(table("| Segment | Potential Customers | Yearly Spend | Market Value |\n|---|---|---|---|\n| **TAM** | 1,00,000 | ₹50,000 | ₹5,000 Crore |\n| SAM | 15,000 | ₹50,000 | ₹75 Crore |"))!;
    expect(cards.map((c) => c.mismatch)).toEqual([5e9, null]);
    expect(marketCards(table("| Stage | Price |\n|---|---|\n| Launch | 5 |"))).toBeNull();
  });
  it("makes yearly bars for revenue and profit only", () => {
    const s = yearSeries(table("| Year | Customers | Revenue |\n|---|---|---|\n| 2027 | 2 | 10 |\n| 2028 | 3 | 20 |"));
    expect(s.map((x) => x.label)).toEqual(["Revenue"]);
  });
});
