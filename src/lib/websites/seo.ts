// What a published website tells search engines and AI crawlers, built from its document: the page title, description, share image and
// canonical address, the JSON-LD (structured data), and the generated robots.txt, sitemap.xml, llms.txt and llms-full.txt. Pure functions.
// Nothing is invented: a field the owner left empty is derived from the page's own text, or left out.

import { childrenOf, isContainer, type AnyNode, type FunnelDoc, type PageDoc } from "@/components/builder/model";
import { cleanText, cleanUrl, DESC_MAX, TITLE_MAX, type SiteProfile } from "@/components/builder/site-seo";

/** Where a site is being served: its origin, and the path prefix before its pages ("" on its own domain, "/site/<slug>" on the platform). */
export interface Where { origin: string; prefix: string }

const stripHtml = (s: string): string => s.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export interface PageFacts { h1: string; headings: string[]; paragraphs: string[]; images: { url: string; alt: string }[]; faqs: { q: string; a: string }[] }

/** The readable content of a page: headings, text, images and FAQ pairs, in page order. */
export function pageFacts(page: PageDoc): PageFacts {
  const out: PageFacts = { h1: "", headings: [], paragraphs: [], images: [], faqs: [] };
  const walk = (nodes: AnyNode[]) => {
    for (const n of nodes) {
      if (isContainer(n)) { walk(childrenOf(n)); continue; }
      const p = n.props;
      if (n.type === "headline") { const t = stripHtml(str(p.text)); if (t) { if (!out.h1) out.h1 = t; else out.headings.push(t); } }
      else if (n.type === "subheadline") { const t = stripHtml(str(p.text)); if (t) out.headings.push(t); }
      else if (n.type === "paragraph") { const t = stripHtml(str(p.text)); if (t) out.paragraphs.push(t); }
      else if (n.type === "richText") { const t = stripHtml(str(p.html)); if (t) out.paragraphs.push(t); }
      else if (n.type === "bulletList" && Array.isArray(p.items)) { const t = p.items.map((x) => stripHtml(String(x))).filter(Boolean).join(". "); if (t) out.paragraphs.push(t); }
      else if (n.type === "image") { const url = cleanUrl(p.url); if (url) out.images.push({ url, alt: cleanText(p.alt, 160) }); }
      else if (n.type === "faq" && Array.isArray(p.items)) {
        for (const item of p.items) { const [q, ...rest] = String(item).split("|"); const a = rest.join("|"); if (stripHtml(q) && stripHtml(a)) out.faqs.push({ q: cleanText(stripHtml(q), 200), a: cleanText(stripHtml(a), 600) }); }
      }
    }
  };
  walk(page.tree);
  return out;
}

const isHome = (doc: FunnelDoc, page: PageDoc): boolean => page.id === doc.startPageId;
const cut = (s: string, max: number): string => (s.length <= max ? s : `${s.slice(0, max - 1).replace(/\s+\S*$/, "")}…`);

export const siteNameOf = (doc: FunnelDoc, recordName: string): string => cleanText(doc.site?.businessName || recordName || doc.title, 80) || "Website";

export const pagePath = (doc: FunnelDoc, page: PageDoc): string => (isHome(doc, page) ? "" : `/${page.slug}`);
export const pageUrl = (w: Where, doc: FunnelDoc, page: PageDoc): string => `${w.prefix}${pagePath(doc, page)}` ? `${w.origin}${w.prefix}${pagePath(doc, page)}` : `${w.origin}/`;
export const homeUrl = (w: Where): string => `${w.origin}${w.prefix || "/"}`;

export interface ResolvedSeo { title: string; description: string; image: string; noindex: boolean; canonical: string; lang: string; /** hreflang map for the home page when the site has other-language versions (includes x-default). */ languages: Record<string, string> }

/** "Add to every page title", unless the title already ends with it. */
const withSuffix = (title: string, suffix = ""): string => (suffix && !title.endsWith(suffix) ? `${title} ${suffix}` : title);

/** The title, description, image and canonical of a page: the owner's own values first, then what the page itself says. */
export function resolveSeo(doc: FunnelDoc, page: PageDoc, siteName: string, w: Where): ResolvedSeo {
  const f = pageFacts(page);
  const s = page.seo;
  const home = isHome(doc, page);
  const norm = (t: string): string => t.toLowerCase().replace(/[^a-z0-9]/g, "");
  // A headline that only repeats the business name (or decorates it, like "[IRON FORGE].") adds nothing to the title.
  const useH1 = f.h1 && norm(f.h1).length > 3 && !norm(f.h1).includes(norm(siteName)) && !norm(siteName).includes(norm(f.h1));
  const derivedTitle = home ? (useH1 ? `${siteName} | ${f.h1}` : siteName) : `${page.name} | ${siteName}`;
  const pickDesc = f.paragraphs.find((t) => t.length >= 50) ?? f.paragraphs[0] ?? f.headings[0] ?? "";
  const image = s?.image || doc.site?.image || doc.site?.logo || f.images[0]?.url || "";
  const abs = image ? (image.startsWith("/") ? `${w.origin}${image}` : image) : "";
  return {
    title: cut(withSuffix(s?.title || derivedTitle, doc.site?.titleSuffix), TITLE_MAX),
    description: cut(s?.description || doc.site?.description || pickDesc, DESC_MAX - 15),
    image: abs,
    noindex: s?.noindex === true || doc.site?.hidden === true,
    canonical: pageUrl(w, doc, page),
    lang: s?.lang || doc.site?.language || "en",
    // Only the home page is tied to the other-language versions (each is another site's home); inner pages have no known counterpart.
    languages: home && doc.site?.languages?.length ? { [doc.site.language || "en"]: pageUrl(w, doc, page), ...Object.fromEntries(doc.site.languages.map((l) => [l.code, l.url])), "x-default": pageUrl(w, doc, page) } : {},
  };
}

type Json = Record<string, unknown>;

function address(a: SiteProfile["address"]): Json | undefined {
  if (!a.street && !a.city && !a.postalCode) return undefined;
  return { "@type": "PostalAddress", ...(a.street ? { streetAddress: a.street } : {}), ...(a.city ? { addressLocality: a.city } : {}), ...(a.region ? { addressRegion: a.region } : {}), ...(a.postalCode ? { postalCode: a.postalCode } : {}), ...(a.country ? { addressCountry: a.country } : {}) };
}

/** Structured data for a page: the business (LocalBusiness only when an address is given), the WebSite, a breadcrumb, and FAQPage when the page has a FAQ. */
export function jsonLd(doc: FunnelDoc, page: PageDoc, siteName: string, w: Where, updatedAt?: number): Json {
  const site = doc.site;
  const graph: Json[] = [];
  const home = homeUrl(w);
  const addr = site ? address(site.address) : undefined;
  const asLocal = site?.kind === "local" && !!addr;
  graph.push({
    "@type": asLocal ? "LocalBusiness" : "Organization", "@id": `${home}#business`, name: siteName, url: home,
    ...(site?.logo ? { logo: site.logo.startsWith("/") ? `${w.origin}${site.logo}` : site.logo } : {}),
    ...(site?.phone ? { telephone: site.phone } : {}), ...(site?.email ? { email: site.email } : {}),
    ...(addr ? { address: addr } : {}), ...(site?.foundingYear ? { foundingDate: site.foundingYear } : {}),
    ...(site?.sameAs.length ? { sameAs: site.sameAs } : {}),
  });
  graph.push({ "@type": "WebSite", "@id": `${home}#website`, url: home, name: siteName, inLanguage: site?.language || "en", publisher: { "@id": `${home}#business` } });
  if (!isHome(doc, page)) {
    graph.push({ "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: home }, { "@type": "ListItem", position: 2, name: page.name, item: pageUrl(w, doc, page) }] });
  }
  const s = page.seo;
  if (s?.schema || s?.showUpdated) {
    const type = { about: "AboutPage", contact: "ContactPage", article: "Article", service: "Service", localbusiness: "LocalBusiness", organization: "Organization", product: "Product", event: "Event", "": "WebPage" }[s.schema ?? ""];
    const url = pageUrl(w, doc, page);
    const r = resolveSeo(doc, page, siteName, w);
    graph.push({ "@type": type, "@id": `${url}#page`, url, name: r.title, ...(r.description ? { description: r.description } : {}), ...(s.showUpdated && updatedAt ? { dateModified: new Date(updatedAt).toISOString() } : {}), ...(s.schema === "article" ? { headline: r.title, publisher: { "@id": `${home}#business` } } : {}), ...(s.schema === "service" ? { provider: { "@id": `${home}#business` } } : {}) });
  }
  // Blocks the owner built by hand, written as they typed them. A plain address text becomes a PostalAddress, an upload path becomes a full link.
  for (const b of s?.blocks ?? []) {
    const node: Json = { "@type": b.type };
    for (const p of b.props) node[p.name] = p.name === "address" ? { "@type": "PostalAddress", streetAddress: p.value } : p.value.startsWith("/") ? `${w.origin}${p.value}` : p.value;
    graph.push(node);
  }
  // A question the page already shows is listed once.
  const onPage = pageFacts(page).faqs;
  const faqs = [...onPage, ...(s?.faqs ?? []).filter((x) => !onPage.some((y) => y.q.toLowerCase() === x.q.toLowerCase()))];
  if (faqs.length) graph.push({ "@type": "FAQPage", mainEntity: faqs.map((x) => ({ "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: x.a } })) });
  return { "@context": "https://schema.org", "@graph": graph };
}

/** JSON for a <script type="application/ld+json"> tag: "<" is escaped so nothing in the data can close the tag. */
export const jsonLdText = (data: Json): string => JSON.stringify(data).replace(/</g, "\\u003c");

// ─── Crawl files ─────────────────────────────────────────────────────────────

/** Crawlers that only collect training data. The other AI bots (search and answer bots) are never blocked by a policy. */
export const TRAINING_BOTS = ["GPTBot", "CCBot", "Bytespider", "Google-Extended", "anthropic-ai", "Applebot-Extended", "cohere-ai", "Meta-ExternalAgent"] as const;

export function robotsTxt(site: SiteProfile | undefined, w: Where, sitemap = true): string {
  const policy = site?.ai.policy ?? "allow-all";
  const lines = ["User-agent: *", "Allow: /", ""];
  if (policy !== "allow-all") for (const b of TRAINING_BOTS) lines.push(`User-agent: ${b}`, "Disallow: /", "");
  if (sitemap) lines.push(`Sitemap: ${w.origin}${w.prefix}/sitemap.xml`);
  return `${lines.join("\n")}\n`;
}

const xml = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function sitemapXml(doc: FunnelDoc, w: Where, publishedAt: number): string {
  const last = new Date(publishedAt).toISOString().slice(0, 10);
  const urls = doc.pages.filter((p) => !doc.site?.hidden && !p.seo?.noindex && !p.seo?.noSitemap && p.pageType !== "thankyou").map((p) => `  <url><loc>${xml(pageUrl(w, doc, p))}</loc><lastmod>${last}</lastmod></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}

export function llmsTxt(doc: FunnelDoc, siteName: string, w: Where, full = false): string {
  const home = doc.pages.find((p) => p.id === doc.startPageId) ?? doc.pages[0];
  const summary = home ? resolveSeo(doc, home, siteName, w).description : "";
  const lines = [`# ${siteName}`, "", summary ? `> ${summary}` : "", ""];
  const pages = doc.pages.filter((p) => !doc.site?.hidden && !p.seo?.noindex && p.pageType !== "thankyou");
  if (!full) {
    lines.push("## Pages", "");
    for (const p of pages) { const r = resolveSeo(doc, p, siteName, w); lines.push(`- [${p.name.replace(/[\[\]]/g, "")}](${r.canonical})${r.description ? `: ${r.description}` : ""}`); }
  } else {
    for (const p of pages) {
      const f = pageFacts(p);
      lines.push(`## ${p.name}`, "", pageUrl(w, doc, p), "");
      if (f.h1) lines.push(`### ${f.h1}`, "");
      for (const h of f.headings) lines.push(`#### ${h}`);
      for (const t of f.paragraphs) lines.push("", t);
      for (const q of f.faqs) lines.push("", `Q: ${q.q}`, `A: ${q.a}`);
      lines.push("");
    }
  }
  return `${lines.filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n").trim()}\n`;
}
