// The full site crawl: reads up to a few hundred pages of a public website, a few at a time, and lists what to fix (broken pages, missing or duplicate titles and
// descriptions, headings, thin or hidden pages, slow pages, long redirects, pages nothing links to). Unlike the quick scan it is built to be interrupted: the whole
// state (queue, pages found, links counted) is saved in a JSON document as it goes, so a restart or a stopped server loses nothing and the next step carries on.
// Steps are driven by the page that shows the crawl (it asks for progress) and by the cron tick, so it also finishes with no one watching. Every fetch goes through
// safeFetchText (public hosts only, size and time caps). When a crawl finishes it is compared with the previous crawl of the same website: what is new, what is fixed.

import { randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { parsePage, type CrawledPage } from "@/lib/ai-audit/crawl";
import { isPrivateAddress, normalizePublicUrl, safeFetchText, type SafeFetchResult } from "@/lib/net/safe-fetch";
import type { WorkspaceId } from "@/lib/workspace";
import { ambientDoc, currentWorkspace } from "@/lib/workspace-context";

export type Severity = "high" | "medium" | "low";
export type IssueCode = "unreachable" | "broken" | "server-error" | "slow" | "redirects" | "missing-title" | "title-length" | "duplicate-title" | "missing-description" | "duplicate-description" | "missing-h1" | "multiple-h1" | "thin-content" | "noindex" | "canonical-elsewhere" | "images-no-alt" | "orphan";
export interface Issue { code: IssueCode; severity: Severity; url: string; detail: string }
export interface CrawlPage { url: string; status: number; depth: number; ms: number; redirects: number; finalUrl: string; title: string; description: string; h1: number; words: number; canonical: string; noindex: boolean; imagesNoAlt: number; inlinks: number }
export interface Crawl {
  id: string; host: string; startUrl: string; status: "running" | "done" | "failed"; maxPages: number; createdAt: number; updatedAt: number; finishedAt?: number; error?: string;
  /** Pages still to read, and every address ever queued (so none is read twice). */
  queue: { url: string; depth: number }[]; seen: string[]; sitemap: string[]; sitemapRead: boolean;
  pages: CrawlPage[]; inlinks: Record<string, number>;
  issues: Issue[]; diff?: { since: number; newIssues: number; fixedIssues: number };
}
interface Db { version: 1; crawls: Crawl[] }
export type Getter = (url: string) => Promise<Pick<SafeFetchResult, "status" | "contentType" | "body" | "finalUrl" | "ms" | "redirects"> | null>;

const io = ambientDoc("seo-geo-crawls", "SEO_GEO_CRAWLS_PATH", "seo-geo-crawls.json");
export const MAX_CRAWLS = 10;
export const MIN_PAGES = 10, MAX_PAGES = 300, DEFAULT_PAGES = 100;
const MAX_DEPTH = 6;
const SLOW_MS = 3000;

const load = (): Db => { const raw = io.read() as Partial<Db> | null; return { version: 1, crawls: Array.isArray(raw?.crawls) ? raw!.crawls.filter((c) => c && typeof c.id === "string") : [] }; };
const save = (db: Db) => io.write({ ...db, crawls: db.crawls.slice(0, MAX_CRAWLS) });
const defaultGet: Getter = async (url) => { try { return await safeFetchText(url, { timeoutMs: 12_000, maxBytes: 1_500_000 }); } catch { return null; } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const hostOf = (u: string) => new URL(u).hostname.toLowerCase().replace(/^www\./, "");
const clean = (u: string): string => { const x = new URL(u); x.hash = ""; x.search = ""; const s = x.toString(); return s.length > 1 && s.endsWith("/") && x.pathname !== "/" ? s.slice(0, -1) : s; };

// ── Issues ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** What to fix, from the pages read. Pure. Exported for tests. `sitemap` = pages the sitemap lists (a page nothing links to is only an orphan if it is listed there). */
export function findIssues(pages: CrawlPage[], startUrl: string, sitemap: string[] = []): Issue[] {
  const out: Issue[] = [];
  const add = (code: IssueCode, severity: Severity, url: string, detail: string) => out.push({ code, severity, url, detail });
  const html = pages.filter((p) => p.status >= 200 && p.status < 300);
  for (const p of pages) {
    const linked = p.inlinks > 0 ? ` Linked from ${p.inlinks} page${p.inlinks === 1 ? "" : "s"}.` : "";
    if (p.status === 0) add("unreachable", "high", p.url, `The page could not be reached.${linked}`);
    else if (p.status >= 500) add("server-error", "high", p.url, `The server answered ${p.status}.${linked}`);
    else if (p.status >= 400) add("broken", "high", p.url, `The page answered ${p.status}, so visitors and Google find nothing.${linked}`);
    if (p.status >= 200 && p.status < 400 && p.ms > SLOW_MS) add("slow", "medium", p.url, `It took ${(p.ms / 1000).toFixed(1)} seconds to answer.`);
    if (p.redirects >= 2) add("redirects", "medium", p.url, `${p.redirects} redirects in a row before the page: link straight to ${p.finalUrl}.`);
  }
  const dupes = (key: (p: CrawlPage) => string) => {
    const by = new Map<string, CrawlPage[]>();
    for (const p of html) { const k = key(p).trim().toLowerCase(); if (k) by.set(k, [...(by.get(k) ?? []), p]); }
    return [...by.values()].filter((g) => g.length > 1);
  };
  for (const p of html) {
    if (!p.title) add("missing-title", "high", p.url, "The page has no title, the main line Google shows for it.");
    else if (p.title.length > 60 || p.title.length < 15) add("title-length", "low", p.url, `The title is ${p.title.length} characters; 15 to 60 reads best in search results.`);
    if (!p.description) add("missing-description", "medium", p.url, "No meta description, so Google writes its own snippet.");
    if (p.h1 === 0) add("missing-h1", "medium", p.url, "The page has no main heading (H1).");
    else if (p.h1 > 1) add("multiple-h1", "low", p.url, `The page has ${p.h1} main headings; one is clearer.`);
    if (p.words < 150) add("thin-content", "low", p.url, `Only ${p.words} words of text: too little for Google or an AI tool to rely on.`);
    if (p.noindex) add("noindex", "medium", p.url, "The page tells search engines not to list it. Fine on purpose; a problem by accident.");
    if (p.canonical) { try { if (clean(new URL(p.canonical, p.url).toString()) !== clean(p.finalUrl || p.url)) add("canonical-elsewhere", "low", p.url, `It names another page as the main one: ${p.canonical.slice(0, 120)}`); } catch { /* an unusable canonical is ignored */ } }
    if (p.imagesNoAlt > 0) add("images-no-alt", "low", p.url, `${p.imagesNoAlt} image${p.imagesNoAlt === 1 ? " has" : "s have"} no alt text.`);
  }
  for (const g of dupes((p) => p.title)) for (const p of g) add("duplicate-title", "medium", p.url, `${g.length} pages share the title “${p.title.slice(0, 70)}”.`);
  for (const g of dupes((p) => p.description)) for (const p of g) add("duplicate-description", "low", p.url, `${g.length} pages share the same meta description.`);
  const listed = new Set(sitemap.map((u) => { try { return clean(u); } catch { return u; } }));
  for (const p of html) if (p.inlinks === 0 && clean(p.url) !== clean(startUrl) && listed.has(clean(p.url))) add("orphan", "medium", p.url, "It is in the sitemap, but no page on the site links to it.");
  const rank: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity] || a.code.localeCompare(b.code) || a.url.localeCompare(b.url));
}
const keyOf = (i: Issue) => `${i.code}|${clean(i.url)}`;

// ── Start, step, read ───────────────────────────────────────────────────────────────────────────────────────────────

export type Started = { ok: true; crawl: Crawl } | { ok: false; error: string };
export function startCrawl(rawUrl: string, maxPages: unknown = DEFAULT_PAGES, now = Date.now()): Started {
  let url: URL;
  try { url = normalizePublicUrl(rawUrl); } catch (e) { return { ok: false, error: e instanceof Error && e.message ? e.message : "That is not a website address we can crawl." }; }
  // A private or internal numeric address is refused here, before anything is saved; every fetch checks the address again when it connects.
  const bare = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(bare) && isPrivateAddress(bare)) return { ok: false, error: "That address isn't a public website." };
  const n = Number(maxPages);
  const cap = Number.isFinite(n) ? Math.min(MAX_PAGES, Math.max(MIN_PAGES, Math.round(n))) : DEFAULT_PAGES;
  const db = load();
  const host = hostOf(url.toString());
  if (db.crawls.some((c) => c.host === host && c.status === "running")) return { ok: false, error: "That website is already being crawled. Wait for it to finish." };
  const start = clean(url.toString());
  const crawl: Crawl = { id: `cr_${randomBytes(6).toString("hex")}`, host, startUrl: start, status: "running", maxPages: cap, createdAt: now, updatedAt: now, queue: [{ url: start, depth: 0 }], seen: [start], sitemap: [], sitemapRead: false, pages: [], inlinks: {}, issues: [] };
  db.crawls = [crawl, ...db.crawls];
  save(db);
  crawlWorkspaces().add(currentWorkspace()); // the background pump now knows where to look
  return { ok: true, crawl };
}

/** The workspaces with a crawl in progress, for the background pump (it cannot ask every workspace every few seconds). Shared by the whole process. */
const WS_KEY = Symbol.for("cluvex.seoCrawlWorkspaces");
export const crawlWorkspaces = (): Set<WorkspaceId> => ((globalThis as unknown as Record<symbol, Set<WorkspaceId> | undefined>)[WS_KEY] ??= new Set<WorkspaceId>());
/** True while a crawl of this workspace is still running. */
export const hasRunningCrawl = (): boolean => load().crawls.some((c) => c.status === "running");

/** Pages fetched at the same time from one website. Five is what browsers open per site, so it is no heavier on the site than a visitor. */
export const CONCURRENCY = 5;
// One set for the whole process: the background pump and the page's own polling are bundled apart and must not step the same crawl twice.
const STEP_KEY = Symbol.for("cluvex.seoCrawlStepping");
const stepping: Set<string> = ((globalThis as unknown as Record<symbol, Set<string> | undefined>)[STEP_KEY] ??= new Set<string>());

/** Reads the next few pages of a running crawl and saves. Safe to call from two places: a crawl already being stepped in this process is left alone. */
export async function stepCrawl(id: string, opts: { get?: Getter; now?: () => number; maxFetches?: number; budgetMs?: number; pauseMs?: number; concurrency?: number } = {}): Promise<Crawl | null> {
  const get = opts.get ?? defaultGet, clock = opts.now ?? Date.now;
  if (stepping.has(id)) return readCrawl(id);
  stepping.add(id);
  try {
    const db = load();
    const c = db.crawls.find((x) => x.id === id);
    if (!c || c.status !== "running") return c ?? null;
    const deadline = clock() + (opts.budgetMs ?? 25_000);
    let fetches = 0, unsaved = 0;

    if (!c.sitemapRead) {
      c.sitemapRead = true;
      const sm = await get(`${new URL(c.startUrl).origin}/sitemap.xml`);
      if (sm && sm.status === 200 && /<loc>/i.test(sm.body)) {
        for (const m of sm.body.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
          try { const u = clean(m[1]); if (hostOf(u) === c.host && !/\.xml$/i.test(u) && !c.seen.includes(u) && c.sitemap.length < 100) { c.sitemap.push(u); c.seen.push(u); c.queue.push({ url: u, depth: 1 }); } } catch { /* not a usable address */ }
        }
      }
    }

    // Pages are fetched a few at a time (CONCURRENCY at once, one polite pause between rounds), then read one by one in queue order, so the result is the same as a
    // one-at-a-time crawl, only several times faster. The state is only ever changed in the reading step, never while fetches are in flight.
    const concurrency = Math.max(1, Math.min(8, opts.concurrency ?? CONCURRENCY));
    while (c.queue.length && c.pages.length < c.maxPages && fetches < (opts.maxFetches ?? 10) && clock() < deadline) {
      const round = c.queue.splice(0, Math.min(concurrency, c.maxPages - c.pages.length, (opts.maxFetches ?? 10) - fetches));
      fetches += round.length;
      const results = await Promise.all(round.map((next) => get(next.url).catch(() => null)));
      for (let i = 0; i < round.length; i++) {
        const next = round[i], res = results[i];
        const base = { url: next.url, depth: next.depth, ms: res?.ms ?? 0, redirects: res?.redirects ?? 0, finalUrl: res?.finalUrl ?? next.url, inlinks: 0 };
        const isHtml = !!res && (/html/i.test(res.contentType) || /^\s*<(!doctype|html)/i.test(res.body));
        if (!res) c.pages.push({ ...base, status: 0, title: "", description: "", h1: 0, words: 0, canonical: "", noindex: false, imagesNoAlt: 0 });
        else if (!isHtml || res.status >= 400) c.pages.push({ ...base, status: res.status, title: "", description: "", h1: 0, words: 0, canonical: "", noindex: false, imagesNoAlt: 0 });
        else {
          const parsed = parsePage(res.body, res.finalUrl, res.status, next.depth);
          const p: CrawledPage = parsed.page;
          c.pages.push({ ...base, status: res.status, title: p.title, description: p.metaDescription, h1: p.h1.length, words: p.words, canonical: p.canonical, noindex: p.noindex, imagesNoAlt: p.imagesNoAlt });
          for (const l of parsed.links) {
            let target: string;
            try { target = clean(l); if (hostOf(target) !== c.host) continue; } catch { continue; }
            if (target !== base.url) c.inlinks[target] = (c.inlinks[target] ?? 0) + 1;
            if (next.depth < MAX_DEPTH && !c.seen.includes(target) && c.seen.length < c.maxPages * 3) { c.seen.push(target); c.queue.push({ url: target, depth: next.depth + 1 }); }
          }
        }
        unsaved++;
      }
      if (unsaved >= 3) { c.updatedAt = clock(); save(db); unsaved = 0; }
      if (opts.pauseMs !== 0) await sleep(opts.pauseMs ?? 120);
    }

    c.updatedAt = clock();
    if (c.pages.length === 1 && c.pages[0].status === 0) { c.status = "failed"; c.error = "The website could not be reached."; c.finishedAt = c.updatedAt; }
    else if (!c.queue.length || c.pages.length >= c.maxPages) finish(db, c);
    save(db);
    return c;
  } finally { stepping.delete(id); }
}

function finish(db: Db, c: Crawl): void {
  for (const p of c.pages) p.inlinks = c.inlinks[clean(p.url)] ?? 0;
  c.issues = findIssues(c.pages, c.startUrl, c.sitemap);
  c.status = "done"; c.finishedAt = c.updatedAt;
  c.queue = []; c.seen = []; // no longer needed once finished
  const before = db.crawls.filter((x) => x.id !== c.id && x.host === c.host && x.status === "done" && (x.finishedAt ?? 0) < (c.finishedAt ?? 0)).sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0))[0];
  if (before) {
    const was = new Set(before.issues.map(keyOf)), now = new Set(c.issues.map(keyOf));
    c.diff = { since: before.finishedAt ?? 0, newIssues: [...now].filter((k) => !was.has(k)).length, fixedIssues: [...was].filter((k) => !now.has(k)).length };
  }
}

export const listCrawls = (): Crawl[] => load().crawls;
export const readCrawl = (id: string): Crawl | null => load().crawls.find((c) => c.id === id) ?? null;
export function deleteCrawl(id: string): boolean { const db = load(), n = db.crawls.length; db.crawls = db.crawls.filter((c) => c.id !== id); if (db.crawls.length === n) return false; save(db); return true; }

/** What the browser needs: progress and results, without the working queue. */
export function summary(c: Crawl) {
  const { queue, seen, sitemap, inlinks, pages, ...rest } = c;
  return { ...rest, pagesRead: pages.length, queued: queue.length, pages: c.status === "done" ? pages.map(({ url, status, title, words, inlinks: n }) => ({ url, status, title, words, inlinks: n })) : [] };
}

/** Cron: carries every running crawl of this workspace one step forward (at most a few per tick). A crawl nobody is watching still finishes. */
export async function runCrawlTick(now = Date.now(), get?: Getter): Promise<{ stepped: number }> {
  let stepped = 0;
  for (const c of load().crawls.filter((x) => x.status === "running").slice(0, 2)) { await stepCrawl(c.id, { get, now: () => now, budgetMs: 20_000, maxFetches: 60 }); stepped++; }
  return { stepped };
}
