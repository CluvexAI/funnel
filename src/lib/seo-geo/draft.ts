// Draft scan: the same checks and scores as a live scan, run on a Website Builder site's working copy. No network and no rendering: the document
// already says everything the checks need (titles, descriptions, headings, images, FAQ, the business profile). What only a real fetch can tell
// (speed, redirects, how the host behaves) is left "not measured". This is what lets a reseller fix problems before publishing.

import { summarizeSchema, type CrawledPage } from "@/lib/ai-audit/crawl";
import { childrenOf, isContainer, type AnyNode, type FunnelDoc, type PageDoc } from "@/components/builder/model";
import { jsonLd, pageFacts, pagePath, resolveSeo, robotsTxt, llmsTxt as siteLlms, siteNameOf, type Where } from "@/lib/websites/seo";
import { scorePage } from "./citability";
import { assemble, detectBusinessType, type ScanResult } from "./scan";
import type { BusinessType, Passage } from "./types";

const strip = (s: string): string => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** The page's content as simple HTML, in page order, so the passage scorer sees what a reader would. */
export function pageHtml(page: PageDoc): string {
  const out: string[] = [];
  const walk = (nodes: AnyNode[]) => {
    for (const n of nodes) {
      if (isContainer(n)) { walk(childrenOf(n)); continue; }
      const p = n.props, t = (k: string) => strip(String(p[k] ?? ""));
      if (n.type === "headline" || n.type === "subheadline") { const x = t("text"); if (x) out.push(`<h2>${esc(x)}</h2>`); }
      else if (n.type === "paragraph") { const x = t("text"); if (x) out.push(`<p>${esc(x)}</p>`); }
      else if (n.type === "richText") { const x = t("html"); if (x) out.push(`<p>${esc(x)}</p>`); }
      else if (n.type === "bulletList" && Array.isArray(p.items)) out.push(`<ul>${p.items.map((i) => `<li>${esc(strip(String(i)))}</li>`).join("")}</ul>`);
      else if (n.type === "faq" && Array.isArray(p.items)) for (const i of p.items) { const [q, ...r] = String(i).split("|"); out.push(`<h3>${esc(strip(q))}</h3><p>${esc(strip(r.join("|")))}</p>`); }
    }
  };
  walk(page.tree);
  return out.join("\n");
}

const navItems = (page: PageDoc): number => {
  let n = 0;
  const walk = (nodes: AnyNode[]) => { for (const x of nodes) { if (isContainer(x)) walk(childrenOf(x)); else if (x.type === "navMenu" && Array.isArray(x.props.items)) n += x.props.items.length; } };
  walk(page.tree);
  return n;
};
const has = (page: PageDoc, ...types: string[]): boolean => {
  let found = false;
  const walk = (nodes: AnyNode[]) => { for (const x of nodes) { if (isContainer(x)) walk(childrenOf(x)); else if (types.includes(x.type)) found = true; } };
  walk(page.tree);
  return found;
};

/** Scans the working copy of a site. `where` is where it will be served (its domain, or the platform address). */
export function scanDraft(doc: FunnelDoc, recordName: string, where: Where, type?: BusinessType): ScanResult {
  const name = siteNameOf(doc, recordName);
  const host = (() => { try { return new URL(where.origin).hostname.replace(/^www\./, ""); } catch { return name; } })();
  const crawled: CrawledPage[] = [];
  const passages: Passage[] = [];
  const scores: number[] = [];
  const nodes: Record<string, unknown>[] = [];
  let allText = "";

  for (const page of doc.pages) {
    const f = pageFacts(page);
    const seo = resolveSeo(doc, page, name, where);
    const text = [f.h1, ...f.headings, ...f.paragraphs, ...f.faqs.flatMap((x) => [x.q, x.a])].join(" ");
    allText += ` ${text}`;
    const ld = jsonLd(doc, page, name, where)["@graph"] as Record<string, unknown>[];
    nodes.push(...ld);
    crawled.push({
      url: seo.canonical, status: 200, depth: page.id === doc.startPageId ? 0 : 1, title: seo.title, metaDescription: seo.description, h1: f.h1 ? [f.h1] : [], headings: f.headings.slice(0, 20),
      words: text ? text.split(/\s+/).length : 0, canonical: seo.canonical, noindex: seo.noindex, images: f.images.length, imagesNoAlt: f.images.filter((i) => !i.alt).length,
      questionHeadings: [f.h1, ...f.headings].filter((h) => /\?\s*$/.test(h)).length + f.faqs.length, schemaTypes: [...new Set(ld.map((n) => String(n["@type"])))],
      internalLinks: navItems(page), phones: doc.site?.phone ? [doc.site.phone] : [],
    });
    const sc = scorePage(pageHtml(page), pagePath(doc, page) || "/");
    if (sc.score !== null) scores.push(sc.score);
    passages.push(...sc.passages);
  }

  const schema = summarizeSchema(nodes);
  const slugs = doc.pages.map((p) => `${p.slug} ${p.name}`.toLowerCase());
  const any = (re: RegExp) => slugs.some((s) => re.test(s));
  const site = doc.site;
  const trust = {
    about: any(/about|story|team|who we are/),
    contact: !!(site?.phone || site?.email) || any(/contact/),
    policy: any(/privacy|terms|policy/),
    author: any(/team|trainers|about|owner|founder/) || !!site?.businessName,
    dates: !!site?.foundingYear,
    reviews: doc.pages.some((p) => has(p, "testimonials", "reviews")),
    sources: 0,
  };
  const hasAddress = !!(site?.address.street || site?.address.city);
  const businessType = type ?? detectBusinessType(allText, schema.types, !!site?.phone && hasAddress);
  const robots = robotsTxt(site, where);
  const llms = siteLlms(doc, name, where);
  const homePage = doc.pages.find((p) => p.id === doc.startPageId) ?? doc.pages[0];

  return assemble({
    host, brandName: name, url: where.origin, businessType, pages: crawled, passages, pageScores: scores, schema, sameAs: site?.sameAs ?? [], wikidata: "not-checked", trust,
    robotsText: robots, llmsText: llms, llmsFull: true, // the platform serves llms-full.txt for every published site
    home: homePage ? { status: 200, words: crawled[0]?.words ?? 0, hasViewport: true, hasLang: true, clientOnly: false, outbound: [], text: allText.slice(0, 2000) } : null,
    // The platform serves a sitemap, robots.txt and real 404s for every published site; what needs a live request is left unmeasured.
    technical: { httpToHttps: where.origin.startsWith("https:") ? true : null, hostsAgree: null, missingPageStatus: 404, sitemapFound: true, sitemapUrls: crawled.length, robotsFound: true, robotsBlocksAll: false, speed: null },
    notes: ["Preview of the working copy: speed, redirects and the brand lookup need the live site, so a live scan after publishing adds them."],
  });
}
