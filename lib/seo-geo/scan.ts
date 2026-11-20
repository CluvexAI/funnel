// The scan: reads a public website (home page, up to a few dozen pages, robots.txt, llms.txt, sitemap, speed), then turns what it found into
// checks and scores. Every fetch goes through safeFetchText (public hosts only, size and time caps) and any step may fail without failing the scan:
// what could not be read is left "unknown" and the report says so. No model is used; the numbers are deterministic.

import { checkTechnical, parsePage, summarizeSchema, type CrawledPage } from "@/lib/ai-audit/crawl";
import { normalizePublicUrl, safeFetchText } from "@/lib/net/safe-fetch";
import { judgeContent, writeSummary } from "./ai";
import { scorePage } from "./citability";
import { detectSsr } from "./ssr";
import { buildChecks, type Facts } from "./checks";
import { crawlerReport } from "./crawlers";
import { suggestLlmsTxt, validateLlmsTxt } from "./llmstxt";
import { brandMention, buildActions, scoreAll, summarise } from "./score";
import type { BusinessType, Passage, PageRow, SeoScan } from "./types";

export type ScanResult = Pick<SeoScan, "businessType" | "scores" | "checks" | "actions" | "pages" | "passages" | "crawlers" | "llmsTxt" | "schema" | "brand" | "notMeasured" | "summary" | "topOpportunities" | "host">;
type Progress = (percent: number, stage: string) => void;

const SOCIAL = /(facebook|instagram|linkedin|youtube|twitter|x)\.com|youtu\.be|g\.page|maps\.app\.goo\.gl|google\.[a-z.]+\/maps|wikipedia\.org|wikidata\.org|tiktok\.com|pinterest\.com|yelp\.com|trustpilot\.com/i;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const get = async (url: string, maxBytes = 1_500_000) => { try { return await safeFetchText(url, { timeoutMs: 12_000, maxBytes }); } catch { return null; } };
const hrefs = (html: string): string[] => [...html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"'#][^"']*)["']/gi)].map((m) => m[1]);

export function detectBusinessType(text: string, types: string[], hasPhoneAndAddress: boolean): BusinessType {
  const t = text.toLowerCase();
  const ty = types.join(" ").toLowerCase();
  if (/localbusiness|restaurant|dentist|gym|salon|store|clinic|physician|autorepair|plumber|electrician/.test(ty) || (hasPhoneAndAddress && /\b(open|hours|visit us|book (an )?appointment|near you)\b/.test(t))) return "local";
  if (/product|offer/.test(ty) || /\b(add to cart|checkout|free shipping|shop now)\b/.test(t)) return "ecommerce";
  if (/softwareapplication/.test(ty) || /\b(free trial|sign up|pricing plans|api|integrations|dashboard)\b/.test(t)) return "saas";
  if (/article|blogposting|newsarticle/.test(ty) || /\b(latest (posts|news|articles)|subscribe to our newsletter)\b/.test(t)) return "publisher";
  if (/\b(our clients|case studies|our agency|portfolio)\b/.test(t)) return "agency";
  return "other";
}

async function wikidataFound(name: string): Promise<"found" | "not-found" | "not-checked"> {
  if (name.trim().length < 3) return "not-checked";
  try {
    const r = await fetch(`https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(name)}&language=en&format=json&limit=5&origin=*`, { signal: AbortSignal.timeout(6000), cache: "no-store" });
    if (!r.ok) return "not-checked";
    const j = (await r.json()) as { search?: { label?: string }[] };
    return (j.search ?? []).some((e) => (e.label ?? "").toLowerCase() === name.trim().toLowerCase()) ? "found" : "not-found";
  } catch { return "not-checked"; }
}

export async function scanSite(input: string, depth: "quick" | "full", progress: Progress = () => {}): Promise<ScanResult> {
  const start = normalizePublicUrl(input);
  const origin = `${start.protocol}//${start.host}`;
  const maxPages = depth === "full" ? 25 : 10;
  progress(8, "Reading the home page");

  // 1. Crawl: breadth first from the home page, a short pause between pages.
  const pages: CrawledPage[] = [];
  const allPassages: Passage[] = [];
  const pageScores: number[] = [];
  const nodes: Record<string, unknown>[] = [];
  const outbound = new Set<string>(), internalHrefs = new Set<string>();
  let homeHtml = "", homeStatus = 0, homeText = "", homeUrl = start.toString();
  const queue = [{ url: start.toString(), depth: 0 }];
  const seen = new Set([start.toString()]);
  const deadline = Date.now() + 50_000;
  const host = start.hostname.replace(/^www\./, "");
  let trustHtml = "";
  while (queue.length && pages.length < maxPages && Date.now() < deadline) {
    const next = queue.shift()!;
    const res = await get(next.url);
    if (!res) { if (next.depth === 0) homeStatus = 0; continue; }
    const isHtml = /html/i.test(res.contentType) || /^\s*<(!doctype|html)/i.test(res.body);
    const parsed = isHtml && res.status < 400 ? parsePage(res.body, res.finalUrl, res.status, next.depth) : null;
    if (next.depth === 0) { homeStatus = res.status; homeUrl = res.finalUrl; if (isHtml) { homeHtml = res.body; homeText = parsed?.text ?? ""; } }
    if (!parsed) { pages.push({ url: res.finalUrl, status: res.status, depth: next.depth, title: "", metaDescription: "", h1: [], headings: [], words: 0, canonical: "", noindex: false, images: 0, imagesNoAlt: 0, questionHeadings: 0, schemaTypes: [], internalLinks: 0, phones: [] }); continue; }
    pages.push(parsed.page);
    nodes.push(...parsed.nodes);
    if (pages.length <= 12) trustHtml += ` ${res.body.slice(0, 120_000)}`;
    for (const h of hrefs(res.body)) {
      try {
        const u = new URL(h, res.finalUrl);
        if (!/^https?:$/.test(u.protocol)) continue;
        if (u.hostname.replace(/^www\./, "") === host) internalHrefs.add(u.pathname.toLowerCase());
        else outbound.add(u.toString());
      } catch { /* not a usable link */ }
    }
    const path = (() => { try { return new URL(res.finalUrl).pathname || "/"; } catch { return "/"; } })();
    const sc = scorePage(res.body, path);
    if (sc.score !== null) pageScores.push(sc.score);
    allPassages.push(...sc.passages);
    if (next.depth < 2) for (const l of parsed.links) if (!seen.has(l)) { seen.add(l); queue.push({ url: l, depth: next.depth + 1 }); }
    progress(8 + Math.round((pages.length / maxPages) * 40), `Read ${pages.length} page${pages.length > 1 ? "s" : ""}`);
    await sleep(100);
  }

  // 2. Files around the site, and speed.
  progress(52, "Checking robots.txt, sitemap and llms.txt");
  const [tech, robots, llms, llmsFullRes] = await Promise.all([
    checkTechnical(homeUrl, undefined, depth === "full").catch(() => null),
    get(`${origin}/robots.txt`, 100_000),
    get(`${origin}/llms.txt`, 100_000),
    get(`${origin}/llms-full.txt`, 20_000),
  ]);
  progress(70, "Looking at structured data and trust signals");
  const isText = (r: Awaited<ReturnType<typeof get>>) => !!r && r.status === 200 && !/html/i.test(r.contentType);
  const robotsText = isText(robots) ? robots!.body : robots ? (robots.status === 404 ? "" : null) : null;
  const llmsText = isText(llms) ? llms!.body : llms ? "" : null;
  const llmsFull = isText(llmsFullRes) && llmsFullRes!.body.trim().length > 10;

  const schema = summarizeSchema(nodes);
  const sameAs = [...new Set([
    ...nodes.flatMap((n) => { const s = n.sameAs; return (Array.isArray(s) ? s : [s]).filter((x): x is string => typeof x === "string"); }),
    ...[...outbound].filter((u) => SOCIAL.test(u)),
  ])].slice(0, 12);

  // 3. Trust signals from the pages' own links and text.
  const has = (re: RegExp) => [...internalHrefs].some((p) => re.test(p));
  const anyText = `${homeText} ${trustHtml}`;
  const trust = {
    about: has(/about|our-story|who-we-are|team/),
    contact: has(/contact|get-in-touch/) || pages.some((p) => p.phones.length > 0) || /mailto:/i.test(trustHtml),
    policy: has(/privacy|terms|policy|cookie/),
    author: /rel=["']author|itemprop=["']author|class=["'][^"']*\b(author|byline)\b|\b(written by|meet the (team|owner)|our (team|founder|owner)|founded by)\b/i.test(anyText) || nodes.some((n) => String(n["@type"]).includes("Person")),
    dates: /datePublished|dateModified|<time\b|\b(last updated|updated on|published on)\b/i.test(anyText),
    reviews: /testimonial|\b\d(\.\d)? ?(\/|out of) ?5\b|aggregateRating|customer reviews|\breviews?\b/i.test(anyText),
    sources: [...outbound].filter((u) => !SOCIAL.test(u)).length,
  };

  // 4. Brand lookup (full scans only).
  const title = pages[0]?.title ?? "";
  const brandName = title.split(/\s[|–—-]\s|\s·\s/)[0].trim() || host.split(".")[0];
  progress(78, depth === "full" ? "Checking the brand online" : "Scoring");
  const wikidata = depth === "full" ? await wikidataFound(brandName) : "not-checked";

  // 5. Facts → checks → scores (shared with the draft scan).
  const hasPhoneAndAddress = pages.some((p) => p.phones.length > 0) && /\b(street|road|st\.|ave|avenue|floor|suite|nagar|sector)\b/i.test(homeText);
  const businessType = detectBusinessType(homeText, schema.types, hasPhoneAndAddress);
  const homeOk = homeHtml !== "";
  progress(86, depth === "full" ? "Reviewing the content" : "Scoring");
  const judged = depth === "full" ? await judgeContent(homeText.slice(0, 5000), host) : null;
  const result = assemble({
    judgment: judged ? { scores: judged.judgment, why: judged.why } : undefined,
    host, brandName, businessType, pages, passages: allPassages, pageScores, schema, sameAs, wikidata, trust, robotsText, llmsText, llmsFull,
    home: homeOk || homeStatus ? { status: homeStatus, words: homeOk ? detectSsr(homeHtml).words : pages[0]?.words ?? 0, clientOnly: homeOk ? detectSsr(homeHtml).clientOnly : false, hasViewport: /<meta[^>]+name=["']viewport["']/i.test(homeHtml), hasLang: /<html[^>]+\blang\s*=\s*["'][a-z]/i.test(homeHtml), outbound: [...outbound].slice(0, 30), text: homeText.slice(0, 2000) } : null,
    url: homeUrl,
    technical: tech ? {
      httpToHttps: tech.httpToHttps, hostsAgree: tech.hostsAgree, missingPageStatus: tech.missingPageStatus, sitemapFound: tech.sitemap.found, sitemapUrls: tech.sitemap.urls,
      robotsFound: tech.robots.found, robotsBlocksAll: tech.robots.found ? tech.robots.blocksAll : false, speed: tech.speed?.performance ?? null,
    } : null,
    notes: depth === "quick" ? ["Google speed test, the brand lookup and the AI content review are only run in a full scan."] : [],
  });
  // A written summary from the AI writer when one is available; the built-in summary stays otherwise.
  if (depth === "full") {
    const w = await writeSummary(host, { geo: result.scores.geo, seo: result.scores.seo, aeo: result.scores.aeo }, result.actions.slice(0, 8).map((a) => ({ title: a.title, fix: a.fix })));
    if (w) return { ...result, summary: w.summary, topOpportunities: w.topOpportunities };
  }
  return result;
}

export interface AssembleInput {
  host: string; brandName: string; url: string; businessType: BusinessType; pages: CrawledPage[]; passages: Passage[]; pageScores: number[];
  schema: ReturnType<typeof summarizeSchema>; sameAs: string[]; wikidata: Facts["wikidata"]; trust: Facts["trust"]; robotsText: string | null; llmsText: string | null; llmsFull?: boolean;
  home: Facts["home"]; technical: Facts["technical"]; notes: string[]; judgment?: Facts["judgment"];
}

/** Everything after the reading: checks, scores, the plan, and the tables of the report. The same for a live scan and a draft scan. */
export function assemble(a: AssembleInput): ScanResult {
  const { pages, passages: allPassages } = a;
  const passageStats = {
    passages: allPassages.length,
    answerLength: allPassages.filter((p) => p.words >= 80 && p.words <= 220).length,
    withNumbers: allPassages.filter((p) => p.dims.statistics > 0).length,
  };
  const citability = a.pageScores.length ? Math.round((a.pageScores.reduce((x, y) => x + y, 0) / a.pageScores.length) * 10) / 10 : null;
  const facts: Facts = {
    url: a.url, businessType: a.businessType, home: a.home, pages, technical: a.technical, robotsText: a.robotsText, llmsText: a.llmsText, llmsFull: a.llmsFull,
    schema: a.schema, citability, passageStats, sameAs: a.sameAs, wikidata: a.wikidata, trust: a.trust, judgment: a.judgment,
  };
  const checks = buildChecks(facts);
  const crawl = crawlerReport(a.robotsText);
  const llmsScore = a.llmsText === null && !a.robotsText ? null : validateLlmsTxt(a.llmsText, !!a.llmsFull).score;
  const scores = scoreAll(checks, { page: citability, brand: brandMention(a.sameAs, a.wikidata), crawler: crawl.score, llms: llmsScore });
  const actions = buildActions(checks);
  const { summary, topOpportunities } = summarise(a.host, scores, actions);

  const rows: PageRow[] = pages.map((p) => {
    const issues: string[] = [];
    if (p.status >= 400 || p.status === 0) issues.push(`Answers with status ${p.status || "no response"}`);
    else {
      if (p.title.length < 10 || p.title.length > 65) issues.push(p.title ? "Title length" : "No title");
      if (!p.metaDescription) issues.push("No description");
      if (p.h1.length !== 1) issues.push(p.h1.length ? "More than one H1" : "No H1");
      if (p.noindex) issues.push("Hidden from search (noindex)");
      if (p.words < 150) issues.push("Thin content");
    }
    let path = "/"; try { path = new URL(p.url).pathname || "/"; } catch { /* keep */ }
    return { url: p.url, path, status: p.status, title: p.title, words: p.words, issues };
  });

  const sorted = [...allPassages].sort((x, y) => y.score - x.score);
  const llmReport = validateLlmsTxt(a.llmsText, !!a.llmsFull);
  const cr = crawl;
  const found = [...checks.filter((c) => c.status === "unknown").map((c) => `${c.label}: ${c.detail || "could not be read"}`), ...a.notes];

  return {
    host: a.host, businessType: a.businessType, scores, checks, actions, pages: rows,
    passages: { best: sorted.slice(0, 5), weakest: sorted.slice(-5).reverse() },
    crawlers: cr.rows,
    llmsTxt: { present: llmReport.present, score: llmReport.score, issues: llmReport.issues, suggested: llmReport.score >= 70 ? "" : suggestLlmsTxt(a.brandName, pages[0]?.metaDescription ?? "", pages.filter((p) => p.status >= 200 && p.status < 300).map((p) => ({ url: p.url, title: p.title }))) },
    schema: { found: a.schema.types, missing: missingSchema(a.businessType, a.schema.types, a.schema.faq) },
    brand: { sameAs: a.sameAs, wikidata: a.wikidata },
    notMeasured: [...new Set(found)].slice(0, 20), summary, topOpportunities,
  };
}

/** Schema types worth adding for this kind of business that the site does not have. */
export function missingSchema(type: BusinessType, found: string[], faq: boolean): string[] {
  const f = found.map((x) => x.toLowerCase());
  const has = (n: string) => f.some((x) => x.includes(n));
  const want: [string, boolean][] = [["Organization", has("organization") || has("business") || has("restaurant")], ["WebSite", has("website")], ["FAQPage", faq]];
  if (type === "local") want.push(["LocalBusiness", has("localbusiness") || has("restaurant") || has("store") || has("dentist") || has("gym")]);
  if (type === "saas") want.push(["SoftwareApplication", has("softwareapplication")]);
  if (type === "ecommerce") want.push(["Product", has("product")]);
  if (type === "publisher") want.push(["Article", has("article")], ["Person", has("person")]);
  return want.filter(([, present]) => !present).map(([n]) => n);
}
