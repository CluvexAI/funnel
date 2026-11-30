import { describe, expect, it } from "vitest";
import { renderAdSvg, svgToDataUrl, wrapLines } from "../ad-image";

const spec = { headline: "30% Off Your First Tanning Visit — This Week Only", subline: "Free consultation · Upfront pricing", badge: "This week only", theme: "sunrise" as const, icon: "☀️" };

describe("ad image", () => {
  it("wraps a headline onto at most three lines", () => {
    const lines = wrapLines(spec.headline, 20, 3);
    expect(lines.length).toBeLessThanOrEqual(3);
    expect(lines.join(" ").replace("…", "")).toContain("Tanning");
  });

  it("draws a 1200×628 offer graphic with the headline, badge, business and CTA — and escapes text", () => {
    const svg = renderAdSvg({ ...spec, headline: "Tom & Jerry <b>Cafe</b>" }, { name: "Glow Studio", cta: "Book now" });
    expect(svg).toContain('width="1200" height="628"');
    expect(svg).toContain("THIS WEEK ONLY");
    expect(svg).toContain("Glow Studio");
    expect(svg).toContain("Book now →");
    // the headline wraps over several lines, so check the escapes rather than one string
    expect(svg).toContain("&amp;");
    expect(svg).toContain("&lt;b&gt;");
    expect(svg).not.toContain("<b>");
    expect(svgToDataUrl(svg).startsWith("data:image/svg+xml")).toBe(true);
  });
});
