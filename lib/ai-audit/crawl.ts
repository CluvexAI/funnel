// AI Audit, website side: a small, polite crawl of the business's own site plus the technical files around it (robots.txt, sitemap,
// llms.txt, redirects, a made-up page to see how errors behave) and Google's PageSpeed lab test. Everything is fetched through
// safeFetchText (public hosts only, redirects re-checked, size and time caps). The parsers are pure and tested; the network
// functions never throw: a part that cannot be read is left out and the report says so.

import { safeFetchText, normalizePublicUrl } from "@/lib/net/safe-fetch";

// ─── page parsing (pure) ─────────────────────────────────────────────────────

export interface CrawledPage {
  url: string;
  /** HTTP status; 0 when the page could not be fetched at all. */
  status: number;
  depth: number;
  title: string;
  metaDescription: string;
  h1: string[];
  /** H2 and H3 text, trimmed. */
  headings: string[];
  words: number;
  canonical: string;
  noindex: boolean;
  images: number;
  imagesNoAlt: number;
  /** Headings written as a question ("How much does a root canal cost?"). */
  questionHeadings: number;
  /** schema.org types found in the page's JSON-LD. */
  schemaTypes: string[];
  /** Internal links on the page (distinct, after dedupe). */
  internalLinks: number;
  /** Phone numbers in tel: links. */
  phones: string[];
}

const blankPage = (url: string, status: number, depth: number): CrawledPage => ({ url, status, depth, title: "", metaDescription: "", h1: [], headings: [], words: 0, canonical: "", noindex: false, images: 0, imagesNoAlt: 0, questionHeadings: 0, schemaTypes: [], internalLinks: 0, phones: [] });

export interface SchemaBusiness {
  type: string;
  name: boolean; address: boolean; phone: boolean; hours: boolean; geo: boolean; sameAs: boolean; rating: boolean; image: boolean; url: boolean;
}

export interface SchemaSummary { types: string[]; business: SchemaBusiness | null; faq: boolean; phones: string[] }

type Json = Record<string, unknown>;
const strip = (s: string) => s.replace(/\s+/g, " ").trim();
const attr = (tag: string, name: string) => new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(tag)?.[1] ?? "";
const plain = (html: string) => strip(html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"'));

const BUSINESS_TYPE = /LocalBusiness|Restaurant|FoodEstablishment|CafeOrCoffeeShop|Bakery|Dentist|Physician|MedicalBusiness|MedicalClinic|Hospital|HealthClub|ExerciseGym|SportsActivityLocation|BeautySalon|HealthAndBeautyBusiness|DaySpa|RealEstateAgent|EducationalOrganization|School|Store|ProfessionalService|LodgingBusiness|Hotel/i;
const SKIP_EXT = /\.(pdf|jpe?g|png|gif|webp|svg|ico|zip|rar|mp4|mp3|css|js|xml|json|docx?|xlsx?|pptx?)$/i;

/** Every object in the page's JSON-LD blocks, flattening arrays and @graph. */
export function jsonLdNodes(html: string): Json[] {
  const out: Json[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== "object") return;
    out.push(v as Json);
    const g = (v as Json)["@graph"];
    if (g) walk(g);
  };
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { walk(JSON.parse(m[1].trim())); } catch { /* a broken block is the site's problem, ignore it */ }
  }
  return out;
}

const typesOf = (n: Json): string[] => { const t = n["@type"]; return (Array.isArray(t) ? t : [t]).filter((x): x is string => typeof x === "string"); };
const has = (v: unknown): boolean => (Array.isArray(v) ? v.length > 0 : typeof v === "string" ? v.trim() !== "" : !!v && typeof v === "object");

/** What the site's structured data says about the business: which types, and which key fields are filled in. */
export function summarizeSchema(nodes: Json[]): SchemaSummary {
  const types = [...new Set(nodes.flatMap(typesOf))].slice(0, 20);
  const node = nodes.find((n) => typesOf(n).some((t) => BUSINESS_TYPE.test(t)));
  const phones = nodes.map((n) => n.telephone).filter((t): t is string => typeof t === "string");
  return {
    types,
    phones: phones.slice(0, 3),
    faq: nodes.some((n) => typesOf(n).includes("FAQPage")),
    business: node ? {
      type: typesOf(node).find((t) => BUSINESS_TYPE.test(t)) ?? "LocalBusiness",
      name: has(node.name), address: has(node.address), phone: has(node.telephone), hours: has(node.openingHoursSpecification) || has(node.openingHours),
      geo: has(node.geo), sameAs: has(node.sameAs), rating: has(node.aggregateRating), image: has(node.image), url: has(node.url),
    } : null,
  };
}

/** One page's facts and its internal links. `base` is the page's own address. */
export function parsePage(html: string, base: string, status: number, depth: number): { page: CrawledPage; links: string[]; text: string; nodes: Json[] } {
  const tags = (name: string) => [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, "gi"))].map((m) => m[0]);
  const metas = tags("meta");
  const metaBy = (n: string) => metas.find((t) => attr(t, "name").toLowerCase() === n);
  const heading = (level: string) => [...html.matchAll(new RegExp(`<${level}\\b[^>]*>([\\s\\S]*?)</${level}>`, "gi"))].map((m) => plain(m[1])).filter(Boolean);
  const h1 = heading("h1").slice(0, 5), h2 = heading("h2"), h3 = heading("h3");
  const imgs = tags("img");
  const body = html.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, " ");
  const text = plain(body);
  const nodes = jsonLdNodes(html);
  let host = "";
  try { host = new URL(base).hostname.replace(/^www\./, ""); } catch { /* base is always valid here */ }
  const links = new Set<string>();
  for (const a of tags("a")) {
    const href = attr(a, "href").trim();
    if (!href || /^(#|mailto:|tel:|javascript:|whatsapp:)/i.test(href)) continue;
    try {
      const u = new URL(href, base);
      if (!/^https?:$/.test(u.protocol) || u.hostname.replace(/^www\./, "") !== host || SKIP_EXT.test(u.pathname)) continue;
      u.hash = ""; u.search = "";
      const s = u.toString();
      links.add(s.length > 1 && s.endsWith("/") && u.pathname !== "/" ? s.slice(0, -1) : s);
    } catch { /* not a usable link */ }
  }
  const all = [...h2, ...h3];
  return {
    links: [...links].slice(0, 80),
    text: text.slice(0, 30_000),
    nodes,
    page: {
      url: base, status, depth,
      title: strip(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "").slice(0, 200),
      metaDescription: strip(attr(metaBy("description") ?? "", "content")).slice(0, 400),
      h1, headings: all.slice(0, 20),
      words: text ? text.split(" ").length : 0,
      canonical: attr(tags("link").find((t) => attr(t, "rel").toLowerCase() === "canonical") ?? "", "href"),
      noindex: /noindex/i.test(attr(metaBy("robots") ?? "", "content")),
      images: imgs.length,
      imagesNoAlt: imgs.filter((t) => !/\balt\s*=\s*["'][^"']+["']/i.test(t)).length,
      questionHeadings: [...h1, ...all].filter((h) => /\?\s*$/.test(h)).length,
      schemaTypes: [...new Set(nodes.flatMap(typesOf))].slice(0, 10),
      internalLinks: links.size,
      phones: [...new Set(tags("a").map((a) => /^tel:(.+)$/i.exec(attr(a, "href").trim())?.[1] ?? "").filter(Boolean))].slice(0, 5),
    },
  };
}

// ─── robots.txt, sitemap, page speed (pure) ──────────────────────────────────

export const AI_BOTS = ["GPTBot", "OAI-SearchBot", "ClaudeBot", "PerplexityBot", "Google-Extended"] as const;

export interface RobotsInfo {
  /** The `*` group says "Disallow: /" with no "Allow: /": the whole site is closed to crawlers. */
  blocksAll: boolean;
  sitemaps: string[];
  /** Paths the `*` group disallows (used to keep our own crawl polite). */
  disallow: string[];
  ai: Record<string, "allowed" | "blocked">;
}

export function parseRobots(text: string): RobotsInfo {
  const groups: { agents: string[]; disallow: string[]; allow: string[] }[] = [];
  const sitemaps: string[] = [];
  let cur: { agents: string[]; disallow: string[]; allow: string[] } | null = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase(), val = m[2].trim();
    if (key === "sitemap") { if (/^https?:\/\//i.test(val)) sitemaps.push(val); continue; }
    if (key === "user-agent") {
      if (!cur || !lastWasAgent) { cur = { agents: [], disallow: [], allow: [] }; groups.push(cur); }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (key === "disallow" && val) cur.disallow.push(val);
    if (key === "allow" && val) cur.allow.push(val);
  }
  const closed = (g: { disallow: string[]; allow: string[] }) => g.disallow.includes("/") && !g.allow.includes("/");
  const star = groups.find((g) => g.agents.includes("*"));
  const ai: RobotsInfo["ai"] = {};
  for (const bot of AI_BOTS) {
    const own = groups.find((g) => g.agents.includes(bot.toLowerCase()));
    const g = own ?? star;
    ai[bot] = g && closed(g) ? "blocked" : "allowed";
  }
  return { blocksAll: !!star && closed(star), sitemaps: sitemaps.slice(0, 5), disallow: (star?.disallow ?? []).filter((d) => d !== "/").slice(0, 50), ai };
}

export interface SitemapInfo { urls: string[]; isIndex: boolean; lastmodNewest: number | null }

export function parseSitemap(xml: string): SitemapInfo {
  const locs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, "&"));
  const isIndex = /<sitemapindex/i.test(xml);
  const times = [...xml.matchAll(/<lastmod>\s*([^<]+?)\s*<\/lastmod>/gi)].map((m) => Date.parse(m[1])).filter((t) => Number.isFinite(t));
  return { urls: locs.slice(0, 500), isIndex, lastmodNewest: times.length ? Math.max(...times) : null };
}

export interface PageSpeed { performance: number | null; lcpMs: number | null; cls: number | null; tbtMs: number | null; fcpMs: number | null; field: string }

/** Google PageSpeed Insights (mobile, lab) → the few numbers the report shows. */
export function parsePageSpeed(json: unknown): PageSpeed | null {
  const o = (json && typeof json === "object" ? json : {}) as Json;
  const lh = (o.lighthouseResult && typeof o.lighthouseResult === "object" ? o.lighthouseResult : null) as Json | null;
  if (!lh) return null;
  const audits = (lh.audits && typeof lh.audits === "object" ? lh.audits : {}) as Record<string, Json>;
  const perf = ((lh.categories as Json | undefined)?.performance as Json | undefined)?.score;
  const val = (id: string) => (typeof audits[id]?.numericValue === "number" ? (audits[id].numericValue as number) : null);
  const cls = val("cumulative-layout-shift");
  const field = String(((o.loadingExperience as Json | undefined)?.overall_category as string | undefined) ?? "");
  return {
    performance: typeof perf === "number" ? Math.round(perf * 100) : null,
    lcpMs: val("largest-contentful-paint") != null ? Math.round(val("largest-contentful-paint")!) : null,
    cls: cls != null ? Math.round(cls * 1000) / 1000 : null,
    tbtMs: val("total-blocking-time") != null ? Math.round(val("total-blocking-time")!) : null,
    fcpMs: val("first-contentful-paint") != null ? Math.round(val("first-contentful-paint")!) : null,
    field: /^(FAST|AVERAGE|SLOW)$/.test(field) ? field : "",
  };
}

// ─── network ─────────────────────────────────────────────────────────────────

export interface TechnicalResult {
  robots: (RobotsInfo & { found: true }) | { found: false };
  sitemap: { found: boolean; urls: number; isIndex: boolean; lastmodNewest: number | null; listUrls: string[] };
  llmsTxt: boolean;
  /** http:// leads to https:// (null: could not tell). */
  httpToHttps: boolean | null;
  /** www and non-www end up on the same address (null: the other one does not exist or could not be read). */
  hostsAgree: boolean | null;
  /** Status of a made-up address: 404 is right, 200 means errors look like real pages. */
  missingPageStatus: number | null;
  speed: PageSpeed | null;
}

export interface CrawlResult {
  pages: CrawledPage[];
  schema: SchemaSummary;
  homeText: string;
  /** More pages exist than the crawl read. */
  truncated: boolean;
  /** Which crawled pages link to which, by address (kept out of the stored audit). */
  inbound: Record<string, number>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isHtml = (ct: string, body: string) => /html/i.test(ct) || /^\s*<(!doctype|html)/i.test(body);

async function tryFetch(url: string, opts: { timeoutMs?: number; maxBytes?: number } = {}) {
  try { return await safeFetchText(url, { timeoutMs: opts.timeoutMs ?? 8_000, maxBytes: opts.maxBytes ?? 400_000 }); } catch { return null; }
}

const blockedBy = (path: string, disallow: string[]) => disallow.some((d) => path.startsWith(d.replace(/\*.*$/, "")) && d.replace(/\*.*$/, "") !== "");

/** Reads up to `maxPages` pages of the site, breadth-first from the home page, a short pause between requests. Never throws. */
export async function crawlSite(startUrl: string, opts: { maxPages?: number; maxDepth?: number; delayMs?: number; budgetMs?: number; disallow?: string[] } = {}): Promise<CrawlResult> {
  const maxPages = opts.maxPages ?? 15, maxDepth = opts.maxDepth ?? 2, delay = opts.delayMs ?? 120, deadline = Date.now() + (opts.budgetMs ?? 60_000);
  const pages: CrawledPage[] = [];
  const inbound: Record<string, number> = {};
  const nodes: Json[] = [];
  let homeText = "";
  let start: URL;
  try { start = normalizePublicUrl(startUrl); } catch { return { pages, schema: summarizeSchema([]), homeText, truncated: false, inbound }; }
  const queue: { url: string; depth: number }[] = [{ url: start.toString(), depth: 0 }];
  const seen = new Set<string>([start.toString()]);
  let truncated = false;
  while (queue.length) {
    const next = queue.shift()!;
    if (pages.length >= maxPages || Date.now() > deadline) { truncated = true; break; }
    const res = await tryFetch(next.url);
    if (!res) { if (next.depth > 0) pages.push(blankPage(next.url, 0, next.depth)); }
    else if (res.status >= 400 || !isHtml(res.contentType, res.body)) {
      if (res.status >= 400) pages.push(blankPage(res.finalUrl, res.status, next.depth));
    } else {
      const p = parsePage(res.body, res.finalUrl, res.status, next.depth);
      pages.push(p.page);
      nodes.push(...p.nodes);
      if (next.depth === 0) homeText = p.text;
      for (const l of p.links) {
        inbound[l] = (inbound[l] ?? 0) + 1;
        let path = "/";
        try { path = new URL(l).pathname; } catch { /* keep */ }
        if (next.depth < maxDepth && !seen.has(l) && !blockedBy(path, opts.disallow ?? [])) { seen.add(l); queue.push({ url: l, depth: next.depth + 1 }); }
      }
    }
    if (queue.length) await sleep(delay);
  }
  if (queue.length) truncated = true;
  return { pages, schema: summarizeSchema(nodes), homeText, truncated, inbound };
}

/** robots.txt, sitemap, llms.txt, redirects and a made-up page, all at once. Never throws. */
export async function checkTechnical(homeUrl: string, apiKey = process.env.PAGESPEED_API_KEY, withSpeed = true): Promise<TechnicalResult> {
  const out: TechnicalResult = { robots: { found: false }, sitemap: { found: false, urls: 0, isIndex: false, lastmodNewest: null, listUrls: [] }, llmsTxt: false, httpToHttps: null, hostsAgree: null, missingPageStatus: null, speed: null };
  let u: URL;
  try { u = normalizePublicUrl(homeUrl); } catch { return out; }
  const origin = `${u.protocol}//${u.host}`;
  const bare = u.hostname.replace(/^www\./, "");
  const alt = u.hostname.startsWith("www.") ? bare : `www.${bare}`;

  const [robots, llms, http, other, missing, speed] = await Promise.all([
    tryFetch(`${origin}/robots.txt`, { maxBytes: 100_000 }),
    tryFetch(`${origin}/llms.txt`, { maxBytes: 50_000 }),
    tryFetch(`http://${u.host}/`, { maxBytes: 20_000 }),
    tryFetch(`${u.protocol}//${alt}/`, { maxBytes: 20_000 }),
    tryFetch(`${origin}/zz-audit-check-${Date.now().toString(36)}`, { maxBytes: 20_000 }),
    (async (): Promise<PageSpeed | null> => {
      if (!withSpeed) return null;
      try {
        const q = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(u.toString())}&strategy=mobile&category=performance${apiKey ? `&key=${encodeURIComponent(apiKey)}` : ""}`;
        const r = await fetch(q, { signal: AbortSignal.timeout(55_000), cache: "no-store" });
        return r.ok ? parsePageSpeed(await r.json().catch(() => null)) : null;
      } catch { return null; }
    })(),
  ]);

  if (robots && robots.status === 200 && !isHtml(robots.contentType, robots.body)) out.robots = { found: true, ...parseRobots(robots.body) };
  out.llmsTxt = !!llms && llms.status === 200 && !isHtml(llms.contentType, llms.body) && llms.body.trim().length > 10;
  if (http) out.httpToHttps = http.finalUrl.startsWith("https:");
  if (other && other.status < 400) out.hostsAgree = new URL(other.finalUrl).hostname === u.hostname;
  if (missing) out.missingPageStatus = missing.status;
  out.speed = speed;

  const sitemapUrl = (out.robots.found && out.robots.sitemaps[0]) || `${origin}/sitemap.xml`;
  const sm = await tryFetch(sitemapUrl, { maxBytes: 800_000 });
  if (sm && sm.status === 200 && /<(urlset|sitemapindex)/i.test(sm.body)) {
    let info = parseSitemap(sm.body);
    if (info.isIndex && info.urls[0]) {
      const child = await tryFetch(info.urls[0], { maxBytes: 800_000 });
      if (child && child.status === 200) { const c = parseSitemap(child.body); info = { urls: c.urls, isIndex: true, lastmodNewest: c.lastmodNewest ?? info.lastmodNewest }; }
    }
    out.sitemap = { found: true, urls: info.urls.length, isIndex: info.isIndex, lastmodNewest: info.lastmodNewest, listUrls: info.urls.slice(0, 200) };
  }
  return out;
}
