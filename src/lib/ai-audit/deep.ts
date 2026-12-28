// AI Audit, the deeper checks: technical health, site structure, on-page SEO, AI-search readiness (AEO/GEO) and the Google Business
// Profile. Every check is a plain yes/no/partly measured from the crawl, the technical files, the Google profile or DataForSEO,
// phrased for a business owner and judged for the trade (profiles.ts). Pure functions: no network here (see crawl.ts).
// A check that cannot be measured is "unknown" and never counts for or against the score; a section with nothing measured has no score.

import type { BusinessInput, PageFacts } from "./analyze";
import { AI_BOTS, type CrawlResult, type CrawledPage, type TechnicalResult } from "./crawl";
import type { Competitor } from "./local";
import { profileFor, type TradeId, type TradeProfile } from "./profiles";
import type { GbpSignals, Signals } from "./signals";
import { reviewHealth } from "./signals";
import type { SeoSignals } from "./dataforseo";
import { socialChecks } from "./social";
import { SECTION_LABEL, SECTION_ORDER, type SectionKey } from "./deep-meta";

export type CheckStatus = "pass" | "warn" | "fail" | "unknown";
export interface Check { id: string; label: string; status: CheckStatus; detail: string; fix: string; /** Counts less than a normal check when under 1. */ weight?: number; /** Where the finding came from when it is not our own check, e.g. "GMB Everywhere". */ source?: string }
export type { SectionKey };
export interface Section { score: number | null; checks: Check[] }
export interface SiteKeyword { term: string; score: number; inTitle: boolean; inH1: boolean; /** Best Google position for a ranked keyword containing this term (DataForSEO), when known. */ position: number | null }
export interface ContentRow { path: string; title: string; words: number; keyword: string; position: number | null }
export interface PageRow { path: string; status: number; depth: number; title: string; words: number; issues: string[] }

export interface DeepAudit {
  trade: TradeId;
  tradeLabel: string;
  measuredAt: number;
  site: { pagesRead: number; moreThanRead: boolean; sitemapUrls: number | null; speed: TechnicalResult["speed"] };
  sections: Record<SectionKey, Section>;
  keywords: SiteKeyword[];
  content: ContentRow[];
  pages: PageRow[];
  /** One plain sentence per section, from the checks. */
  notes: Record<SectionKey, string>;
  /** GMB Everywhere was asked about the Google profile: what came back (shown above the profile checks). */
  gmbe?: { note: string; tools: string[] };
}

const ck = (id: string, label: string, status: CheckStatus, detail: string, fix = "", weight = 1): Check => ({ id, label, status, detail, fix, ...(weight !== 1 ? { weight } : {}) });
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const list = (xs: string[], n = 3) => (xs.length > n ? `${xs.slice(0, n).join(", ")} and ${xs.length - n} more` : xs.join(", "));

/** 0-100: pass counts 1, warn 0.5, fail 0, weighted; unknown checks are left out. Null when nothing was measured. */
export function scoreChecks(checks: Check[]): number | null {
  let got = 0, total = 0;
  for (const c of checks) {
    if (c.status === "unknown") continue;
    const w = c.weight ?? 1;
    total += w;
    got += w * (c.status === "pass" ? 1 : c.status === "warn" ? 0.5 : 0);
  }
  return total ? Math.round((got / total) * 100) : null;
}

export const pathOf = (url: string): string => { try { const u = new URL(url); return u.pathname || "/"; } catch { return url; } };
const norm = (url: string) => { try { const u = new URL(url); u.hash = ""; u.search = ""; return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/$/, "")}`.toLowerCase(); } catch { return url.toLowerCase(); } };
const okPages = (c: CrawlResult | null): CrawledPage[] => (c?.pages ?? []).filter((p) => p.status >= 200 && p.status < 400 && (p.title || p.words > 0));

/** "2 weeks ago", "a month ago", "yesterday", "3 days ago" → days; null when it does not read as a time. */
export function daysSince(when: string): number | null {
  const t = when.toLowerCase().replace(/^edited\s+/, "").trim();
  if (/just now|today|hour|minute|moment/.test(t)) return 0;
  if (/yesterday/.test(t)) return 1;
  const m = /^(a|an|\d+)\s+(day|week|month|year)s?\s+ago$/.exec(t);
  if (!m) return null;
  const n = m[1] === "a" || m[1] === "an" ? 1 : Number(m[1]);
  return n * { day: 1, week: 7, month: 30, year: 365 }[m[2] as "day"];
}

// ─── technical ───────────────────────────────────────────────────────────────

export function technicalChecks(tech: TechnicalResult | null, crawl: CrawlResult | null): Check[] {
  if (!tech && !crawl) return [];
  const out: Check[] = [];
  if (tech) {
    const r = tech.robots;
    if (!r.found) out.push(ck("robots", "robots.txt", "warn", "No robots.txt file was found, so you can't tell search engines which pages to skip.", "Add a simple robots.txt that allows crawling and points to your sitemap.", 0.5));
    else if (r.blocksAll) out.push(ck("robots", "robots.txt", "fail", "The robots.txt file tells search engines not to read the website at all, so Google can't show it.", "Remove the 'Disallow: /' line for all crawlers."));
    else out.push(ck("robots", "robots.txt", "pass", "robots.txt is present and does not block the site."));

    if (!tech.sitemap.found) out.push(ck("sitemap", "Sitemap", "fail", "No sitemap was found, so Google has to discover pages on its own.", "Create sitemap.xml and list it in robots.txt and Google Search Console."));
    else if (tech.sitemap.urls === 0) out.push(ck("sitemap", "Sitemap", "warn", "A sitemap exists but lists no pages.", "Regenerate the sitemap so it lists every public page."));
    else out.push(ck("sitemap", "Sitemap", "pass", `The sitemap lists ${tech.sitemap.urls}${tech.sitemap.urls >= 500 ? "+" : ""} page${tech.sitemap.urls === 1 ? "" : "s"}.`));

    out.push(tech.httpToHttps === null ? ck("https-redirect", "http to https redirect", "unknown", "")
      : tech.httpToHttps ? ck("https-redirect", "http to https redirect", "pass", "Visitors who type http:// are sent to the secure https:// site.")
        : ck("https-redirect", "http to https redirect", "fail", "The insecure http:// address does not redirect to https://, so some visitors see a 'Not secure' warning.", "Redirect all http:// pages to https:// (301)."));
    out.push(tech.hostsAgree === null ? ck("hosts", "www and non-www", "unknown", "")
      : tech.hostsAgree ? ck("hosts", "www and non-www", "pass", "The www and non-www addresses lead to the same site.")
        : ck("hosts", "www and non-www", "warn", "Both the www and non-www addresses open separately, which splits Google's view of the site into two copies.", "Redirect one version to the other (301) and set it as canonical."));
    const m = tech.missingPageStatus;
    out.push(m == null ? ck("404", "Error pages", "unknown", "")
      : m === 404 || m === 410 ? ck("404", "Error pages", "pass", "A page that doesn't exist correctly returns a 'not found' error.")
        : m === 200 ? ck("404", "Error pages", "warn", "A page that doesn't exist answers as if it were real (a soft 404), which wastes Google's attention.", "Make missing pages return a 404 status with a helpful page.")
          : ck("404", "Error pages", "warn", `A page that doesn't exist answered with status ${m} instead of 404.`, "Return a 404 status for missing pages.", 0.5));

    const s = tech.speed;
    if (!s || s.performance == null) out.push(ck("speed", "Mobile speed test (Google)", "unknown", ""));
    else {
      out.push(ck("speed", "Mobile speed test (Google)", s.performance >= 90 ? "pass" : s.performance >= 50 ? "warn" : "fail", `Google's mobile test scores the site ${s.performance}/100.`, s.performance >= 90 ? "" : "Compress images, remove unused scripts and use caching or a CDN."));
      if (s.lcpMs != null) out.push(ck("lcp", "Main content loads in", s.lcpMs <= 2500 ? "pass" : s.lcpMs <= 4000 ? "warn" : "fail", `The biggest visible element appears after ${(s.lcpMs / 1000).toFixed(1)} s on a phone (good is under 2.5 s).`, s.lcpMs <= 2500 ? "" : "Shrink the hero image and load it first."));
      if (s.cls != null) out.push(ck("cls", "Layout stays still while loading", s.cls <= 0.1 ? "pass" : s.cls <= 0.25 ? "warn" : "fail", `Layout shift is ${s.cls} (good is under 0.1).`, s.cls <= 0.1 ? "" : "Give images and banners fixed sizes so the page doesn't jump."));
    }
  }
  if (crawl && crawl.pages.length) {
    const home = crawl.pages[0];
    const broken = crawl.pages.filter((p) => p.depth > 0 && (p.status >= 400 || p.status === 0));
    out.push(broken.length ? ck("broken", "Broken pages", "fail", `${broken.length} linked page${broken.length === 1 ? "" : "s"} did not open: ${list(broken.map((p) => pathOf(p.url)))}.`, "Fix or remove the links that lead to missing pages.")
      : ck("broken", "Broken pages", "pass", `${crawl.pages.length} pages were read and none were broken.`));
    const ni = okPages(crawl).filter((p) => p.noindex);
    out.push(home.noindex ? ck("noindex", "Pages hidden from Google", "fail", "The home page carries a 'noindex' tag, so Google is told not to show it.", "Remove the noindex tag from the home page.")
      : ni.length ? ck("noindex", "Pages hidden from Google", "warn", `${ni.length} page${ni.length === 1 ? " is" : "s are"} set to 'noindex': ${list(ni.map((p) => pathOf(p.url)))}.`, "Keep noindex only on pages you really want hidden.")
        : ck("noindex", "Pages hidden from Google", "pass", "No page is hidden from Google by mistake."));
    const ok = okPages(crawl);
    if (ok.length >= 2) {
      const share = pct(ok.filter((p) => p.canonical).length, ok.length);
      out.push(ck("canonical", "Canonical links", share >= 80 ? "pass" : share >= 40 ? "warn" : "fail", `${share}% of pages say which address is the main one.`, share >= 80 ? "" : "Add a canonical link tag to every page.", 0.5));
    }
  }
  return out;
}

// ─── structure ───────────────────────────────────────────────────────────────

const hasPageFor = (word: string, pages: CrawledPage[], sitemap: string[]): boolean => {
  const needles = [...new Set([word, ...word.split(" ")])].map((w) => w.toLowerCase()).filter((w) => w.length > 3 || w === word);
  const hay = [...pages.map((p) => `${pathOf(p.url)} ${p.title} ${p.h1.join(" ")}`), ...sitemap.map(pathOf)].join("\n").toLowerCase();
  return needles.some((n) => hay.includes(n));
};

export function structureChecks(crawl: CrawlResult | null, tech: TechnicalResult | null, profile: TradeProfile): Check[] {
  const ok = okPages(crawl);
  if (!crawl || ok.length === 0) return [];
  const out: Check[] = [];
  const smUrls = tech?.sitemap.listUrls ?? [];
  const known = Math.max(ok.length, tech?.sitemap.urls ?? 0);
  out.push(ok.length === 1 && known <= 1 ? ck("pages", "Pages on the website", "warn", "The website is a single page, so there is little for Google to rank and little for customers to explore.", `Add separate pages for ${list(profile.expectedPages.slice(0, 4))}.`)
    : ck("pages", "Pages on the website", "pass", `${known >= ok.length && tech?.sitemap.urls ? `About ${known}` : `${ok.length}`} pages${crawl.truncated ? " (the audit read the first " + ok.length + ")" : ""}.`));

  const missing = profile.expectedPages.filter((w) => !hasPageFor(w, ok, smUrls));
  if (missing.length === 0) out.push(ck("expected", `Pages a ${profile.label.toLowerCase()} customer looks for`, "pass", `Found pages for ${list(profile.expectedPages, 5)}.`));
  else {
    const bad = missing.length > profile.expectedPages.length / 2 && !crawl.truncated;
    out.push(ck("expected", `Pages a ${profile.label.toLowerCase()} customer looks for`, bad ? "fail" : "warn", `No page found for: ${list(missing, 5)}.${crawl.truncated ? " (Only the first pages were read, so some may exist.)" : ""}`, `Add clear pages for ${list(missing, 4)} so customers and Google can find them.`));
  }
  const thin = ok.filter((p) => p.words < 150 && !/contact/i.test(pathOf(p.url)));
  out.push(thin.length ? ck("thin", "Pages with very little text", "warn", `${thin.length} of ${ok.length} pages have under 150 words: ${list(thin.map((p) => pathOf(p.url)))}.`, "Add useful detail: what you offer, prices or ranges, proof and a clear next step.")
    : ck("thin", "Pages with very little text", "pass", "Every page has enough text to say something useful."));
  const home = crawl.pages[0];
  if (home && home.status < 400) out.push(ck("home-links", "Links from the home page", home.internalLinks >= 5 ? "pass" : "warn", `The home page links to ${home.internalLinks} inner page${home.internalLinks === 1 ? "" : "s"}.`, home.internalLinks >= 5 ? "" : "Link from the home page to every main service or section.", 0.5));
  if (!crawl.truncated && smUrls.length && smUrls.length <= 200) {
    const seen = new Set([...Object.keys(crawl.inbound), ...crawl.pages.map((p) => p.url)].map(norm));
    const orphan = smUrls.filter((u) => !seen.has(norm(u)));
    if (orphan.length) out.push(ck("orphans", "Pages nothing links to", "warn", `${orphan.length} page${orphan.length === 1 ? " is" : "s are"} in the sitemap but no page links to ${orphan.length === 1 ? "it" : "them"}: ${list(orphan.map(pathOf))}.`, "Link to these pages from the menu or related pages.", 0.5));
  }
  return out;
}

// ─── keywords, content ───────────────────────────────────────────────────────

const STOP = new Set("the and for you your our are with from that this have has was were will can all any not but out about into more than then them they their what when who why how its it's get got let use using new best top near here there home page pages welcome contact us we our's a an of in on at to by or as is be if so do does did one two also just like make made over very per via".split(" "));
const tokens = (s: string): string[] => (s.toLowerCase().match(/[a-z][a-z'-]+/g) ?? []).map((t) => t.replace(/^'+|'+$/g, ""));

/** Words and two-word phrases the website's own titles and headings are about, strongest first. The business's own name is left out. */
export function extractKeywords(pages: CrawledPage[], seeds: string[], businessName: string, seo?: SeoSignals, limit = 10): SiteKeyword[] {
  const own = new Set(tokens(businessName));
  const score = new Map<string, number>();
  const inTitle = new Set<string>(), inH1 = new Set<string>();
  const add = (text: string, w: number, where?: Set<string>) => {
    const ts = tokens(text).map((t) => (STOP.has(t) || t.length < 3 || own.has(t) ? "" : t));
    for (let i = 0; i < ts.length; i++) {
      if (!ts[i]) continue;
      const uni = ts[i];
      score.set(uni, (score.get(uni) ?? 0) + w); where?.add(uni);
      if (ts[i + 1]) { const bi = `${uni} ${ts[i + 1]}`; score.set(bi, (score.get(bi) ?? 0) + w * 1.5); where?.add(bi); }
    }
  };
  for (const p of pages) { add(p.title, 3, inTitle); p.h1.forEach((h) => add(h, 3, inH1)); p.headings.forEach((h) => add(h, 1)); }
  for (const s of seeds) add(s, 4);
  const ranked = [...score.entries()].filter(([, v]) => v >= 3).sort((a, b) => b[1] - a[1]);
  // A phrase beats the single words inside it, so "dental implants" is not listed beside "dental" and "implants".
  const picked: [string, number][] = [];
  for (const e of ranked) {
    if (picked.some(([t]) => t.includes(e[0]) && !e[0].includes(" ")) ) continue;
    picked.push(e);
    if (picked.length >= limit) break;
  }
  return picked.map(([term, v]) => ({ term, score: Math.round(v), inTitle: inTitle.has(term), inH1: inH1.has(term), position: bestPosition(term, seo) }));
}

function bestPosition(term: string, seo?: SeoSignals): number | null {
  const words = term.split(" ");
  const hit = (seo?.top ?? []).filter((k) => words.every((w) => k.keyword.toLowerCase().includes(w)));
  return hit.length ? Math.min(...hit.map((k) => k.position)) : null;
}

export function contentRows(pages: CrawledPage[], seo?: SeoSignals, businessName = ""): ContentRow[] {
  return pages.filter((p) => p.status >= 200 && p.status < 400 && p.title).slice(0, 10).map((p) => {
    const main = extractKeywords([p], [], businessName, seo, 1)[0];
    return { path: pathOf(p.url), title: p.title, words: p.words, keyword: main?.term ?? "", position: main?.position ?? null };
  });
}

// ─── SEO (on the pages) ──────────────────────────────────────────────────────

export function seoChecks(crawl: CrawlResult | null, biz: BusinessInput, seo: SeoSignals | undefined): Check[] {
  const ok = okPages(crawl);
  const out: Check[] = [];
  if (ok.length) {
    const cover = (id: string, label: string, n: number, what: string, fix: string) => {
      const share = pct(n, ok.length);
      out.push(ck(id, label, share === 100 ? "pass" : share >= 50 ? "warn" : "fail", share === 100 ? `Every page has ${what}.` : `${ok.length - n} of ${ok.length} pages have no ${what}.`, share === 100 ? "" : fix));
    };
    cover("titles", "Page titles", ok.filter((p) => p.title).length, "a title", "Give every page its own title with the service and city.");
    const titles = ok.map((p) => p.title.toLowerCase()).filter(Boolean);
    const dup = titles.length - new Set(titles).size;
    out.push(dup ? ck("dup-titles", "Different title on each page", "warn", `${dup} page${dup === 1 ? " repeats" : "s repeat"} another page's title.`, "Make each page's title unique.", 0.5) : ck("dup-titles", "Different title on each page", "pass", "Each page has its own title.", "", 0.5));
    cover("meta", "Meta descriptions", ok.filter((p) => p.metaDescription).length, "a meta description", "Write a 120-155 character description for each page.");
    const oneH1 = ok.filter((p) => p.h1.length === 1).length, shareH1 = pct(oneH1, ok.length);
    out.push(ck("h1", "One main heading per page", shareH1 >= 80 ? "pass" : shareH1 >= 40 ? "warn" : "fail", `${shareH1}% of pages have exactly one main heading (H1).`, shareH1 >= 80 ? "" : "Give each page one H1 that says what it is about."));
    const imgs = ok.reduce((t, p) => t + p.images, 0), noAlt = ok.reduce((t, p) => t + p.imagesNoAlt, 0);
    if (imgs) { const miss = pct(noAlt, imgs); out.push(ck("alt", "Image descriptions (alt text)", miss <= 10 ? "pass" : miss <= 40 ? "warn" : "fail", `${miss}% of images have no description.`, miss <= 10 ? "" : "Describe each image in a few words, for image search and accessibility.")); }
    const home = ok[0];
    if (biz.city && home) {
      const city = biz.city.toLowerCase();
      const there = `${home.title} ${home.h1.join(" ")}`.toLowerCase().includes(city);
      out.push(ck("local-title", "City in the home page title or heading", there ? "pass" : "warn", there ? `The home page mentions ${biz.city}.` : `Neither the home page title nor its main heading mentions ${biz.city}, which is what local searchers type.`, there ? "" : `Add "${biz.city}" and your main service to the home page title and H1.`));
    }
    const depth = ok.reduce((t, p) => t + p.words, 0) / ok.length;
    out.push(ck("depth", "Amount of useful text", depth >= 300 ? "pass" : depth >= 150 ? "warn" : "fail", `Pages average about ${Math.round(depth)} words.`, depth >= 300 ? "" : "Write fuller pages: what you offer, who it's for, prices or ranges, and answers to common questions.", 0.5));
  }
  if (seo && seo.totalKeywords != null) {
    const n = seo.totalKeywords;
    out.push(ck("google-keywords", "Keywords ranking in Google", n === 0 ? "fail" : n < 10 ? "warn" : "pass", n === 0 ? `${seo.domain} does not rank in Google for any keyword.` : `${seo.domain} ranks in Google for ${n.toLocaleString("en-IN")} keyword${n === 1 ? "" : "s"}${seo.inTop10 != null ? `, ${seo.inTop10} on page one` : ""}.`, n >= 10 ? "" : "Publish a page for each service and local search the customers use, and earn reviews and links."));
  }
  return out;
}

// ─── AI-search readiness (AEO / GEO) ─────────────────────────────────────────

const digits = (s: string) => s.replace(/\D/g, "").slice(-10);

export function aeoChecks(crawl: CrawlResult | null, tech: TechnicalResult | null, facts: PageFacts, biz: BusinessInput, gbp: GbpSignals | undefined, profile: TradeProfile, now = Date.now()): Check[] {
  const ok = okPages(crawl);
  if (!crawl || ok.length === 0) return [];
  const out: Check[] = [];
  const home = ok[0], sc = crawl.schema;

  if (tech) {
    const r = tech.robots;
    const blocked = r.found ? AI_BOTS.filter((b) => r.ai[b] === "blocked") : [];
    out.push(blocked.length ? ck("ai-bots", "AI assistants allowed to read the site", "fail", `${list([...blocked])} ${blocked.length === 1 ? "is" : "are"} blocked in robots.txt, so those AI tools can't read or recommend the business.`, "Allow these crawlers in robots.txt unless you have a reason to block them.")
      : ck("ai-bots", "AI assistants allowed to read the site", "pass", r.found ? "robots.txt does not block ChatGPT, Claude, Perplexity or Google's AI crawlers." : "There is no robots.txt, so nothing blocks the AI crawlers."));
    out.push(tech.llmsTxt ? ck("llms", "llms.txt guide for AI", "pass", "An llms.txt file tells AI tools what the site is about.", "", 0.5)
      : ck("llms", "llms.txt guide for AI", "warn", "There is no llms.txt file, a short plain-text summary that helps AI tools understand the business.", "Add /llms.txt with the business name, services, location and key pages.", 0.5));
  }

  const b = sc.business;
  const want = profile.schemaTypes;
  if (!b) out.push(ck("schema", "Structured business data", "fail", "No LocalBusiness-style structured data was found, so search engines and AI tools must guess the name, address and hours.", `Add ${want[0]} JSON-LD with name, address, phone, hours, map position, photos, reviews and social links.`));
  else {
    const gaps = ([["address", b.address], ["phone", b.phone], ["opening hours", b.hours], ["map position", b.geo], ["social profiles (sameAs)", b.sameAs], ["photo", b.image]] as const).filter(([, v]) => !v).map(([k]) => k);
    const generic = want.length > 1 && !want.slice(0, -1).some((t) => b.type === t) && /^LocalBusiness$/i.test(b.type);
    out.push(gaps.length === 0 && !generic ? ck("schema", "Structured business data", "pass", `${b.type} data is complete.`)
      : ck("schema", "Structured business data", gaps.length >= 3 ? "fail" : "warn", `${b.type} data is present${gaps.length ? ` but missing: ${list(gaps, 6)}` : ""}${generic ? `; the more specific type ${want[0]} would describe this business better` : ""}.`, `Complete the ${want[0]} markup${gaps.length ? ` with ${list(gaps, 6)}` : ""}.`));
  }
  const q = ok.reduce((t, p) => t + p.questionHeadings, 0);
  out.push(sc.faq || q >= 3 ? ck("faq", "Questions answered on the site", "pass", sc.faq ? "The site has FAQ markup, which AI answers like to quote." : `${q} headings are written as customer questions.`)
    : ck("faq", "Questions answered on the site", q ? "warn" : "fail", q ? `Only ${q} heading${q === 1 ? " is" : "s are"} written as a question.` : "The site doesn't answer customers' questions in question-and-answer form, which is the format AI tools quote most.", `Add an FAQ on the home or service pages answering what customers ask about ${profile.label.toLowerCase()}s: prices, timings, location, how to book.`));

  const phoneSeen = [...sc.phones, ...ok.flatMap((p) => p.phones)].map(digits).filter(Boolean);
  const gbpPhone = digits(biz.phone ?? "");
  const onSite = phoneSeen.length > 0;
  out.push(!gbpPhone || !onSite ? ck("nap", "Same phone and name everywhere", "unknown", "")
    : phoneSeen.includes(gbpPhone) ? ck("nap", "Same phone and name everywhere", "pass", "The phone number on the website matches the Google listing.")
      : ck("nap", "Same phone and name everywhere", "fail", "The phone number in the website's data differs from the one on the Google listing, which confuses search engines and AI tools.", "Use exactly the same name, address and phone on the website, Google and social pages."));
  const nameHit = tokens(biz.name).filter((t) => t.length > 3).some((t) => `${home.title} ${home.h1.join(" ")}`.toLowerCase().includes(t));
  const cityHit = !biz.city || crawl.homeText.toLowerCase().includes(biz.city.toLowerCase());
  out.push(nameHit && cityHit ? ck("entity", "Business name and city on the home page", "pass", `The home page names the business${biz.city ? ` and ${biz.city}` : ""}.`, "", 0.5)
    : ck("entity", "Business name and city on the home page", "warn", `${!nameHit ? "The business name isn't in the home page title or heading. " : ""}${!cityHit ? `${biz.city} isn't mentioned on the home page.` : ""}`.trim(), "State the business name and city clearly at the top of the home page.", 0.5));

  const links = facts.socialLinks.length + (b?.sameAs ? 1 : 0);
  out.push(links >= 2 ? ck("sameas", "Linked to its profiles", "pass", "The site links to the business's social profiles, which helps AI tools confirm who it is.", "", 0.5)
    : ck("sameas", "Linked to its profiles", links ? "warn" : "fail", links ? "Only one social profile is linked." : "The site links to no social profile.", "Link Google, Facebook and Instagram profiles from the site and in the structured data (sameAs).", 0.5));

  const urls = ok.map((p) => `${pathOf(p.url)} ${p.title}`.toLowerCase()).join(" ");
  const people = profile.expectedPages.find((p) => /doctor|trainer|faculty|team/.test(p)) ?? "team";
  const reviewsOnSite = !!b?.rating || /testimonial|what our (customers|clients|patients)/i.test(crawl.homeText) || /review|testimonial|feedback/.test(urls);
  const trust: [string, boolean][] = [
    ["an About page", /about|our-story|who-we-are/.test(urls)],
    [`a page about the ${people}`, /team|doctor|trainer|faculty|staff|chef|expert/.test(urls)],
    ["reviews or testimonials", reviewsOnSite],
  ];
  const lacking = trust.filter(([, yes]) => !yes).map(([n]) => n);
  out.push(lacking.length === 0 ? ck("trust", "Proof the business is real and good", "pass", "The site shows who is behind it and what customers say.")
    : ck("trust", "Proof the business is real and good", lacking.length === 1 ? "warn" : "fail", `Missing: ${list(lacking)}. AI tools favour businesses with visible people and proof.`, `Add ${list(lacking)}.`));

  const newest = tech?.sitemap.lastmodNewest;
  if (newest) {
    const months = Math.floor((now - newest) / (30 * 86_400_000));
    out.push(ck("fresh", "Site updated recently", months <= 12 ? "pass" : "warn", months <= 12 ? "The sitemap shows updates in the last year." : `The newest update in the sitemap is about ${months} months old.`, months <= 12 ? "" : "Refresh key pages and add new content; AI and search tools prefer current information.", 0.5));
  }
  return out;
}

// ─── Google Business Profile ─────────────────────────────────────────────────

export function gmbChecks(gbp: GbpSignals | undefined, biz: BusinessInput, profile: TradeProfile, competitors: Competitor[]): Check[] {
  if (!gbp?.found) return [];
  const out: Check[] = [];
  const rating = gbp.rating ?? biz.rating ?? null, reviews = gbp.reviews ?? biz.reviews ?? null;
  if (rating != null) out.push(ck("rating", "Star rating", rating >= 4.3 ? "pass" : rating >= 3.8 ? "warn" : "fail", `Rated ${rating} on Google.`, rating >= 4.3 ? "" : "Reply to every review and fix the problems unhappy customers mention."));
  if (reviews != null) {
    const avg = competitors.length ? Math.round(competitors.reduce((t, c) => t + (c.reviews ?? 0), 0) / competitors.length) : null;
    const status: CheckStatus = avg ? (reviews >= avg ? "pass" : reviews >= avg / 2 ? "warn" : "fail") : reviews >= 50 ? "pass" : reviews >= 15 ? "warn" : "fail";
    out.push(ck("review-count", "Number of reviews", status, avg != null ? `${reviews} reviews against ${avg} on average for nearby competitors.` : `${reviews} reviews.`, status === "pass" ? "" : "Ask every happy customer for a review: send the direct Google review link on WhatsApp after each visit."));
  }
  const days = gbp.recent[0] ? daysSince(gbp.recent[0].when) : null;
  out.push(days == null ? ck("recency", "Recent reviews", "unknown", "") : ck("recency", "Recent reviews", days <= 30 ? "pass" : days <= 90 ? "warn" : "fail", `The newest review is about ${days <= 1 ? "a day" : days < 14 ? `${days} days` : days < 60 ? `${Math.round(days / 7)} weeks` : days < 365 ? `${Math.round(days / 30)} months` : "a year"} old.`, days <= 30 ? "" : "A steady flow of fresh reviews lifts local ranking; ask after every job or visit."));
  const h = reviewHealth(gbp.histogram);
  if (h) out.push(ck("unhappy", "Unhappy reviews", h.negative <= 10 ? "pass" : h.negative <= 20 ? "warn" : "fail", `${h.negative}% of reviews are 1-2 stars.`, h.negative <= 10 ? "" : "Reply politely to each low review and offer to make it right."));
  out.push(gbp.categories.length >= 2 ? ck("categories", "Business categories", "pass", `Listed as ${list(gbp.categories, 3)}.`) : ck("categories", "Business categories", gbp.categories.length ? "warn" : "fail", gbp.categories.length ? `Only one category (${gbp.categories[0]}) is set.` : "No category is set.", "Add secondary categories for each service customers search for.", 0.5));
  out.push(gbp.description.length >= 100 ? ck("description", "Business description", "pass", "The profile has a written description.", "", 0.5) : ck("description", "Business description", gbp.description ? "warn" : "fail", gbp.description ? "The description is very short." : "The profile has no description.", `Write 2-3 sentences: what you offer, where, and why customers choose you.`, 0.5));
  out.push(gbp.hasHours ? ck("hours", "Opening hours", "pass", "Opening hours are listed.") : ck("hours", "Opening hours", "fail", "No opening hours are listed, so customers can't tell if you're open.", "Add regular and holiday hours."));
  out.push(gbp.hasPhone ? ck("phone", "Phone number", "pass", "A phone number is listed.") : ck("phone", "Phone number", "fail", "No phone number is listed.", "Add the number customers should call."));
  out.push(gbp.hasWebsite ? ck("website", "Website link", "pass", "The profile links to a website.") : ck("website", "Website link", "fail", "The profile has no website link, so interested customers have nowhere to go next.", "Add the website, or a booking or menu page."));
  if (gbp.photos != null) out.push(ck("photos", "Photos", gbp.photos >= 5 ? "pass" : gbp.photos >= 1 ? "warn" : "fail", gbp.photos >= 5 ? "The profile shows several photos." : `Only ${gbp.photos} photo${gbp.photos === 1 ? "" : "s"} show${gbp.photos === 1 ? "s" : ""} on the profile.`, gbp.photos >= 5 ? "" : "Upload 10+ real photos: outside, inside, team and your work."));
  if (profile.id === "food") {
    const gaps = ([["a menu link", gbp.hasMenuLink], ["an order-online link", gbp.hasOrderLink], ["a reserve-a-table link", gbp.hasReservationLink]] as const).filter(([, v]) => !v).map(([k]) => k);
    out.push(gaps.length === 0 ? ck("food-links", "Menu, ordering and booking links", "pass", "Menu, order and reservation links are on the profile.") : ck("food-links", "Menu, ordering and booking links", gaps.length === 3 ? "fail" : "warn", `The profile has no ${list(gaps)}.`, "Add the menu, an ordering link (or WhatsApp) and a table-booking link to the profile."));
    out.push(gbp.priceRange ? ck("price", "Price range", "pass", `Price range shown: ${gbp.priceRange}.`, "", 0.5) : ck("price", "Price range", "warn", "No price range is shown.", "Add a price range so diners know what to expect.", 0.5));
  }
  return out;
}

// ─── put together ────────────────────────────────────────────────────────────

const LABEL = SECTION_LABEL;

export function sectionNote(key: SectionKey, s: Section): string {
  const measured = s.checks.filter((c) => c.status !== "unknown");
  if (measured.length === 0) return `${LABEL[key]} could not be measured for this business.`;
  const pass = measured.filter((c) => c.status === "pass").length;
  const worst = measured.find((c) => c.status === "fail") ?? measured.find((c) => c.status === "warn");
  return `${pass} of ${measured.length} ${LABEL[key].toLowerCase()} checks are in good shape.${worst ? ` Biggest gap: ${worst.label.toLowerCase()}.` : ""}`;
}

export interface DeepInput { biz: BusinessInput; facts: PageFacts; crawl: CrawlResult | null; tech: TechnicalResult | null; signals: Signals; competitors: Competitor[]; now?: number }

/** Facebook and Instagram. If nothing at all was looked up (no Google data and no website links), say "not measured" instead of "no page". */
function socialSection(i: DeepInput): Check[] {
  const profiles = i.signals.social ?? [];
  const looked = !!i.signals.gbp || i.facts.socialUrls.length > 0 || profiles.length > 0 || !!i.signals.manual?.instagramFollowers || !!i.signals.manual?.facebookFollowers;
  if (!looked) return [ck("social-found", "Facebook and Instagram pages", "unknown", "The Google listing could not be read and the website links to no social pages, so the social profiles could not be looked for.", "Run the audit again, or enter the follower counts under Owner's figures.")];
  return socialChecks({ profiles, city: i.biz.city, phone: i.biz.phone, websiteUrl: i.biz.website || undefined, websiteLinks: i.facts.socialUrls.length > 0, manual: i.signals.manual });
}

export function buildDeep(i: DeepInput): DeepAudit {
  const profile = profileFor(i.biz.category);
  const now = i.now ?? Date.now();
  const hasSite = !!i.crawl && okPages(i.crawl).length > 0;
  const noSite: Check[] = !i.biz.website ? [ck("no-site", "A website", "fail", "The business has no website, so there is nothing for Google or AI assistants to read and recommend.", "Build a simple mobile-friendly site with services, reviews, a phone button and an enquiry form.")] : [];
  const sections: Record<SectionKey, Check[]> = {
    technical: technicalChecks(i.tech, i.crawl),
    structure: structureChecks(i.crawl, i.tech, profile),
    seo: [...seoChecks(i.crawl, i.biz, i.signals.seo), ...(hasSite ? [] : noSite)],
    aeo: hasSite ? aeoChecks(i.crawl, i.tech, i.facts, i.biz, i.signals.gbp, profile, now) : noSite,
    gmb: gmbChecks(i.signals.gbp, i.biz, profile, i.competitors),
    social: socialSection(i),
  };
  const built = Object.fromEntries((Object.keys(sections) as SectionKey[]).map((k) => [k, { score: scoreChecks(sections[k]), checks: sections[k] }])) as Record<SectionKey, Section>;
  const pages = (i.crawl?.pages ?? []).slice(0, 20);
  return {
    trade: profile.id, tradeLabel: profile.label, measuredAt: now,
    site: { pagesRead: pages.length, moreThanRead: !!i.crawl?.truncated, sitemapUrls: i.tech?.sitemap.found ? i.tech.sitemap.urls : null, speed: i.tech?.speed ?? null },
    sections: built,
    keywords: hasSite ? extractKeywords(okPages(i.crawl), i.signals.gbp?.categories ?? (i.biz.category ? [i.biz.category] : []), i.biz.name, i.signals.seo) : [],
    content: hasSite ? contentRows(okPages(i.crawl), i.signals.seo, i.biz.name) : [],
    pages: pages.map((p) => ({
      path: pathOf(p.url), status: p.status, depth: p.depth, title: p.title, words: p.words,
      issues: [p.status >= 400 || p.status === 0 ? "does not open" : "", p.status < 400 && p.status > 0 && !p.title ? "no title" : "", p.status < 400 && p.status > 0 && !p.metaDescription ? "no meta description" : "", p.status < 400 && p.status > 0 && p.h1.length !== 1 ? (p.h1.length ? "several H1s" : "no H1") : "", p.status < 400 && p.words < 150 && p.words > 0 ? "thin" : "", p.noindex ? "noindex" : ""].filter(Boolean),
    })),
    notes: Object.fromEntries((Object.keys(built) as SectionKey[]).map((k) => [k, sectionNote(k, built[k])])) as Record<SectionKey, string>,
  };
}


/** Adds what GMB Everywhere found to the Google profile section and scores it with the rest. */
export function withGmbe(d: DeepAudit, r: { checks: Check[]; tools: string[]; note: string }): DeepAudit {
  const checks = [...d.sections.gmb.checks, ...r.checks];
  const gmb: Section = { score: scoreChecks(checks), checks };
  return { ...d, sections: { ...d.sections, gmb }, notes: { ...d.notes, gmb: sectionNote("gmb", gmb) }, gmbe: { note: r.note, tools: r.tools } };
}

/** What the business owner sees: measured checks only (never "unknown"), the top keywords and pages, no raw crawl. */
export function publicDeep(d: DeepAudit | undefined) {
  if (!d) return null;
  const sections = SECTION_ORDER.map((key) => {
    const s = d.sections[key];
    const checks = s.checks.filter((c) => c.status !== "unknown").map((c) => ({ label: c.label, status: c.status, detail: c.detail, fix: c.fix, ...(c.source ? { source: c.source } : {}) }));
    return { key, label: LABEL[key], score: s.score, note: d.notes[key], checks };
  }).filter((s) => s.score != null || s.checks.length > 0);
  return {
    tradeLabel: d.tradeLabel,
    site: { pagesRead: d.site.pagesRead, moreThanRead: d.site.moreThanRead, speed: d.site.speed ? { performance: d.site.speed.performance, lcpMs: d.site.speed.lcpMs } : null },
    sections,
    keywords: d.keywords.slice(0, 10),
    content: d.content.slice(0, 8),
  };
}
export type PublicDeep = NonNullable<ReturnType<typeof publicDeep>>;

/** Keep only the Google Business Profile section (used by the quick audit, which does not read the website). */
export function gmbOnly(d: DeepAudit): DeepAudit {
  const empty = (): Section => ({ score: null, checks: [] });
  return {
    ...d,
    site: { pagesRead: 0, moreThanRead: false, sitemapUrls: null, speed: null },
    sections: { technical: empty(), structure: empty(), seo: empty(), aeo: empty(), gmb: d.sections.gmb, social: d.sections.social },
    keywords: [], content: [], pages: [],
    notes: { ...d.notes, technical: "", structure: "", seo: "", aeo: "" },
  };
}
