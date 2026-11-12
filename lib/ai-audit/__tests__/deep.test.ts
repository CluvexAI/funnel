import { describe, expect, it } from "vitest";
import { type CrawledPage, jsonLdNodes, parsePage, parsePageSpeed, parseRobots, parseSitemap, summarizeSchema, type CrawlResult, type TechnicalResult } from "../crawl";
import { aeoChecks, buildDeep, daysSince, extractKeywords, gmbChecks, scoreChecks, seoChecks, structureChecks, technicalChecks, type Check } from "../deep";
import { emptyFacts } from "../analyze";
import { gbpFrom } from "../signals";
import { profileFor } from "../profiles";

const HOME = `<html><head><title>Anushree's Fine Dine | Family Restaurant in Badlapur</title>
<meta name="description" content="Family restaurant in Badlapur serving North Indian food, party bookings and home delivery.">
<link rel="canonical" href="https://fine.example/">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Restaurant","name":"Anushree's Fine Dine","address":{"streetAddress":"MG Road"},"telephone":"+91 98310 12129","url":"https://fine.example/"}]}</script></head>
<body><h1>Family restaurant in Badlapur</h1><h2>Our menu</h2><h2>How much does a party booking cost?</h2><h3>Do you deliver?</h3>
<img src="a.jpg" alt="Dining hall"><img src="b.jpg">
<a href="/menu">Menu</a><a href="/about/">About</a><a href="https://www.fine.example/reservations?x=1#top">Book</a><a href="/photo.jpg">pic</a><a href="https://other.com/">x</a><a href="tel:+919831012129">Call</a>
<p>${"Fresh North Indian food in Badlapur. ".repeat(40)}</p></body></html>`;

const page = (over: Partial<CrawledPage> = {}): CrawledPage => ({ url: "https://fine.example/", status: 200, depth: 0, title: "T", metaDescription: "m", h1: ["h"], headings: [], words: 400, canonical: "x", noindex: false, images: 0, imagesNoAlt: 0, questionHeadings: 0, schemaTypes: [], internalLinks: 8, phones: [], ...over });
const crawlOf = (pages: CrawledPage[], more: Partial<CrawlResult> = {}): CrawlResult => ({ pages, schema: summarizeSchema([]), homeText: "Fine Dine in Badlapur", truncated: false, inbound: {}, ...more });
const tech = (over: Partial<TechnicalResult> = {}): TechnicalResult => ({ robots: { found: false }, sitemap: { found: false, urls: 0, isIndex: false, lastmodNewest: null, listUrls: [] }, llmsTxt: false, httpToHttps: null, hostsAgree: null, missingPageStatus: null, speed: null, ...over });
const status = (cs: Check[], id: string) => cs.find((c) => c.id === id)?.status;

describe("page parsing", () => {
  const { page: p, links, nodes } = parsePage(HOME, "https://fine.example/", 200, 0);
  it("reads the facts a search engine reads", () => {
    expect(p.title).toMatch(/Family Restaurant in Badlapur/);
    expect(p.h1).toEqual(["Family restaurant in Badlapur"]);
    expect(p.canonical).toBe("https://fine.example/");
    expect(p.images).toBe(2);
    expect(p.imagesNoAlt).toBe(1);
    expect(p.questionHeadings).toBe(2);
    expect(p.phones).toEqual(["+919831012129"]);
    expect(p.words).toBeGreaterThan(150);
  });
  it("keeps only the site's own pages, without query, hash, files or other sites", () => {
    expect(links.sort()).toEqual(["https://fine.example/about", "https://fine.example/menu", "https://www.fine.example/reservations"]);
  });
  it("reads structured data, including @graph, and what is missing from it", () => {
    expect(nodes.length).toBe(2);
    const s = summarizeSchema(nodes);
    expect(s.business).toMatchObject({ type: "Restaurant", name: true, address: true, phone: true, hours: false, geo: false, sameAs: false });
    expect(s.faq).toBe(false);
    expect(jsonLdNodes("<script type='application/ld+json'>{broken</script>")).toEqual([]);
  });
});

describe("robots, sitemap, speed", () => {
  it("finds blocked AI bots and a fully closed site", () => {
    const r = parseRobots("User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin\nSitemap: https://fine.example/sitemap.xml");
    expect(r.ai.GPTBot).toBe("blocked");
    expect(r.ai.ClaudeBot).toBe("allowed");
    expect(r.blocksAll).toBe(false);
    expect(r.sitemaps).toEqual(["https://fine.example/sitemap.xml"]);
    expect(r.disallow).toEqual(["/admin"]);
    expect(parseRobots("User-agent: *\nDisallow: /").blocksAll).toBe(true);
    expect(parseRobots("User-agent: *\nDisallow: /\nAllow: /").blocksAll).toBe(false);
    expect(parseRobots("User-agent: *\nDisallow: /").ai.PerplexityBot).toBe("blocked");
  });
  it("reads a sitemap and a sitemap index", () => {
    const m = parseSitemap("<urlset><url><loc>https://a.com/</loc><lastmod>2026-10-01</lastmod></url><url><loc>https://a.com/menu</loc></url></urlset>");
    expect(m.urls).toHaveLength(2);
    expect(m.isIndex).toBe(false);
    expect(m.lastmodNewest).toBe(Date.parse("2026-10-01"));
    expect(parseSitemap("<sitemapindex><sitemap><loc>https://a.com/s1.xml</loc></sitemap></sitemapindex>").isIndex).toBe(true);
  });
  it("reads Google's speed test", () => {
    const s = parsePageSpeed({ lighthouseResult: { categories: { performance: { score: 0.42 } }, audits: { "largest-contentful-paint": { numericValue: 4812.4 }, "cumulative-layout-shift": { numericValue: 0.1234 } } }, loadingExperience: { overall_category: "SLOW" } });
    expect(s).toMatchObject({ performance: 42, lcpMs: 4812, cls: 0.123, field: "SLOW" });
    expect(parsePageSpeed({})).toBeNull();
  });
});

describe("scoring", () => {
  it("counts pass 1, warn half, fail 0, ignores unknown, and has no score when nothing was measured", () => {
    const c = (status: Check["status"], weight?: number): Check => ({ id: "x", label: "x", status, detail: "", fix: "", ...(weight ? { weight } : {}) });
    expect(scoreChecks([c("pass"), c("fail")])).toBe(50);
    expect(scoreChecks([c("pass"), c("warn"), c("unknown")])).toBe(75);
    expect(scoreChecks([c("pass"), c("fail", 0.5)])).toBe(67);
    expect(scoreChecks([c("unknown")])).toBeNull();
    expect(scoreChecks([])).toBeNull();
  });
  it("reads review ages", () => {
    expect(daysSince("2 weeks ago")).toBe(14);
    expect(daysSince("a month ago")).toBe(30);
    expect(daysSince("Edited a year ago")).toBe(365);
    expect(daysSince("yesterday")).toBe(1);
    expect(daysSince("sometime")).toBeNull();
  });
});

describe("technical and structure", () => {
  it("flags a site closed to crawlers, no sitemap, soft 404s and a missing https redirect", () => {
    const c = technicalChecks(tech({ robots: { found: true, blocksAll: true, sitemaps: [], disallow: [], ai: {} }, httpToHttps: false, missingPageStatus: 200, hostsAgree: false }), crawlOf([page()]));
    expect(status(c, "robots")).toBe("fail");
    expect(status(c, "sitemap")).toBe("fail");
    expect(status(c, "https-redirect")).toBe("fail");
    expect(status(c, "404")).toBe("warn");
    expect(status(c, "hosts")).toBe("warn");
    expect(status(c, "speed")).toBe("unknown");
  });
  it("passes a healthy site and finds broken and noindex pages", () => {
    const good = technicalChecks(tech({ robots: { found: true, blocksAll: false, sitemaps: [], disallow: [], ai: {} }, sitemap: { found: true, urls: 9, isIndex: false, lastmodNewest: null, listUrls: [] }, httpToHttps: true, missingPageStatus: 404, speed: { performance: 95, lcpMs: 1800, cls: 0.02, tbtMs: 10, fcpMs: 900, field: "" } }), crawlOf([page(), page({ url: "https://fine.example/menu", depth: 1 })]));
    expect(good.filter((c) => c.status === "fail")).toEqual([]);
    const bad = technicalChecks(null, crawlOf([page({ noindex: true }), page({ url: "https://fine.example/old", status: 404, depth: 1 })]));
    expect(status(bad, "broken")).toBe("fail");
    expect(status(bad, "noindex")).toBe("fail");
  });
  it("checks for the pages this trade needs, and does not call it missing when the crawl was cut short", () => {
    const food = profileFor("Restaurant");
    const bare = crawlOf([page({ url: "https://fine.example/", title: "Home" })]);
    expect(status(structureChecks(bare, null, food), "expected")).toBe("fail");
    expect(status(structureChecks({ ...bare, truncated: true }, null, food), "expected")).toBe("warn");
    const full = crawlOf([page(), page({ url: "https://fine.example/menu" }), page({ url: "https://fine.example/reservations" }), page({ url: "https://fine.example/gallery" }), page({ url: "https://fine.example/contact" }), page({ url: "https://fine.example/offers" })]);
    expect(status(structureChecks(full, null, food), "expected")).toBe("pass");
  });
  it("finds thin pages and orphans only when the whole site was read", () => {
    const c = crawlOf([page(), page({ url: "https://fine.example/menu", words: 40 })], { inbound: { "https://fine.example/menu": 1 } });
    const t = tech({ sitemap: { found: true, urls: 3, isIndex: false, lastmodNewest: null, listUrls: ["https://fine.example/", "https://fine.example/menu", "https://fine.example/secret"] } });
    const out = structureChecks(c, t, profileFor("x"));
    expect(status(out, "thin")).toBe("warn");
    expect(out.find((x) => x.id === "orphans")?.detail).toMatch(/secret/);
    expect(structureChecks({ ...c, truncated: true }, t, profileFor("x")).some((x) => x.id === "orphans")).toBe(false);
  });
});

describe("SEO and keywords", () => {
  const biz = { name: "Anushree's Fine Dine", website: "https://fine.example", city: "Badlapur", category: "Restaurant" };
  it("checks titles, headings, alt text and the city", () => {
    const c = seoChecks(crawlOf([page({ title: "Home", h1: [], images: 4, imagesNoAlt: 4 }), page({ url: "https://fine.example/m", title: "Home", metaDescription: "", h1: [] })]), biz, undefined);
    expect(status(c, "titles")).toBe("pass");
    expect(status(c, "dup-titles")).toBe("warn");
    expect(status(c, "meta")).toBe("warn");
    expect(status(c, "h1")).toBe("fail");
    expect(status(c, "alt")).toBe("fail");
    expect(status(c, "local-title")).toBe("warn");
  });
  it("uses Google keyword counts when DataForSEO gave them", () => {
    const seo = { domain: "fine.example", totalKeywords: 0, top: [], inTop3: 0, inTop10: 0, estimatedTraffic: 0, backlinks: 3, referringDomains: 1, domainStrength: 5, spamScore: 0, problems: [] };
    expect(status(seoChecks(null, biz, seo), "google-keywords")).toBe("fail");
  });
  it("lists what the site is about, leaves out the business name, and attaches Google positions", () => {
    const pages = [page({ title: "Family Restaurant in Badlapur | Anushree's Fine Dine", h1: ["Family restaurant in Badlapur"], headings: ["Party booking in Badlapur"] }), page({ url: "https://fine.example/menu", title: "Menu - North Indian food", h1: ["Our menu"] })];
    const seo = { domain: "d", totalKeywords: 5, top: [{ keyword: "family restaurant in badlapur", position: 4, volume: 90 }], inTop3: 0, inTop10: 1, estimatedTraffic: 5, backlinks: 1, referringDomains: 1, domainStrength: 10, spamScore: 0, problems: [] };
    const k = extractKeywords(pages, ["Restaurant"], "Anushree's Fine Dine", seo);
    expect(k.map((x) => x.term)).toContain("family restaurant");
    expect(k.some((x) => /anushree|dine/.test(x.term))).toBe(false);
    expect(k.find((x) => x.term === "family restaurant")).toMatchObject({ inTitle: true, inH1: true, position: 4 });
  });
});

describe("AI-search readiness", () => {
  const biz = { name: "Anushree's Fine Dine", website: "https://fine.example", city: "Badlapur", category: "Restaurant", phone: "098310 12129" };
  const food = profileFor("Restaurant");
  const home = parsePage(HOME, "https://fine.example/", 200, 0);
  const crawl = crawlOf([home.page], { schema: summarizeSchema(home.nodes), homeText: home.text });
  const facts = { ...emptyFacts("https://fine.example/", ""), socialLinks: [] as string[] };
  it("flags blocked AI crawlers, missing llms.txt, incomplete schema, and no proof pages", () => {
    const t = tech({ robots: { found: true, blocksAll: false, sitemaps: [], disallow: [], ai: { GPTBot: "blocked", ClaudeBot: "allowed", PerplexityBot: "allowed", "Google-Extended": "allowed", "OAI-SearchBot": "blocked" } } });
    const c = aeoChecks(crawl, t, facts, biz, undefined, food);
    expect(status(c, "ai-bots")).toBe("fail");
    expect(c.find((x) => x.id === "ai-bots")?.detail).toMatch(/GPTBot/);
    expect(status(c, "llms")).toBe("warn");
    expect(status(c, "schema")).toBe("fail");
    expect(c.find((x) => x.id === "schema")?.detail).toMatch(/opening hours/);
    expect(status(c, "faq")).toBe("warn");
    expect(status(c, "nap")).toBe("pass");
    expect(status(c, "entity")).toBe("pass");
    expect(status(c, "sameas")).toBe("fail");
    expect(status(c, "trust")).toBe("fail");
  });
  it("catches a phone number that differs from the Google listing", () => {
    expect(status(aeoChecks(crawl, null, facts, { ...biz, phone: "99999 11111" }, undefined, food), "nap")).toBe("fail");
  });
});

describe("Google Business Profile", () => {
  const biz = { name: "X", website: "", city: "Badlapur", category: "Restaurant" };
  it("is empty when the profile could not be read", () => {
    expect(gmbChecks(undefined, biz, profileFor("Restaurant"), [])).toEqual([]);
    expect(gmbChecks(gbpFrom(undefined), biz, profileFor("Restaurant"), [])).toEqual([]);
  });
  it("judges rating, reviews against competitors, recency, photos and the links a restaurant needs", () => {
    const g = gbpFrom({ review_rating: "4.7", review_count: "40", reviews_per_rating: '{"1":10,"2":10,"3":0,"4":10,"5":10}', user_reviews: '[{"Rating":5,"When":"8 months ago","Description":"ok"}]', open_hours: '{"Mon":["9-5"]}', phone: "1", website: "", categories: '["Restaurant"]', images: '[{"image":"https://x/1.jpg"}]', menu: "" });
    const rivals = [{ reviews: 300 }, { reviews: 100 }] as never;
    const c = gmbChecks(g, biz, profileFor("Restaurant"), rivals);
    expect(status(c, "rating")).toBe("pass");
    expect(status(c, "review-count")).toBe("fail");
    expect(status(c, "recency")).toBe("fail");
    expect(status(c, "unhappy")).toBe("fail");
    expect(status(c, "website")).toBe("fail");
    expect(status(c, "photos")).toBe("warn");
    expect(status(c, "food-links")).toBe("fail");
    expect(status(gmbChecks(g, biz, profileFor("Dental clinic"), rivals), "food-links")).toBeUndefined();
  });
});

describe("the whole deep audit", () => {
  it("says there is no website instead of inventing scores, and still audits the Google profile", () => {
    const g = gbpFrom({ review_rating: "4.7", review_count: "133", open_hours: '{"Mon":["9-5"]}', phone: "1", categories: '["Restaurant"]' });
    const d = buildDeep({ biz: { name: "Anushree's Fine Dine", website: "", city: "Badlapur", category: "Restaurant" }, facts: emptyFacts("", "no site"), crawl: null, tech: null, signals: { gbp: g }, competitors: [] });
    expect(d.trade).toBe("food");
    expect(d.sections.aeo.score).toBe(0);
    expect(d.sections.seo.score).toBe(0);
    expect(d.sections.technical.score).toBeNull();
    expect(d.sections.structure.score).toBeNull();
    expect(d.sections.gmb.score).not.toBeNull();
    expect(d.notes.technical).toMatch(/could not be measured/);
    expect(d.keywords).toEqual([]);
  });
  it("builds every section for a site that was read", () => {
    const home = parsePage(HOME, "https://fine.example/", 200, 0);
    const crawl = crawlOf([home.page], { schema: summarizeSchema(home.nodes), homeText: home.text });
    const d = buildDeep({ biz: { name: "Anushree's Fine Dine", website: "https://fine.example", city: "Badlapur", category: "Restaurant" }, facts: emptyFacts("https://fine.example/", ""), crawl, tech: tech(), signals: {}, competitors: [] });
    expect(d.sections.seo.score).not.toBeNull();
    expect(d.sections.aeo.score).not.toBeNull();
    expect(d.pages[0]).toMatchObject({ path: "/", status: 200 });
    expect(d.keywords.length).toBeGreaterThan(0);
    expect(d.content[0].path).toBe("/");
  });
});
