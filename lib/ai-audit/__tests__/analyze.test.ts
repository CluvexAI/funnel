import { describe, expect, it } from "vitest";
import { buildFindings, emptyFacts, extractFacts, gradeFor, scoreFindings } from "../analyze";
import { builtinNarrative } from "../narrative";

const GOOD = `<!doctype html><html><head><title>Sharma Dental Clinic — Dentist in Pune</title>
<meta name="description" content="Painless dental care in Pune. Book a check-up today with our experienced dentists and get a clear, upfront treatment plan.">
<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="canonical" href="https://x.in/"><link rel="icon" href="/f.ico">
<meta property="og:title" content="Sharma Dental"><script type="application/ld+json">{"@type":"Dentist","name":"Sharma"}</script>
<script async src="https://www.googletagmanager.com/gtag/js?id=G-1"></script></head>
<body><h1>Sharma Dental Clinic</h1><p>${"word ".repeat(200)}</p><a href="tel:+919999999999">Call</a><a href="https://wa.me/919999999999">WhatsApp</a>
<a href="https://instagram.com/sharma">IG</a><form><input></form><img src="a.jpg" alt="Clinic"></body></html>`;
const BAD = `<html><head></head><body><img src="a.jpg"><img src="b.jpg" alt=""><p>Hi</p></body></html>`;
const biz = { name: "Sharma Dental", website: "https://x.in", city: "Pune" };
const meta = (over = {}) => ({ status: 200, finalUrl: "https://x.in/", ms: 800, bytes: 30_000, ...over });

describe("extractFacts", () => {
  it("reads the signals from a well-built page", () => {
    const f = extractFacts(GOOD, meta());
    expect(f).toMatchObject({ reachable: true, https: true, hasViewport: true, hasCanonical: true, hasOpenGraph: true, hasSchema: true, hasLocalBusinessSchema: true, h1Count: 1, hasTelLink: true, hasWhatsApp: true, hasForm: true, hasAnalytics: true, hasFavicon: true, imagesMissingAlt: 0 });
    expect(f.socialLinks).toEqual(["instagram"]);
    expect(f.title).toContain("Sharma Dental");
  });
  it("detects a weak page", () => {
    const f = extractFacts(BAD, meta({ finalUrl: "http://x.in/" }));
    expect(f).toMatchObject({ https: false, hasViewport: false, h1Count: 0, hasSchema: false, hasTelLink: false, hasAnalytics: false, imageCount: 2, imagesMissingAlt: 2 });
  });
});

describe("scoring", () => {
  it("scores a good page far above a bad one and grades them", () => {
    const goodFacts = extractFacts(GOOD, meta());
    const badFacts = extractFacts(BAD, meta({ finalUrl: "http://x.in/", ms: 5000 }));
    const good = scoreFindings(buildFindings({ ...biz, rating: 4.7, reviews: 120 }, goodFacts), goodFacts);
    const bad = scoreFindings(buildFindings({ ...biz, rating: 3.2, reviews: 4 }, badFacts), badFacts);
    expect(good.overall).toBeGreaterThanOrEqual(85);
    expect(bad.overall).toBeLessThan(50);
    expect(gradeFor(good.overall)).toBe("A");
    expect(["D", "F"]).toContain(gradeFor(bad.overall));
  });

  it("flags critical issues with a fix, and a missing website as critical", () => {
    const f = extractFacts(BAD, meta({ finalUrl: "http://x.in/" }));
    const findings = buildFindings(biz, f);
    expect(findings.filter((x) => x.severity === "critical").map((x) => x.title)).toEqual(expect.arrayContaining(["Site is not secure (no HTTPS)", "Not set up for mobile"]));
    expect(findings.filter((x) => x.severity !== "good").every((x) => x.fix.length > 0)).toBe(true);
    const none = buildFindings({ name: "No Site Cafe", website: "" }, emptyFacts("", "No website address was provided."));
    expect(none[0]).toMatchObject({ severity: "critical", title: "No website found" });
    const s = scoreFindings(none, emptyFacts("", "x"));
    expect(s.byCategory["Website basics"]).toBeLessThanOrEqual(10);
  });
});

describe("builtin narrative", () => {
  it("is specific to the findings and always complete", () => {
    const f = extractFacts(BAD, meta({ finalUrl: "http://x.in/" }));
    const findings = buildFindings(biz, f);
    const n = builtinNarrative(biz, findings, scoreFindings(findings, f));
    expect(n.engine).toBe("builtin");
    expect(n.summary).toContain("Sharma Dental in Pune");
    expect(n.topOpportunities.length).toBeGreaterThan(0);
    expect(n.pitch).toContain("Sharma Dental");
  });
});
