// Reads one page's HTML into the facts the Page Optimizer checks: title, description, headings in order, the first paragraph under the H1, passages, lists,
// FAQ, structured data, author and date signals, links. Pure: it takes the HTML and the page's address, and never fetches.

import { jsonLdNodes } from "@/lib/ai-audit/crawl";
import { extractBlocks } from "../citability";

const decode = (s: string): string => s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)));
const plain = (html: string): string => decode(html.replace(/<(script|style|noscript)\b[\s\S]*?<\/\1\s*>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const attr = (tag: string, name: string): string => new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(tag)?.[1] ?? "";
const words = (s: string): string[] => s.split(/\s+/).filter(Boolean);

export interface Heading { level: number; text: string; at: number }
export interface PageFacts {
  url: string;
  path: string;
  title: string;
  description: string;
  canonical: string;
  noindex: boolean;
  lang: string;
  headings: Heading[];
  h1: string[];
  /** The first paragraph of five words or more after the first H1 (or after the start of the body when there is no H1). */
  firstParagraph: string;
  /** Every passage (text under a heading), with normal spacing. */
  passages: { heading: string; text: string; words: number }[];
  text: string;
  wordCount: number;
  lists: number;
  orderedLists: number;
  tables: number;
  images: number;
  imagesNoAlt: number;
  faq: { questions: string[]; schemaQuestions: string[]; hasSchema: boolean; hasDetails: boolean };
  schemaTypes: string[];
  hasTakeaways: boolean;
  author: boolean;
  reviewer: boolean;
  dated: boolean;
  links: { internal: number; external: number; tel: boolean; whatsapp: boolean; mailto: boolean; sources: number };
  /** Forms on the page and the most visible fields in one of them. */
  forms: { count: number; maxFields: number };
  /** A link or button that asks for an action (call, book, quote, buy), and how far into the page the first one is (0 to 1). */
  cta: { present: boolean; first: number };
  jsonLd: Record<string, unknown>[];
}

const ACTION = /\b(call|book|buy|order|get (a |your )?(free )?(quote|estimate|offer|started|demo)|request|enquire|inquire|contact|schedule|reserve|appointment|whatsapp|sign up|subscribe|add to cart|shop now)\b/i;
const SOCIAL = /(facebook|instagram|linkedin|youtube|twitter|x|tiktok|pinterest)\.com|youtu\.be|wa\.me|g\.page/i;

export function analyzeHtml(html: string, pageUrl: string): PageFacts {
  const raw = html.replace(/<!--[\s\S]*?-->/g, " ");
  const noChrome = raw.replace(/<(script|style|noscript|nav|footer|header|aside|form)\b[\s\S]*?<\/\1\s*>/gi, " ");
  const metas = [...raw.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
  const meta = (n: string) => metas.find((t) => attr(t, "name").toLowerCase() === n);
  const headings: Heading[] = [...noChrome.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)].map((m) => ({ level: Number(m[1][1]), text: plain(m[2]), at: m.index ?? 0 })).filter((h) => h.text);
  const firstH1 = headings.find((h) => h.level === 1);
  let firstParagraph = "";
  for (const m of noChrome.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p\s*>/gi)) {
    if (firstH1 && (m.index ?? 0) < firstH1.at) continue;
    const t = plain(m[1]);
    if (words(t).length >= 5) { firstParagraph = t; break; }
  }
  const passages = extractBlocks(raw).map((b) => ({ heading: b.heading, text: b.text, words: words(b.text).length }));
  const text = plain(noChrome);
  const nodes = jsonLdNodes(raw);
  const typesOf = (n: Record<string, unknown>): string[] => (Array.isArray(n["@type"]) ? n["@type"] : [n["@type"]]).filter((x): x is string => typeof x === "string");
  const faqNodes = nodes.filter((n) => typesOf(n).includes("FAQPage"));
  const schemaQuestions = faqNodes.flatMap((n) => (Array.isArray(n.mainEntity) ? n.mainEntity : [n.mainEntity])).map((q) => String((q as Record<string, unknown> | undefined)?.name ?? "")).filter(Boolean);
  const questionHeadings = headings.filter((h) => h.level >= 2 && h.level <= 4 && /\?\s*$/.test(h.text)).map((h) => h.text);

  let host = "", path = "/";
  try { const u = new URL(pageUrl); host = u.hostname.replace(/^www\./, ""); path = u.pathname || "/"; } catch { /* keep defaults */ }
  const anchors = [...noChrome.matchAll(/<a\b[^>]*>/gi)].map((m) => attr(m[0], "href").trim()).filter(Boolean);
  let internal = 0, external = 0, sources = 0;
  for (const h of anchors) {
    if (/^(#|javascript:)/i.test(h)) continue;
    try {
      const u = new URL(h, pageUrl);
      if (!/^https?:$/.test(u.protocol)) continue;
      if (u.hostname.replace(/^www\./, "") === host) internal++; else { external++; if (!SOCIAL.test(u.hostname)) sources++; }
    } catch { /* not a link we can read */ }
  }
  const allAnchors = [...raw.matchAll(/<a\b[^>]*>/gi)].map((m) => attr(m[0], "href").trim());
  const imgs = [...noChrome.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  const bodyHtml = noChrome;
  const person = nodes.some((n) => typesOf(n).includes("Person")) || nodes.some((n) => n.author);
  return {
    url: pageUrl, path,
    title: plain(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw)?.[1] ?? "").slice(0, 300),
    description: decode(attr(meta("description") ?? "", "content")).replace(/\s+/g, " ").trim().slice(0, 500),
    canonical: attr([...raw.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).find((t) => attr(t, "rel").toLowerCase() === "canonical") ?? "", "href"),
    noindex: /noindex/i.test(attr(meta("robots") ?? "", "content")),
    lang: /<html\b[^>]*\blang\s*=\s*["']([a-z-]+)/i.exec(raw)?.[1] ?? "",
    headings, h1: headings.filter((h) => h.level === 1).map((h) => h.text),
    firstParagraph, passages, text, wordCount: words(text).length,
    lists: (bodyHtml.match(/<(ul|ol)\b/gi) ?? []).length, orderedLists: (bodyHtml.match(/<ol\b/gi) ?? []).length, tables: (bodyHtml.match(/<table\b/gi) ?? []).length,
    images: imgs.length, imagesNoAlt: imgs.filter((t) => !/\balt\s*=\s*["'][^"']+["']/i.test(t)).length,
    faq: { questions: questionHeadings, schemaQuestions, hasSchema: faqNodes.length > 0, hasDetails: /<details\b/i.test(bodyHtml) },
    schemaTypes: [...new Set(nodes.flatMap(typesOf))].slice(0, 20),
    hasTakeaways: headings.some((h) => /(key )?(takeaways?|points|facts)|at a glance|in short|summary|tl;?dr|quick answer/i.test(h.text)),
    author: person || /rel=["']author|itemprop=["']author|class=["'][^"']*\b(author|byline)\b|\b(written|authored) by\b|\bby\s+[A-Z][a-z]+\s+[A-Z][a-z]+/i.test(bodyHtml),
    reviewer: /\b(medically |clinically |expert |fact[- ])?(reviewed|checked) by\b|"reviewedBy"/i.test(bodyHtml) || nodes.some((n) => n.reviewedBy),
    dated: /<time\b|datePublished|dateModified|\b(last )?(updated|published|modified)( on)?\s*:?\s*(\w+\s+\d{1,2}|\d{1,2}[\s/-]\w+|\d{4})/i.test(raw),
    links: { internal, external, tel: allAnchors.some((h) => /^tel:/i.test(h)), whatsapp: allAnchors.some((h) => /wa\.me|api\.whatsapp\.com|^whatsapp:/i.test(h)), mailto: allAnchors.some((h) => /^mailto:/i.test(h)), sources },
    forms: formStats(raw),
    cta: ctaStats(raw),
    jsonLd: nodes,
  };
}

function formStats(raw: string): { count: number; maxFields: number } {
  const forms = [...raw.matchAll(/<form\b[\s\S]*?<\/form\s*>/gi)].map((m) => m[0]);
  const fields = (f: string): number => [...f.matchAll(/<(input|textarea|select)\b[^>]*>/gi)].filter((m) => m[1].toLowerCase() !== "input" || !/\btype\s*=\s*["']?(hidden|submit|button|image|reset|checkbox|radio)\b/i.test(m[0])).length;
  return { count: forms.length, maxFields: forms.reduce((a, f) => Math.max(a, fields(f)), 0) };
}
function ctaStats(raw: string): { present: boolean; first: number } {
  const body = raw.replace(/<(script|style|noscript)\b[\s\S]*?<\/\1\s*>/gi, " ");
  let first = -1;
  for (const m of body.matchAll(/<(a|button)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi)) {
    const href = attr(m[0], "href");
    if (/^(tel:|mailto:)|wa\.me|api\.whatsapp\.com/i.test(href) || ACTION.test(plain(m[3]))) { first = m.index ?? 0; break; }
  }
  if (first < 0 && /<form\b/i.test(body)) first = body.search(/<form\b/i);
  return { present: first >= 0, first: first >= 0 && body.length ? first / body.length : 1 };
}

/** Sentences on the page that state something specific (a number, a price, a year): candidates for the owner's facts, to be confirmed, never added silently. */
export function factCandidates(f: PageFacts, max = 12): string[] {
  const out: string[] = [];
  for (const p of f.passages) {
    for (const s of p.text.split(/(?<=[.!?])\s+/)) {
      const t = s.trim();
      if (t.length >= 25 && t.length <= 220 && /\d/.test(t) && !out.includes(t)) out.push(t);
      if (out.length >= max) return out;
    }
  }
  return out;
}
