// SEO, AEO and GEO Optimizer: the pure parts (crawler rules, llms.txt, passage scoring, checks, scores, actions, report). No network.
import { describe, expect, it } from "vitest";
import { summarizeSchema } from "@/lib/ai-audit/crawl";
import { buildChecks, type Facts } from "../checks";
import { crawlerReport, parseGroups, botStatus } from "../crawlers";
import { extractBlocks, scorePage, scorePassage } from "../citability";
import { suggestLlmsTxt, validateLlmsTxt } from "../llmstxt";
import { reportMarkdown, summaryText } from "../report";
import { missingSchema, detectBusinessType } from "../scan";
import { brandMention, buildActions, scoreAll, scoreOf } from "../score";
import { CATEGORY_WEIGHT, type Check, type SeoScan } from "../types";

const chk = (o: Partial<Check> & { id: string }): Check => ({ label: o.id, category: "technical", status: "pass", detail: "", fix: "fix it", weight: 1, tags: ["seo"], impact: 3, effort: 2, ...o });

describe("AI crawler access", () => {
  it("blocks per bot, honours Allow overrides and falls back to the * group", () => {
    const { groups } = parseGroups("User-agent: *\nDisallow: /\n\nUser-agent: GPTBot\nAllow: /\n\nUser-agent: CCBot\nDisallow: /\n");
    expect(botStatus(groups, "GPTBot")).toBe("allowed");
    expect(botStatus(groups, "CCBot")).toBe("blocked");
    expect(botStatus(groups, "ClaudeBot")).toBe("blocked"); // the * group closes the site
    expect(botStatus(parseGroups("User-agent: *\nAllow: /\n").groups, "ClaudeBot")).toBe("allowed");
  });
  it("scores 100 minus the skill's deductions, and nothing when robots.txt could not be read", () => {
    expect(crawlerReport("User-agent: *\nAllow: /\nSitemap: https://x.com/sitemap.xml\n").score).toBe(100);
    expect(crawlerReport("User-agent: *\nAllow: /\n").score).toBe(90); // no Sitemap line
    const blocked = crawlerReport("User-agent: GPTBot\nDisallow: /\n\nUser-agent: CCBot\nDisallow: /\n\nSitemap: https://x.com/s.xml\n");
    expect(blocked.blockedCritical).toBe(1);
    expect(blocked.score).toBe(100 - 15 - 5);
    const unread = crawlerReport(null);
    expect(unread.score).toBeNull();
    expect(unread.rows.every((r) => r.status === "unknown")).toBe(true);
  });
});

describe("llms.txt", () => {
  it("climbs the skill's tiers: none 0, malformed 30, minimal 50, covers the main areas 70, comprehensive with llms-full.txt 90 to 100", () => {
    expect(validateLlmsTxt(null).score).toBe(0);
    expect(validateLlmsTxt("<!doctype html><html></html>").present).toBe(false);
    expect(validateLlmsTxt("just some words here").score).toBe(30);
    expect(validateLlmsTxt("# Acme\nstuff goes here too").score).toBe(30); // a title alone is not a valid file
    expect(validateLlmsTxt("# Acme\n> We fix pipes.\n## Pages\n- [Home](https://a.com/)\n").score).toBe(50);
    const five = "# Acme\n> We fix pipes.\n## Pages\n" + [1, 2, 3].map((i) => `- [P${i}](https://a.com/${i})`).join("\n") + "\n## More\n" + [4, 5].map((i) => `- [P${i}](https://a.com/${i})`).join("\n");
    expect(validateLlmsTxt(five).score).toBe(70);
    expect(validateLlmsTxt(five, true).score).toBe(90);
    expect(validateLlmsTxt(five + "\n## Contact\n" + [6, 7, 8, 9, 10].map((i) => `- [P${i}](https://a.com/${i})`).join("\n"), true).score).toBe(100);
  });
  it("suggests a file that is valid and reaches the covering tier from a site's own pages", () => {
    const t = suggestLlmsTxt("Acme", "Plumbers in Pune.", [1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({ url: `https://a.com/${i}`, title: `Page ${i}` })));
    expect(validateLlmsTxt(t).formatValid).toBe(true);
    expect(validateLlmsTxt(t).score).toBe(70);
  });
});

describe("citability", () => {
  const good = `<h2>What does a root canal cost in Pune?</h2><p>A root canal in Pune costs between 3,500 and 9,000 rupees depending on the tooth and the dentist. Smile Dental Clinic charges 4,500 rupees for front teeth and 7,500 rupees for molars, and the price includes the X-ray and one follow-up visit. Most patients finish treatment in two visits spaced a week apart. According to the Indian Dental Association, 85% of treatments last more than ten years. Smile Dental Clinic has treated over 2,000 patients since 2012, and the clinic explains the full price before starting any work so there are no surprises on the final bill.</p>`;
  const bad = `<h2>Welcome</h2><p>We are passionate about high-quality, state-of-the-art service. This is what we do. It is the best. Click here to read more about it. They love it and it is great and we think you will too so please contact us soon.</p>`;
  it("cuts a page into passages at its headings and ignores menus and scripts (the skill's rules are checked exactly in parity.test.ts)", () => {
    const html = `<nav><p>${"menu ".repeat(40)}</p></nav><script>var a = "${"x ".repeat(40)}"</script>${good}${bad}`;
    const blocks = extractBlocks(html);
    expect(blocks).toHaveLength(2);
    expect(blocks[0].heading).toMatch(/root canal/);
    expect(extractBlocks("<p>Words before any heading appear under Introduction in a passage that is long enough to count as a passage by itself.</p>")[0].heading).toBe("Introduction");
  });
  it("scores an answer-shaped passage far above vague marketing text, within each part's cap", () => {
    const [g, b] = extractBlocks(good + bad).map((x) => scorePassage(x.scoreText, x.heading));
    expect(g.total).toBeGreaterThan(b.total + 15);
    for (const s of [g, b]) { expect(s.answer).toBeLessThanOrEqual(30); expect(s.selfContained).toBeLessThanOrEqual(25); expect(s.structure).toBeLessThanOrEqual(20); expect(s.statistics).toBeLessThanOrEqual(15); expect(s.unique).toBeLessThanOrEqual(10); }
    expect(g.statistics).toBeGreaterThan(b.statistics);
  });
  it("gives a page the mean of its best five passages, and null when there is no text", () => {
    expect(scorePage("<html><body><p>hi</p></body></html>", "/").score).toBeNull();
    const p = scorePage(good + bad, "/");
    expect(p.passages).toHaveLength(2);
    expect(p.score).toBeCloseTo((p.passages[0].score + p.passages[1].score) / 2, 1);
  });
});

describe("scoring", () => {
  it("weights the six categories to 1", () => {
    expect(Object.values(CATEGORY_WEIGHT).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
  });
  it("counts pass 1, warn 0.5, fail 0, and leaves unknown out entirely", () => {
    expect(scoreOf([chk({ id: "a" }), chk({ id: "b", status: "fail" })])).toBe(50);
    expect(scoreOf([chk({ id: "a", status: "warn" })])).toBe(50);
    expect(scoreOf([chk({ id: "a" }), chk({ id: "b", status: "unknown" })])).toBe(100);
    expect(scoreOf([chk({ id: "a", status: "unknown" })])).toBeNull();
  });
  it("weights checks inside a category", () => {
    expect(scoreOf([chk({ id: "a", weight: 3 }), chk({ id: "b", status: "fail", weight: 1 })])).toBe(75);
  });
  it("makes the GEO score from the measured categories only, and SEO and AEO from the tags", () => {
    const s = scoreAll([
      chk({ id: "t", category: "technical", tags: ["seo"] }), chk({ id: "s", category: "schema", status: "fail", tags: ["seo", "aeo", "geo"] }), chk({ id: "e", category: "eeat", status: "unknown", tags: ["geo"] }),
    ], { page: null, brand: null, crawler: null, llms: null });
    expect(s.categories.technical).toBe(100);
    expect(s.categories.schema).toBe(0);
    expect(s.categories.eeat).toBeNull();
    expect(s.categories.brand).toBeNull();
    expect(s.categories.citability).toBeNull(); // nothing measured for AI visibility
    expect(s.categories.platform).not.toBeNull(); // the mean of the five platform scores, which are made from the categories above
    expect(s.geo).toBe(Math.round((100 * 0.15 + 0 * 0.1 + s.categories.platform! * 0.1) / 0.35));
    expect(s.seo).toBe(50);
    expect(s.aeo).toBe(0);
    expect(scoreAll([], { page: null, brand: null, crawler: null, llms: null }).geo).toBeNull();
  });
  it("makes the first category the skill's AI Visibility score: citability 35, brand mentions 30, crawler access 25, llms.txt 10", () => {
    expect(scoreAll([], { page: 80, brand: 40, crawler: 100, llms: 50 }).categories.citability).toBe(Math.round(80 * 0.35 + 40 * 0.3 + 100 * 0.25 + 50 * 0.1));
    expect(scoreAll([], { page: 80, brand: null, crawler: 100, llms: 50 }).categories.citability).toBe(Math.round((80 * 0.35 + 100 * 0.25 + 50 * 0.1) / 0.7)); // unmeasured parts are left out, not counted as zero
    expect(scoreAll([], { page: 60, brand: null, crawler: null, llms: null }).categories.citability).toBe(60);
  });
  it("reads the Brand Mention score only from evidence it can see", () => {
    expect(brandMention([], "not-checked")).toBeNull();
    expect(brandMention([], "not-found")).toBe(0);
    expect(brandMention(["https://www.youtube.com/@a", "https://linkedin.com/company/a"], "not-checked")).toBe(100); // profiles the site links; a missing link is not held against it
    expect(brandMention(["https://youtube.com/@a"], "not-found")).toBe(33);
    expect(brandMention([], "found")).toBe(100);
  });
  it("matches the skill's own worked example: its six sub-scores give about 25, the example prints 28 (within the plan's tolerance of 5)", () => {
    // examples/electron-srl.com-audit.json in the skill: ai_citability 18, brand 15, eeat 35, technical 38, schema 8, platform 35, geo_score 28.
    const w = CATEGORY_WEIGHT;
    const ours = Math.round(18 * w.citability + 15 * w.brand + 35 * w.eeat + 38 * w.technical + 8 * w.schema + 35 * w.platform);
    expect(ours).toBe(25);
    expect(Math.abs(ours - 28)).toBeLessThanOrEqual(5);
  });
  it("ranks the plan by tier then by impact x (6 - effort), flagging quick wins, and skips what passes or is unknown", () => {
    const a = buildActions([
      chk({ id: "pass" }), chk({ id: "unk", status: "unknown" }),
      chk({ id: "big", status: "fail", impact: 5, effort: 1 }), chk({ id: "hard", status: "fail", impact: 4, effort: 5 }), chk({ id: "small", status: "warn", impact: 2, effort: 1 }),
    ]);
    expect(a.map((x) => x.checkId)).toEqual(["big", "hard", "small"]);
    expect(a[0].tier).toBe("critical");
    expect(a[0].quickWin).toBe(true);
    expect(a[1].quickWin).toBe(false);
    expect(a[2].tier).toBe("low");
  });
});

describe("checks from facts", () => {
  const page = { url: "https://a.com/", status: 200, depth: 0, title: "Smile Dental Clinic in Pune", metaDescription: "x".repeat(120), h1: ["Smile Dental"], headings: [], words: 400, canonical: "https://a.com/", noindex: false, images: 4, imagesNoAlt: 0, questionHeadings: 3, schemaTypes: [], internalLinks: 8, phones: ["+9198"] };
  const base: Facts = {
    url: "https://a.com/", businessType: "local", home: { status: 200, words: 400, hasViewport: true, hasLang: true, clientOnly: false, outbound: [], text: "" }, pages: [page],
    technical: { httpToHttps: true, hostsAgree: true, missingPageStatus: 404, sitemapFound: true, sitemapUrls: 12, robotsFound: true, robotsBlocksAll: false, speed: 92 },
    robotsText: "User-agent: *\nAllow: /\nSitemap: https://a.com/s.xml\n", llmsFull: true, llmsText: "# A\n> x y z\n## P\n- [H](https://a.com/)\n- [A](https://a.com/a)\n- [B](https://a.com/b)\n## Q\n- [C](https://a.com/c)\n- [D](https://a.com/d)\n", schema: summarizeSchema([{ "@type": ["LocalBusiness", "WebSite", "FAQPage"], name: "A", telephone: "1", address: {} }]),
    citability: 70, passageStats: { passages: 10, answerLength: 5, withNumbers: 6 }, sameAs: ["https://facebook.com/a", "https://instagram.com/a", "https://g.page/a"], wikidata: "not-checked",
    trust: { about: true, contact: true, policy: true, author: true, dates: true, reviews: true, sources: 3 },
  };
  const byId = (checks: Check[], id: string) => checks.find((c) => c.id === id)!;
  it("passes a healthy site and has every check tagged with at least one view", () => {
    const checks = buildChecks(base);
    expect(checks.length).toBeGreaterThan(30);
    for (const c of checks) expect(c.tags.length, c.id).toBeGreaterThan(0);
    expect(new Set(checks.map((c) => c.id)).size).toBe(checks.length);
    for (const id of ["https", "ssr", "mobile", "speed", "sitemap", "robots", "titles", "schema-org", "ai-crawlers", "llms-txt", "citability", "about", "same-as"]) expect(byId(checks, id).status, id).toBe("pass");
    expect(scoreAll(checks, { page: 70, brand: 100, crawler: 100, llms: 90 }).geo!).toBeGreaterThan(70);
  });
  it("fails the things that hold a site back, with a fix for each", () => {
    const checks = buildChecks({ ...base, home: { ...base.home!, words: 5, hasViewport: false, clientOnly: true }, robotsText: "User-agent: *\nDisallow: /\n", llmsText: null, schema: summarizeSchema([]), trust: { ...base.trust, about: false, contact: false } });
    for (const id of ["ssr", "mobile", "ai-crawlers", "llms-txt", "schema-any", "about", "contact"]) { const c = byId(checks, id); expect(c.status, id).toBe("fail"); expect(c.fix.length, id).toBeGreaterThan(10); }
  });
  it("marks what could not be read as unknown, never as a failure", () => {
    const checks = buildChecks({ ...base, home: null, pages: [], technical: null, robotsText: null, llmsText: null, citability: null, passageStats: { passages: 0, answerLength: 0, withNumbers: 0 } });
    for (const id of ["ssr", "mobile", "speed", "sitemap", "robots", "titles", "schema-any", "ai-crawlers", "citability", "about", "same-as"]) expect(byId(checks, id).status, id).toBe("unknown");
    expect(byId(checks, "wikidata").status).toBe("unknown");
    expect(byId(checks, "ssr").fix).toBe("");
  });
});

describe("business type and missing schema", () => {
  it("detects the kind of business", () => {
    expect(detectBusinessType("", ["Dentist"], false)).toBe("local");
    expect(detectBusinessType("add to cart and free shipping", [], false)).toBe("ecommerce");
    expect(detectBusinessType("start your free trial, see pricing plans", [], false)).toBe("saas");
    expect(detectBusinessType("nothing special", [], false)).toBe("other");
  });
  it("lists the schema types worth adding for that kind", () => {
    expect(missingSchema("local", ["Organization"], false)).toEqual(["WebSite", "FAQPage", "LocalBusiness"]);
    expect(missingSchema("saas", ["Organization", "WebSite", "SoftwareApplication"], true)).toEqual([]);
  });
});

describe("report", () => {
  const scan = {
    id: "s1", createdAt: Date.UTC(2026, 10, 17), status: "ready", percent: 100, stage: "Done", depth: "quick", url: "https://a.com/", host: "a.com", businessType: "local",
    scores: scoreAll([chk({ id: "a", status: "fail", impact: 5 })], { page: null, brand: null, crawler: null, llms: null }), checks: [], actions: buildActions([chk({ id: "a", status: "fail", impact: 5, label: "Robots" })]), pages: [], passages: { best: [], weakest: [] },
    crawlers: crawlerReport("User-agent: *\nAllow: /\n").rows, llmsTxt: { present: false, score: 0, issues: [], suggested: "" }, schema: { found: [], missing: ["LocalBusiness"] }, brand: { sameAs: [], wikidata: "not-checked" },
    notMeasured: ["Speed: not read"], summary: "a.com has real gaps.", topOpportunities: ["Robots: fix it"],
  } as SeoScan;
  it("writes Markdown with the scores, plan and an honest closing line, and a short text for sharing", () => {
    const md = reportMarkdown(scan);
    expect(md).toContain("# SEO, AEO & GEO report: a.com");
    expect(md).toContain("### Critical");
    expect(md).toContain("Not measured");
    expect(md).toMatch(/not a promise/);
    expect(summaryText(scan)).toContain("a.com:");
  });
});

describe("the suggested llms.txt", () => {
  it("shows entities as the characters they stand for, and lists each page once", () => {
    const t = suggestLlmsTxt("About Python&trade;", "The official home of Python&reg; &amp; friends", [
      { url: "https://a.com/about/", title: "About Python&trade; | Python.org" }, { url: "https://a.com/about", title: "About Python&trade; | Python.org" }, { url: "https://a.com/jobs", title: "Jobs" },
    ]);
    expect(t).not.toMatch(/&[a-z]+;/);
    expect(t).toContain("# About Python™");
    expect(t).toContain("> The official home of Python® & friends");
    expect((t.match(/\(https:\/\/a\.com\/about\/?\)/g) ?? []).length).toBe(1);
  });
});
