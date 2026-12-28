// The full site crawl: it follows a site's own links (never other sites, never the same page twice), lists what to fix, can be stopped partway and carried on from
// what was saved, tells a new crawl what changed since the last one, and fails plainly when the site cannot be reached. A fake website answers: no network.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "seo-crawl-"));
process.env.SEO_GEO_CRAWLS_PATH = path.join(dir, "crawls.json");

import { deleteCrawl, findIssues, MAX_PAGES, readCrawl, runCrawlTick, startCrawl, stepCrawl, summary, type CrawlPage, type Getter } from "../crawl";

const WORDS = Array.from({ length: 200 }, (_, i) => `word${i}`).join(" ");
const html = (o: { title?: string; desc?: string; h1?: number; links?: string[]; noindex?: boolean; text?: string; img?: boolean } = {}) =>
  `<!doctype html><html><head>${o.title === undefined ? "" : `<title>${o.title}</title>`}${o.desc ? `<meta name="description" content="${o.desc}">` : ""}${o.noindex ? '<meta name="robots" content="noindex">' : ""}</head><body>${"<h1>Heading</h1>".repeat(o.h1 ?? 1)}<p>${o.text ?? WORDS}</p>${o.img ? '<img src="/x.png">' : ""}${(o.links ?? []).map((l) => `<a href="${l}">link</a>`).join(" ")}</body></html>`;

type Page = { body: string; status?: number; ms?: number; redirects?: number; type?: string };
function site(pages: Record<string, Page>, sitemap?: string[]): Getter & { hits: string[] } {
  const hits: string[] = [];
  const get = (async (url: string) => {
    hits.push(url);
    const u = new URL(url);
    if (u.pathname === "/sitemap.xml") return sitemap ? { status: 200, contentType: "application/xml", body: sitemap.map((s) => `<loc>https://shop.test${s}</loc>`).join(""), finalUrl: url, ms: 20, redirects: 0 } : { status: 404, contentType: "text/html", body: "", finalUrl: url, ms: 20, redirects: 0 };
    const p = pages[u.pathname];
    if (!p) return { status: 404, contentType: "text/html", body: "not found", finalUrl: url, ms: 30, redirects: 0 };
    return { status: p.status ?? 200, contentType: p.type ?? "text/html", body: p.body, finalUrl: p.redirects ? `${url}?final=1` : url, ms: p.ms ?? 80, redirects: p.redirects ?? 0 };
  }) as Getter & { hits: string[] };
  get.hits = hits;
  return get;
}

const PAGES: Record<string, Page> = {
  "/": { body: html({ title: "Shop home: handmade soap and candles", desc: "Handmade soap.", links: ["/a", "/b", "/c", "/gone", "/slow", "/r", "/a", "https://other.test/x", "/file.pdf", "mailto:x@y.z"] }) },
  "/a": { body: html({ title: "Soap bars: lavender and rose from Pune", desc: "Our soap bars.", links: ["/b", "/"] }) },
  "/b": { body: html({ title: "Soap bars: lavender and rose from Pune", links: ["/"] }) },
  "/c": { body: html({ title: "", h1: 2, noindex: true, text: "tiny", img: true }) },
  "/slow": { body: html({ title: "Slow page about candles and wax", desc: "Candles." }), ms: 4200 },
  "/r": { body: html({ title: "Redirected page about gift boxes", desc: "Gift boxes." }), redirects: 2 },
  "/orphan": { body: html({ title: "A page nothing links to at all", desc: "Orphan." }) },
};

async function run(get: Getter, url = "https://shop.test/", max = 100) {
  const s = startCrawl(url, max);
  if (!s.ok) throw new Error(s.error);
  let c = s.crawl, guard = 0;
  while (c.status === "running" && guard++ < 50) c = (await stepCrawl(c.id, { get, pauseMs: 0 }))!;
  return c;
}

describe("starting", () => {
  it("refuses an address that is not a public website, keeps the page cap in range, and does not run the same site twice", () => {
    expect(startCrawl("http://localhost:3000").ok).toBe(false);
    expect(startCrawl("http://192.168.1.5/").ok).toBe(false);
    const a = startCrawl("https://start.test/", 99999);
    if (!a.ok) throw new Error(a.error);
    expect(a.crawl.maxPages).toBe(MAX_PAGES);
    const again = startCrawl("https://www.start.test/x");
    expect(again).toMatchObject({ ok: false, error: expect.stringMatching(/already being crawled/) });
    deleteCrawl(a.crawl.id);
  });
});

describe("crawling", () => {
  it("follows the site's own links once each, ignores other sites, files and mail links, and lists what to fix", async () => {
    const get = site(PAGES, ["/orphan", "/a"]);
    const c = await run(get);
    expect(c.status).toBe("done");
    const urls = c.pages.map((p) => p.url).sort();
    expect(urls).toEqual(["https://shop.test/", "https://shop.test/a", "https://shop.test/b", "https://shop.test/c", "https://shop.test/gone", "https://shop.test/orphan", "https://shop.test/r", "https://shop.test/slow"].sort());
    expect(get.hits.filter((h) => h.endsWith("/a"))).toHaveLength(1);
    expect(get.hits.some((h) => h.includes("other.test") || h.endsWith(".pdf") || h.startsWith("mailto"))).toBe(false);
    const has = (code: string, url: string) => c.issues.some((i) => i.code === code && i.url === url);
    expect(has("broken", "https://shop.test/gone")).toBe(true);
    expect(has("missing-title", "https://shop.test/c")).toBe(true);
    expect(has("multiple-h1", "https://shop.test/c")).toBe(true);
    expect(has("noindex", "https://shop.test/c")).toBe(true);
    expect(has("thin-content", "https://shop.test/c")).toBe(true);
    expect(has("images-no-alt", "https://shop.test/c")).toBe(true);
    expect(has("duplicate-title", "https://shop.test/a") && has("duplicate-title", "https://shop.test/b")).toBe(true);
    expect(has("missing-description", "https://shop.test/b")).toBe(true);
    expect(has("slow", "https://shop.test/slow")).toBe(true);
    expect(has("redirects", "https://shop.test/r")).toBe(true);
    expect(has("orphan", "https://shop.test/orphan")).toBe(true);
    expect(has("orphan", "https://shop.test/a")).toBe(false); // listed in the sitemap but linked from the home page
    expect(c.issues[0].severity).toBe("high");
    // A page counts once per page that links to it: the home page links to /a twice, which counts once; /b is linked from the home page and from /a.
    expect(c.pages.find((p) => p.url === "https://shop.test/a")!.inlinks).toBe(1);
    expect(c.pages.find((p) => p.url === "https://shop.test/b")!.inlinks).toBe(2);
  });

  it("stops at the page cap", async () => {
    const c = await run(site(PAGES), "https://shop.test/", 10);
    expect(c.pages.length).toBeLessThanOrEqual(10);
    const tiny = startCrawl("https://cap.test/", 10);
    if (!tiny.ok) throw new Error(tiny.error);
    const many: Record<string, Page> = { "/": { body: html({ title: "Home page of the capped site", desc: "x", links: Array.from({ length: 40 }, (_, i) => `/p${i}`) }) } };
    for (let i = 0; i < 40; i++) many[`/p${i}`] = { body: html({ title: `Page number ${i} of the capped site`, desc: `d${i}` }) };
    let cc = tiny.crawl, g = 0;
    while (cc.status === "running" && g++ < 20) cc = (await stepCrawl(cc.id, { get: site(many), pauseMs: 0 }))!;
    expect(cc.status).toBe("done");
    expect(cc.pages).toHaveLength(10);
  });

  it("can be stopped partway and carried on from what was saved", async () => {
    const get = site(PAGES);
    const s = startCrawl("https://resume.test/", 100);
    if (!s.ok) throw new Error(s.error);
    const resumeGet: Getter = (u) => get(u.replace("resume.test", "shop.test")).then((r) => r && { ...r, finalUrl: r.finalUrl.replace("shop.test", "resume.test") });
    await stepCrawl(s.crawl.id, { get: resumeGet, maxFetches: 2, pauseMs: 0 });
    const half = readCrawl(s.crawl.id)!; // read back from the saved document, as a restarted server would
    expect(half.status).toBe("running");
    expect(half.pages).toHaveLength(2);
    expect(half.queue.length).toBeGreaterThan(0);
    let c = half, g = 0;
    while (c.status === "running" && g++ < 50) c = (await stepCrawl(c.id, { get: resumeGet, maxFetches: 2, pauseMs: 0 }))!;
    expect(c.status).toBe("done");
    expect(new Set(c.pages.map((p) => p.url)).size).toBe(c.pages.length); // nothing read twice across the restart
    expect(c.pages.length).toBeGreaterThanOrEqual(7);
  });

  it("is carried on by the cron tick when nobody is watching", async () => {
    const s = startCrawl("https://tick.test/", 100);
    if (!s.ok) throw new Error(s.error);
    const get: Getter = (u) => site(PAGES)(u.replace("tick.test", "shop.test")).then((r) => r && { ...r, finalUrl: r.finalUrl.replace("shop.test", "tick.test") });
    for (let i = 0; i < 6 && readCrawl(s.crawl.id)!.status === "running"; i++) await runCrawlTick(Date.now(), get);
    expect(readCrawl(s.crawl.id)!.status).toBe("done");
  });

  it("says what is new and what is fixed since the last crawl of the same site", async () => {
    const first = await run(site(PAGES), "https://diff.test/");
    expect(first.diff).toBeUndefined();
    const fixed: Record<string, Page> = { ...PAGES, "/b": { body: html({ title: "Candle gift boxes and soap sets", desc: "Gift sets.", links: ["/"] }) }, "/new": { body: html({ title: "", links: [] }) }, "/": { body: html({ title: "Shop home: handmade soap and candles", desc: "Handmade soap.", links: ["/a", "/b", "/c", "/gone", "/slow", "/r", "/new"] }) } };
    const second = await run(site(fixed), "https://diff.test/");
    expect(second.diff).toBeTruthy();
    expect(second.diff!.fixedIssues).toBeGreaterThan(0); // the duplicate title and the missing description of /b
    expect(second.diff!.newIssues).toBeGreaterThan(0);   // /new has no title
    expect(second.issues.some((i) => i.code === "duplicate-title")).toBe(false);
  });

  it("fails plainly when the website cannot be reached", async () => {
    const down: Getter = async () => null;
    const c = await run(down, "https://down.test/");
    expect(c).toMatchObject({ status: "failed", error: "The website could not be reached." });
  });

  it("gives the browser progress and, once done, the page list, without the working queue", async () => {
    const c = await run(site(PAGES), "https://summary.test/");
    const s = summary(c) as Record<string, unknown>;
    expect(s.queue).toBeUndefined();
    expect(s.pagesRead).toBe(c.pages.length);
    expect(Array.isArray(s.pages)).toBe(true);
  });
});

describe("findIssues", () => {
  const page = (o: Partial<CrawlPage>): CrawlPage => ({ url: "https://a.test/p", status: 200, depth: 1, ms: 100, redirects: 0, finalUrl: "https://a.test/p", title: "A good page title for search", description: "d", h1: 1, words: 400, canonical: "", noindex: false, imagesNoAlt: 0, inlinks: 1, ...o });
  it("finds nothing wrong with a healthy page", () => expect(findIssues([page({})], "https://a.test/")).toEqual([]));
  it("reads a canonical that names another page, and a long title", () => {
    const codes = findIssues([page({ canonical: "https://a.test/other", title: "x".repeat(80) })], "https://a.test/").map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(["canonical-elsewhere", "title-length"]));
  });
  it("counts a server error and an unreachable page as high", () => {
    const r = findIssues([page({ status: 503 }), page({ url: "https://a.test/q", status: 0 })], "https://a.test/");
    expect(r.map((i) => [i.code, i.severity])).toEqual([["server-error", "high"], ["unreachable", "high"]]);
  });
});
