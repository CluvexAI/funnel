import { describe, expect, it } from "vitest";
import { builtinAgent } from "../agent";
import { estimateLoss, fameLabel, fameOf, metricsFor, pickCompetitors, reviewsBuzz, slugify, whatsappDigits, type Competitor } from "../local";

const comp = (o: Partial<Competitor> = {}): Competitor => {
  const m = metricsFor({ website: "https://x.in", rating: 4.8, reviews: 900 });
  return { name: "Prasad Food Divine", category: "Restaurant", rating: 4.8, reviews: 900, website: "https://x.in", thumbnail: "", mapsUrl: "", fame: fameOf(m), metrics: m, insight: "", ...o };
};

describe("local scores", () => {
  it("rewards reviews on a log scale and stays within range", () => {
    expect(reviewsBuzz(0)).toBeLessThan(reviewsBuzz(50));
    expect(reviewsBuzz(50)).toBeLessThan(reviewsBuzz(1000));
    for (const n of [0, 1, 53, 20000, null, undefined]) { const v = reviewsBuzz(n as number); expect(v).toBeGreaterThanOrEqual(5); expect(v).toBeLessThanOrEqual(95); }
  });
  it("a business with no website and few reviews is far behind one with both", () => {
    const weak = fameOf(metricsFor({ website: "", rating: 4.8, reviews: 53 }));
    const strong = fameOf(metricsFor({ website: "https://x.in", rating: 4.8, reviews: 900 }));
    expect(strong).toBeGreaterThan(weak + 20);
    expect(fameLabel(weak)).toMatch(/CRITICAL|WEAK/);
  });
  it("the loss estimate shrinks as fame grows and is always a multiple of 5,000", () => {
    const a = estimateLoss("Restaurant", 20).monthly, b = estimateLoss("Restaurant", 70).monthly;
    expect(a).toBeGreaterThan(b);
    expect(a % 5000).toBe(0);
    expect(estimateLoss("", 99).monthly).toBeGreaterThanOrEqual(5000);
    expect(estimateLoss("Restaurant", 20).basis).toMatch(/rough estimate/);
  });
});

describe("helpers", () => {
  it("makes share names, and picks the most reviewed rivals but never the business itself", () => {
    expect(slugify("Tadka Family Restaurant", )).toBe("tadka-family-restaurant");
    expect(slugify("  Café Ünï! ")).toBe("cafe-uni");
    const rows = [{ name: "Tadka Family Restaurant", reviews: 53 }, { name: "A", reviews: 10 }, { name: "B", reviews: 500 }, { name: "C", reviews: 90 }, { name: "D", reviews: null }];
    expect(pickCompetitors(rows, "Tadka Family Restaurant").map((r) => r.name)).toEqual(["B", "C", "A"]);
  });
  it("normalises a WhatsApp number", () => {
    expect(whatsappDigits("098310 12129")).toBe("919831012129");
    expect(whatsappDigits("+91 98310-12129")).toBe("919831012129");
    expect(whatsappDigits("abc")).toBe("");
  });
});

describe("the built-in agent", () => {
  const input = () => {
    const business = { name: "Tadka Family Restaurant", website: "", city: "Kalyan", category: "Restaurant", phone: "09831012129", rating: 4.8, reviews: 53 };
    const metrics = metricsFor({ website: "", rating: 4.8, reviews: 53 });
    const fame = fameOf(metrics);
    return { business, scores: { overall: 20, byCategory: { "Website basics": 0, SEO: 0, "Mobile & speed": 0, Conversion: 0, "Local presence": 0 } }, findings: [], metrics, fame, competitors: [comp()], loss: { monthly: 90000 }, signals: {}, sender: "Kalki" };
  };
  it("writes findings from the real numbers and one insight per competitor", () => {
    const out = builtinAgent(input());
    expect(out.engine).toBe("builtin");
    expect(out.localFindings.map((f) => f.title.toLowerCase()).join("|")).toMatch(/no destination/);
    expect(out.localFindings.find((f) => /review-count gap/i.test(f.title))?.detail).toMatch(/53.*900/);
    expect(out.insights).toHaveLength(1);
    expect(out.insights[0]).toMatch(/900 reviews against 53/);
  });
  it("puts the share link into the WhatsApp and email scripts, and names the sender", () => {
    const { scripts } = builtinAgent(input());
    expect(scripts.whatsapp).toContain("{link}");
    expect(scripts.email).toContain("{link}");
    expect(scripts.whatsapp).toContain("Kalki");
  });
  it("works with no competitors at all", () => {
    const out = builtinAgent({ ...input(), competitors: [] });
    expect(out.insights).toEqual([]);
    expect(out.localFindings.length).toBeGreaterThan(0);
  });
});
