// The checks. Every check has a status (pass, warn, fail or unknown), what was found, how to fix it, and tags saying which of SEO, AEO and GEO it
// counts toward. A check that could not be measured is "unknown" and counts for nothing, for or against.

import type { CrawledPage, SchemaSummary } from "@/lib/ai-audit/crawl";
import { crawlerReport } from "./crawlers";
import { validateLlmsTxt } from "./llmstxt";
import type { BusinessType, Check, Status } from "./types";

export interface Facts {
  url: string;
  businessType: BusinessType;
  /** Home page, read from the raw HTML (what a crawler that runs no JavaScript sees). Null when it could not be fetched. */
  home: { status: number; words: number; hasViewport: boolean; hasLang: boolean; outbound: string[]; text: string; /** The skill's test: a JavaScript app root with almost no text and little text on the page. */ clientOnly?: boolean } | null;
  pages: CrawledPage[];
  /** Technical files and speed; null when none could be read. */
  technical: {
    httpToHttps: boolean | null; hostsAgree: boolean | null; missingPageStatus: number | null; sitemapFound: boolean; sitemapUrls: number;
    robotsFound: boolean; robotsBlocksAll: boolean; speed: number | null;
  } | null;
  robotsText: string | null;
  llmsText: string | null;
  /** llms-full.txt exists (the skill counts it toward the top llms.txt tiers). */
  llmsFull?: boolean;
  schema: SchemaSummary;
  /** Mean citability of the passages on each page that had any. */
  citability: number | null;
  passageStats: { passages: number; answerLength: number; withNumbers: number };
  sameAs: string[];
  wikidata: "found" | "not-found" | "not-checked";
  trust: { about: boolean; contact: boolean; policy: boolean; author: boolean; dates: boolean; reviews: boolean; sources: number };
  /** Full scans only: the AI content judge's answer (or why there is none). Absent on quick scans, where it is not run. */
  judgment?: { scores: { expertise: number; experience: number; authority: number; trust: number; gaps: string[] } | null; why: string };
}

type Def = Omit<Check, "status" | "detail" | "fix"> & { status: Status; detail: string; fix: string };
const C = (d: Def): Check => ({ ...d, fix: d.status === "pass" || d.status === "unknown" ? "" : d.fix });
const grade = (ok: number, total: number, passAt = 0.9, warnAt = 0.5): Status => (total === 0 ? "unknown" : ok / total >= passAt ? "pass" : ok / total >= warnAt ? "warn" : "fail");
const pct = (ok: number, total: number): string => (total === 0 ? "none" : `${ok} of ${total}`);

export function buildChecks(f: Facts): Check[] {
  const out: Check[] = [];
  const ok = f.pages.filter((p) => p.status >= 200 && p.status < 400);
  const t = f.technical;
  const local = f.businessType === "local";

  // ── Technical foundations ──
  out.push(C({ id: "https", label: "Secure connection (HTTPS)", category: "technical", weight: 2, tags: ["seo", "geo"], impact: 4, effort: 2,
    status: !t || t.httpToHttps === null ? (f.url.startsWith("https:") ? "pass" : "fail") : t.httpToHttps ? "pass" : "fail",
    detail: f.url.startsWith("https:") ? "The site is served over HTTPS." : "The site is served over plain HTTP.", fix: "Turn on HTTPS and redirect every http:// address to https://." }));
  out.push(C({ id: "ssr", label: "Content is in the page itself", category: "technical", weight: 4, tags: ["seo", "aeo", "geo"], impact: 5, effort: 4,
    status: !f.home ? "unknown" : f.home.clientOnly ? "fail" : f.home.words >= 40 ? "pass" : "warn",
    detail: f.home ? (f.home.clientOnly ? `The page is drawn by JavaScript: a crawler that does not run it sees only about ${f.home.words} words.` : `A crawler that does not run JavaScript sees about ${f.home.words} words on the home page.`) : "The home page could not be read.",
    fix: "Most AI crawlers do not run JavaScript. Make sure the page's text is in the HTML the server sends, not drawn later in the browser." }));
  out.push(C({ id: "home-ok", label: "Home page loads", category: "technical", weight: 3, tags: ["seo"], impact: 5, effort: 3,
    status: !f.home ? "fail" : f.home.status >= 200 && f.home.status < 300 ? "pass" : f.home.status < 400 ? "warn" : "fail",
    detail: f.home ? `The home page answered with status ${f.home.status}.` : "The home page could not be fetched.", fix: "Make the home page load reliably with a normal 200 response." }));
  out.push(C({ id: "mobile", label: "Mobile-friendly page setup", category: "technical", weight: 2, tags: ["seo"], impact: 4, effort: 1,
    status: !f.home ? "unknown" : f.home.hasViewport ? "pass" : "fail", detail: f.home?.hasViewport ? "The page sets a mobile viewport." : "The page has no mobile viewport tag.", fix: 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> to the page head.' }));
  out.push(C({ id: "speed", label: "Page speed on mobile", category: "technical", weight: 3, tags: ["seo", "geo"], impact: 4, effort: 4,
    status: !t || t.speed === null ? "unknown" : t.speed >= 90 ? "pass" : t.speed >= 50 ? "warn" : "fail",
    detail: t?.speed != null ? `Google's mobile speed test scored ${t.speed} out of 100.` : "The speed test could not be read.", fix: "Compress images, remove unused scripts and use a faster host to lift the mobile speed score." }));
  out.push(C({ id: "sitemap", label: "Sitemap", category: "technical", weight: 2, tags: ["seo", "geo"], impact: 3, effort: 1,
    status: !t ? "unknown" : t.sitemapFound ? "pass" : "fail", detail: t?.sitemapFound ? `A sitemap lists ${t.sitemapUrls} addresses.` : "No sitemap.xml was found.", fix: "Publish a sitemap.xml and list it in robots.txt so crawlers find every page." }));
  out.push(C({ id: "robots", label: "robots.txt lets crawlers in", category: "technical", weight: 3, tags: ["seo", "geo"], impact: 5, effort: 1,
    status: !t ? "unknown" : t.robotsBlocksAll ? "fail" : t.robotsFound ? "pass" : "warn",
    detail: !t ? "robots.txt could not be read." : t.robotsBlocksAll ? "robots.txt closes the whole site to crawlers." : t.robotsFound ? "robots.txt is present and does not block the site." : "There is no robots.txt.", fix: "Publish a robots.txt that allows crawlers and points to the sitemap." }));
  out.push(C({ id: "canonical", label: "Canonical addresses", category: "technical", weight: 1, tags: ["seo"], impact: 2, effort: 1,
    status: grade(ok.filter((p) => p.canonical).length, ok.length, 0.8, 0.4), detail: `${pct(ok.filter((p) => p.canonical).length, ok.length)} pages name their canonical address.`, fix: "Add a canonical link tag to every page so search engines know the preferred address." }));
  out.push(C({ id: "indexable", label: "Pages can be indexed", category: "technical", weight: 3, tags: ["seo"], impact: 5, effort: 1,
    status: ok.length === 0 ? "unknown" : ok.some((p) => p.noindex) ? "fail" : "pass", detail: ok.some((p) => p.noindex) ? `${ok.filter((p) => p.noindex).length} page(s) tell search engines not to index them.` : "No page is hidden from search engines.", fix: "Remove the noindex tag from pages that should appear in search." }));
  out.push(C({ id: "missing-404", label: "Missing pages return 404", category: "technical", weight: 1, tags: ["seo"], impact: 2, effort: 2,
    status: !t || t.missingPageStatus === null ? "unknown" : t.missingPageStatus === 404 || t.missingPageStatus === 410 ? "pass" : "warn", detail: t?.missingPageStatus != null ? `A made-up address answered with status ${t.missingPageStatus}.` : "Not measured.", fix: "Make unknown addresses return a real 404 page, not a normal page." }));
  out.push(C({ id: "host-agree", label: "www and non-www agree", category: "technical", weight: 1, tags: ["seo"], impact: 2, effort: 1,
    status: !t || t.hostsAgree === null ? "unknown" : t.hostsAgree ? "pass" : "warn", detail: t?.hostsAgree === false ? "The www and non-www addresses show the site separately." : "Both addresses end up in the same place.", fix: "Redirect one version (with or without www) to the other." }));

  // ── On-page SEO (also technical) ──
  out.push(C({ id: "titles", label: "Page titles", category: "technical", weight: 3, tags: ["seo"], impact: 4, effort: 1,
    status: grade(ok.filter((p) => p.title.length >= 10 && p.title.length <= 65).length, ok.length), detail: `${pct(ok.filter((p) => p.title.length >= 10 && p.title.length <= 65).length, ok.length)} pages have a title of 10 to 65 characters.`, fix: "Give every page its own title of 10 to 65 characters with the main topic and the business name." }));
  out.push(C({ id: "descriptions", label: "Meta descriptions", category: "technical", weight: 2, tags: ["seo"], impact: 3, effort: 1,
    status: grade(ok.filter((p) => p.metaDescription.length >= 70 && p.metaDescription.length <= 170).length, ok.length), detail: `${pct(ok.filter((p) => p.metaDescription.length >= 70 && p.metaDescription.length <= 170).length, ok.length)} pages have a description of 70 to 170 characters.`, fix: "Write a 120 to 155 character description for every page that says what the page offers." }));
  out.push(C({ id: "h1", label: "One main heading per page", category: "technical", weight: 2, tags: ["seo", "aeo"], impact: 3, effort: 1,
    status: grade(ok.filter((p) => p.h1.length === 1).length, ok.length), detail: `${pct(ok.filter((p) => p.h1.length === 1).length, ok.length)} pages have exactly one H1.`, fix: "Give every page exactly one H1 that names what the page is about." }));
  const images = ok.reduce((s, p) => s + p.images, 0), noAlt = ok.reduce((s, p) => s + p.imagesNoAlt, 0);
  out.push(C({ id: "alt", label: "Image descriptions (alt text)", category: "technical", weight: 1, tags: ["seo"], impact: 2, effort: 2,
    status: images === 0 ? "unknown" : noAlt / images <= 0.1 ? "pass" : noAlt / images <= 0.4 ? "warn" : "fail", detail: images ? `${noAlt} of ${images} images have no alt text.` : "No images were found.", fix: "Add short, plain alt text to every meaningful image." }));
  out.push(C({ id: "internal-links", label: "Pages link to each other", category: "technical", weight: 1, tags: ["seo"], impact: 2, effort: 2,
    status: ok.length < 2 ? "unknown" : grade(ok.filter((p) => p.internalLinks >= 3).length, ok.length, 0.8, 0.4), detail: `${pct(ok.filter((p) => p.internalLinks >= 3).length, ok.length)} pages have three or more links to other pages.`, fix: "Link each page to related pages so crawlers and visitors can move through the site." }));
  out.push(C({ id: "language", label: "Language is declared", category: "technical", weight: 1, tags: ["seo"], impact: 2, effort: 1,
    status: !f.home ? "unknown" : f.home.hasLang ? "pass" : "warn", detail: f.home?.hasLang ? "The page declares its language." : "The page does not declare a language.", fix: 'Add lang="en" (or your language) to the <html> tag.' }));

  // ── Structured data ──
  const types = f.schema.types.map((x) => x.toLowerCase());
  const hasType = (...n: string[]) => n.some((x) => types.some((y) => y.includes(x.toLowerCase())));
  const hasOrg = hasType("organization", "localbusiness", "restaurant", "store", "dentist", "gym", "salon", "clinic") || !!f.schema.business;
  out.push(C({ id: "schema-any", label: "Structured data (JSON-LD)", category: "schema", weight: 3, tags: ["seo", "aeo", "geo"], impact: 4, effort: 2,
    status: ok.length === 0 ? "unknown" : f.schema.types.length ? "pass" : "fail", detail: f.schema.types.length ? `Found: ${f.schema.types.slice(0, 6).join(", ")}.` : "No structured data was found.", fix: "Add JSON-LD describing the business so search and AI systems can read it as facts." }));
  out.push(C({ id: "schema-org", label: local ? "LocalBusiness details" : "Organization details", category: "schema", weight: 3, tags: ["seo", "geo"], impact: 4, effort: 2,
    status: ok.length === 0 ? "unknown" : hasOrg ? (f.schema.business && !(f.schema.business.address && f.schema.business.phone) && local ? "warn" : "pass") : "fail",
    detail: hasOrg ? "The business is described in structured data." : "The business itself is not described in structured data.", fix: local ? "Add LocalBusiness data with name, address, phone, opening hours and map position." : "Add Organization data with name, logo, website and social profiles." }));
  out.push(C({ id: "schema-website", label: "WebSite data", category: "schema", weight: 1, tags: ["seo", "geo"], impact: 2, effort: 1,
    status: ok.length === 0 ? "unknown" : hasType("website") ? "pass" : "warn", detail: hasType("website") ? "WebSite data is present." : "No WebSite data was found.", fix: "Add WebSite structured data with the site name and address." }));
  const qHeads = ok.reduce((s, p) => s + p.questionHeadings, 0);
  out.push(C({ id: "schema-faq", label: "FAQ structured data", category: "schema", weight: 2, tags: ["aeo", "geo"], impact: 3, effort: 2,
    status: ok.length === 0 ? "unknown" : f.schema.faq ? "pass" : qHeads > 0 ? "warn" : "fail", detail: f.schema.faq ? "FAQ data is present." : qHeads ? "There are question headings but no FAQ data." : "No FAQ data was found.", fix: "Add a short FAQ with the real questions customers ask, and mark it up as FAQPage." }));

  // ── AI crawler access and llms.txt (platform) ──
  const cr = crawlerReport(f.robotsText);
  out.push(C({ id: "ai-crawlers", label: "AI crawlers are allowed in", category: "citability", weight: 4, tags: ["geo"], impact: 5, effort: 1,
    status: cr.score === null ? "unknown" : cr.blockedCritical === 0 ? "pass" : cr.blockedCritical <= 2 ? "warn" : "fail",
    detail: cr.score === null ? "robots.txt could not be read." : cr.blockedCritical ? `${cr.blockedCritical} important AI crawler(s) are blocked.` : "No important AI crawler is blocked.", fix: "Edit robots.txt to allow GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot and Googlebot." }));
  const llms = validateLlmsTxt(f.llmsText, !!f.llmsFull);
  out.push(C({ id: "llms-txt", label: "llms.txt for AI systems", category: "citability", weight: 3, tags: ["geo"], impact: 3, effort: 1,
    status: f.llmsText === null && !f.robotsText ? "unknown" : llms.score >= 70 ? "pass" : llms.score > 0 ? "warn" : "fail", detail: llms.present ? `llms.txt scores ${llms.score} out of 100.` : "There is no llms.txt file.", fix: llms.issues.join(" ") || "Publish an llms.txt with a title, a short summary and links to your main pages." }));
  out.push(C({ id: "sitemap-robots", label: "Sitemap listed in robots.txt", category: "citability", weight: 1, tags: ["seo", "geo"], impact: 2, effort: 1,
    status: f.robotsText === null ? "unknown" : cr.sitemapListed ? "pass" : "warn", detail: cr.sitemapListed ? "robots.txt points to the sitemap." : "robots.txt does not mention the sitemap.", fix: "Add a Sitemap: line with the sitemap address to robots.txt." }));

  // ── Citability and answer shape ──
  const cit = f.citability;
  out.push(C({ id: "citability", label: "Passages worth quoting", category: "citability", weight: 4, tags: ["aeo", "geo"], impact: 5, effort: 4,
    status: cit === null ? "unknown" : cit >= 65 ? "pass" : cit >= 45 ? "warn" : "fail", detail: cit === null ? "There was not enough text to judge." : `The best passages score ${cit} out of 100 for being quotable.`,
    fix: "Rewrite key passages as self-contained answers of 130 to 170 words: lead with a direct statement, name the subject, add a real number or fact." }));
  const ps = f.passageStats;
  out.push(C({ id: "answer-length", label: "Answer-sized passages", category: "citability", weight: 2, tags: ["aeo", "geo"], impact: 3, effort: 3,
    status: ps.passages === 0 ? "unknown" : grade(ps.answerLength, ps.passages, 0.3, 0.1), detail: `${ps.answerLength} of ${ps.passages} passages are 80 to 220 words, the length AI answers like to quote.`, fix: "Group related points under one clear heading and write each answer in a single focused passage." }));
  out.push(C({ id: "question-headings", label: "Headings written as questions", category: "citability", weight: 3, tags: ["aeo"], impact: 4, effort: 2,
    status: ok.length === 0 ? "unknown" : qHeads >= 3 ? "pass" : qHeads >= 1 ? "warn" : "fail", detail: `${qHeads} heading(s) are phrased as questions people ask.`, fix: "Turn some headings into the questions customers type, then answer each in the first sentence below." }));
  out.push(C({ id: "numbers", label: "Facts and numbers", category: "citability", weight: 2, tags: ["aeo", "geo"], impact: 3, effort: 2,
    status: ps.passages === 0 ? "unknown" : grade(ps.withNumbers, ps.passages, 0.4, 0.15), detail: `${ps.withNumbers} of ${ps.passages} passages contain a number, year or price.`, fix: "Add the real figures you already have: years in business, prices, opening hours, results." }));

  // ── Content, trust and E-E-A-T ──
  const tr = f.trust;
  const yes = (b: boolean, unknown = false): Status => (unknown ? "unknown" : b ? "pass" : "fail");
  const noPages = ok.length === 0;
  out.push(C({ id: "about", label: "About page", category: "eeat", weight: 2, tags: ["seo", "geo"], impact: 3, effort: 2, status: yes(tr.about, noPages), detail: tr.about ? "An About page is linked." : "No About page was found.", fix: "Add an About page that says who is behind the business, where it is and what it stands for." }));
  out.push(C({ id: "contact", label: "Contact details", category: "eeat", weight: 3, tags: ["seo", "geo"], impact: 4, effort: 1, status: yes(tr.contact, noPages), detail: tr.contact ? "A phone number, email or contact page is available." : "No contact details were found.", fix: "Show a phone number, email and address, and link a Contact page from every page." }));
  out.push(C({ id: "policies", label: "Privacy and terms pages", category: "eeat", weight: 1, tags: ["geo"], impact: 2, effort: 1, status: yes(tr.policy, noPages), detail: tr.policy ? "Privacy or terms pages are linked." : "No privacy or terms page was found.", fix: "Add privacy and terms pages and link them in the footer." }));
  out.push(C({ id: "author", label: "A named person or team", category: "eeat", weight: 2, tags: ["geo"], impact: 3, effort: 2, status: yes(tr.author, noPages), detail: tr.author ? "A named author, owner or team is shown." : "No named author, owner or team was found.", fix: "Name the owner, team or author, with a short line about their experience." }));
  out.push(C({ id: "dates", label: "Dates and freshness", category: "eeat", weight: 1, tags: ["geo"], impact: 2, effort: 2, status: yes(tr.dates, noPages), detail: tr.dates ? "Publish or update dates are visible." : "No publish or update dates were found.", fix: "Show when content was published or last updated." }));
  out.push(C({ id: "reviews", label: "Reviews and testimonials", category: "eeat", weight: 2, tags: ["geo"], impact: 3, effort: 2, status: yes(tr.reviews, noPages), detail: tr.reviews ? "Reviews or testimonials are shown." : "No reviews or testimonials were found.", fix: "Show real customer reviews with names and link your Google reviews." }));
  out.push(C({ id: "sources", label: "Links out to sources", category: "eeat", weight: 1, tags: ["geo"], impact: 2, effort: 2, status: noPages ? "unknown" : tr.sources >= 2 ? "pass" : tr.sources === 1 ? "warn" : "fail", detail: `${tr.sources} outbound link(s) to other sites.`, fix: "Link to trusted sources that back up your claims." }));

  // ── The AI content judge (full scans) ──
  if (f.judgment) {
    const j = f.judgment.scores;
    const mean = j ? (j.expertise + j.experience + j.authority + j.trust) / 4 : 0;
    out.push(C({ id: "ai-judgment", label: "Expertise and trust as an AI reads it", category: "eeat", weight: 3, tags: ["geo"], impact: 3, effort: 3,
      status: !j ? "unknown" : mean >= 7 ? "pass" : mean >= 5 ? "warn" : "fail",
      detail: j ? `Scored ${Math.round(mean * 10) / 10} out of 10 (expertise ${j.expertise}, experience ${j.experience}, authority ${j.authority}, trust ${j.trust}). Gaps: ${j.gaps.join(" ")}` : `Not measured: ${f.judgment.why || "the AI review was not available"}`,
      fix: j ? j.gaps.join(" ") : "" }));
  }

  // ── Brand and entity ──
  out.push(C({ id: "same-as", label: "Official profiles linked", category: "brand", weight: 3, tags: ["geo"], impact: 3, effort: 1,
    status: noPages ? "unknown" : f.sameAs.length >= 3 ? "pass" : f.sameAs.length >= 1 ? "warn" : "fail", detail: f.sameAs.length ? `The site links ${f.sameAs.length} official profile(s).` : "No social, maps or directory profiles are linked.", fix: "Link your Google Business Profile, LinkedIn, Facebook, Instagram and YouTube from the site and list them in the structured data." }));
  out.push(C({ id: "wikidata", label: "Known as an entity (Wikidata)", category: "brand", weight: 2, tags: ["geo"], impact: 2, effort: 5,
    status: f.wikidata === "not-checked" ? "unknown" : f.wikidata === "found" ? "pass" : "warn", detail: f.wikidata === "found" ? "The brand has a Wikidata entry." : f.wikidata === "not-found" ? "No Wikidata entry was found. This is common for small businesses." : "Not checked in a quick scan.", fix: "Build recognition over time: press mentions, directory listings and reviews. This cannot be done in a day." }));

  return out;
}
