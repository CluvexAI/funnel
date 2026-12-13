// Browser search through recruitmentgeek.com's free LinkedIn Xray page (the results of its embedded search box, not Google's own pages). Used when
// the paid search services are out of today's searches or not set up: the same query is typed into the page in a real Chrome window and the ten
// results of the page asked for are read. It never solves or bypasses a CAPTCHA or a "too many requests" page: it stops and says so.
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { SerpFetch, SerpItem } from "./serp-provider";

const PAGE = "https://recruitmentgeek.com/tools/linkedin";
const IDLE_MS = 90_000;
const GAP_MS = 2_500; // a pause between searches, as a person would take

export const browserFallbackOn = (env: NodeJS.ProcessEnv = process.env): boolean => env.OUTREACH_BROWSER_FALLBACK?.trim() !== "0";
/** The paid search services come first; recruitmentgeek.com in Chromium takes over when today's paid searches are used up, none is set up, or one fails.
 *  OUTREACH_BROWSER_FIRST=1 makes the browser the first choice. */
export const browserFirst = (env: NodeJS.ProcessEnv = process.env): boolean => browserFallbackOn(env) && env.OUTREACH_BROWSER_FIRST?.trim() === "1";
export const browserPaused = (): boolean => Date.now() < checkUntil;

interface Br { newPage: () => Promise<Pg>; close: () => Promise<void> }
/** OUTREACH_BROWSER_HEADED=1 opens a visible Chrome window with its own saved profile, so a person can tick the site's "I'm not a robot" box once; the
 *  search then carries on. Nothing here ticks it or gets around it. */
export const browserHeaded = (env: NodeJS.ProcessEnv = process.env): boolean => env.OUTREACH_BROWSER_HEADED?.trim() === "1";
const profileDir = (): string => process.env.OUTREACH_BROWSER_PROFILE?.trim() || join(homedir(), ".cluvex-rg-profile");
const CAPTCHA_WAIT_MS = 4 * 60_000; // how long a visible window waits for the person to tick the box
interface Pg {
  goto: (u: string, o: { waitUntil: "domcontentloaded"; timeout: number }) => Promise<unknown>;
  waitForTimeout: (ms: number) => Promise<void>;
  $$eval: <T>(s: string, f: (els: Element[]) => T) => Promise<T>;
  textContent: (s: string, o?: { timeout: number }) => Promise<string | null>;
  evaluate: <A, R>(f: (a: A) => R, a: A) => Promise<R>;
  route: (url: string, h: (r: { request: () => { url: () => string }; abort: () => Promise<void>; continue: () => Promise<void> }) => unknown) => Promise<void>;
  bringToFront?: () => Promise<void>;
  close: () => Promise<void>;
}

let browser: Promise<Br> | null = null;
let idle: ReturnType<typeof setTimeout> | null = null;
let queue: Promise<unknown> = Promise.resolve();
let lastAt = 0;
let checkUntil = 0; // after a robot check, the page is left alone for a while: more searches only make it last longer
const COOL_MS = 30 * 60_000;
const ROBOT = "recruitmentgeek.com is asking to prove you're not a robot, and I don't bypass that check. To use this page, set OUTREACH_BROWSER_HEADED=1 and restart the server: Chrome then opens in a window, you tick the box once yourself, and the search carries on. Until then the paid search is used, and browser searches are paused for 30 minutes.";
const ROBOT_SEEN = "recruitmentgeek.com asked to prove you're not a robot and the box was not ticked in the Chrome window in time, so browser searches are paused for 3 minutes. Tick \"I'm not a robot\" in that window and search again.";

/** Any Chromium Playwright already put on this computer (its folders are named chromium-<number>), newest first: used when no Chrome or Edge is installed. */
export function bundledChromes(): string[] {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH?.trim() || (process.platform === "win32" ? join(process.env.LOCALAPPDATA ?? "", "ms-playwright") : process.platform === "darwin" ? join(homedir(), "Library", "Caches", "ms-playwright") : join(homedir(), ".cache", "ms-playwright"));
  const exe = process.platform === "win32" ? ["chrome-win64\\chrome.exe", "chrome-win\\chrome.exe"] : process.platform === "darwin" ? ["chrome-mac/Chromium.app/Contents/MacOS/Chromium", "chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium"] : ["chrome-linux/chrome", "chrome-linux64/chrome"];
  let dirs: string[] = [];
  try { dirs = readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).sort((x, y) => Number(y.slice(9)) - Number(x.slice(9))); } catch { /* none */ }
  return dirs.flatMap((d) => exe.map((e) => join(root, d, e))).filter((f) => existsSync(f));
}

async function launch(): Promise<Br> {
  const pw = (await import(/* turbopackIgnore: true */ "playwright")) as unknown as { chromium: { launch: (o: Record<string, unknown>) => Promise<Br>; launchPersistentContext: (dir: string, o: Record<string, unknown>) => Promise<Br> } };
  const headed = browserHeaded();
  const wanted = process.env.OUTREACH_BROWSER_CHANNEL?.trim();
  // In order: the Chrome or Edge installed on the computer, Playwright's own browser, then any Chromium already downloaded for it. Nothing is downloaded here.
  const tries: Record<string, unknown>[] = [
    ...(wanted ? [{ channel: wanted }] : [{ channel: "chrome" }, { channel: "msedge" }]),
    {},
    ...bundledChromes().map((executablePath) => ({ executablePath })),
  ];
  let last = "";
  for (const t of tries) {
    try { return headed ? await pw.chromium.launchPersistentContext(profileDir(), { headless: false, viewport: null, ...t }) : await pw.chromium.launch({ headless: true, ...t }); } catch (e) { last = e instanceof Error ? e.message.split("\n")[0] : "unknown"; }
  }
  throw new Error(`The browser search needs Chrome, Edge or Playwright's Chromium on the server, and none could be opened (${last}). Install one of them, or run "npx playwright install chromium" once on the server.`);
}

function closeLater() {
  if (idle) clearTimeout(idle);
  idle = setTimeout(() => { const b = browser; browser = null; session = null; void b?.then((x) => x.close()).catch(() => undefined); }, IDLE_MS);
  idle.unref?.();
}

const clip = (v: unknown, n: number): string => (typeof v === "string" ? v : "").replace(/\s+/g, " ").trim().slice(0, n);

/** The open results page of the last search, kept so the next page of the same query is a click on the page number, as a person would do it. */
let session: { q: string; pg: Pg; page: number } | null = null;
async function dropSession() { const s0 = session; session = null; await s0?.pg.close().catch(() => undefined); }

const AD_HOSTS = /(?:googlesyndication|doubleclick|googleadservices|adservice\.google|googletagservices|adsbygoogle|taboola|outbrain)\./i;
const CARD = ".gsc-webResult.gsc-result";
const urlsOf = (pg: Pg) => pg.$$eval(`${CARD} a.gs-title`, (a) => a.map((x) => x.getAttribute("data-ctorig") || (x as HTMLAnchorElement).href));
const robotShown = (pg: Pg): Promise<boolean> => pg.evaluate((_: number) => /not a robot|unusual traffic/i.test(document.body?.innerText ?? "") || Boolean(document.querySelector('iframe[src*="recaptcha"]')), 0).catch(() => false);
/** The result links once they appear (and differ from `differFrom`). A "not a robot" box is noticed within a couple of seconds: a hidden window stops at
 *  once (`robot`), a visible one waits for the person to tick it. */
async function waitResults(pg: Pg, differFrom: string[] | null, ms: number): Promise<{ urls: string[]; robot: boolean }> {
  let end = Date.now() + ms;
  let waited = false;
  let cur: string[] = [];
  while (Date.now() < end) {
    cur = await urlsOf(pg).catch(() => []);
    if (cur.length && (!differFrom || JSON.stringify(cur) !== JSON.stringify(differFrom))) return { urls: cur, robot: false };
    if (!cur.length && await robotShown(pg)) {
      if (!browserHeaded()) return { urls: [], robot: true };
      if (!waited) { waited = true; end = Date.now() + CAPTCHA_WAIT_MS; await pg.bringToFront?.().catch(() => undefined); }
    }
    await pg.waitForTimeout(700);
  }
  return { urls: [], robot: waited };
}

async function readPage(q: string, page: number): Promise<SerpFetch> {
  if (Date.now() < checkUntil) return { ok: false, error: ROBOT };
  browser ??= launch();
  let b: Br;
  try { b = await browser; } catch (e) { browser = null; return { ok: false, error: e instanceof Error ? e.message : "The browser could not be opened." }; }
  const wait = lastAt + GAP_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  try {
    let before: string[] | null = null;
    if (session && (session.q !== q || page < session.page)) await dropSession();
    if (!session) {
      // The address's #gsc.page is ignored by the search box, so the first page of a search is opened and the others are reached by clicking.
      const pg = await b.newPage();
      // The page shows a full-screen Google ad (the #google_vignette address) that can cover the results or move the page: ad hosts are never loaded.
      await pg.route("**/*", (r) => (AD_HOSTS.test(r.request().url()) ? r.abort() : r.continue())).catch(() => undefined);
      session = { q, pg, page: 0 };
      await pg.goto(`${PAGE}#gsc.tab=0&gsc.q=${encodeURIComponent(q)}&gsc.page=1`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    }
    const pg = session.pg;
    if (session.page === 0 && page === 0) before = null;
    else if (session.page < page) {
      before = await urlsOf(pg).catch(() => []);
      for (let n = session.page + 2; n <= page + 1; n++) { // one click per page number: 2, 3, ...
        const clicked = await pg.evaluate((n: number) => { const e = document.querySelector(`.gsc-cursor-page[aria-label="Page ${n}"]`) as HTMLElement | null; e?.click(); return Boolean(e); }, n);
        if (!clicked) { await dropSession(); return { ok: true, items: [], provider: "recruitmentgeek" }; } // no such page: the results ended
        if (n <= page) { const mid = await waitResults(pg, before, 20_000); if (mid.robot) { await dropSession(); checkUntil = Date.now() + (browserHeaded() ? 3 * 60_000 : COOL_MS); return { ok: false, error: browserHeaded() ? ROBOT_SEEN : ROBOT }; } before = mid.urls.length ? mid.urls : before; }
      }
      session.page = page;
    }
    const res = await waitResults(pg, before, 30_000);
    const got = res.urls;
    session.page = page;
    if (res.robot) { await dropSession(); checkUntil = Date.now() + (browserHeaded() ? 3 * 60_000 : COOL_MS); return { ok: false, error: browserHeaded() ? ROBOT_SEEN : ROBOT }; }
    if (!got.length) {
      const body = ((await pg.textContent("body", { timeout: 5_000 }).catch(() => "")) ?? "").slice(0, 20_000).toLowerCase();
      await dropSession();
      if (/not a robot|unusual traffic|captcha/.test(body)) { checkUntil = Date.now() + (browserHeaded() ? 3 * 60_000 : COOL_MS); return { ok: false, error: browserHeaded() ? ROBOT_SEEN : ROBOT }; }
      // Only the page's own "no results" message is an empty answer. Anything else (nothing loaded, an ad over the page, the page changed) is a failure, so the paid search takes over and it never reads as "no people".
      if (/no results|did not match any|no matching results/.test(body)) return { ok: true, items: [], provider: "recruitmentgeek" };
      return { ok: false, error: "recruitmentgeek.com showed no results and no \"no results\" message (it may be busy, covered by an ad, or changed). That is not counted as an empty search." };
    }
    const items = await pg.$$eval(CARD, (els) => els.map((e) => {
      const a = e.querySelector("a.gs-title") as HTMLAnchorElement | null;
      return { title: a?.textContent ?? "", url: a?.getAttribute("data-ctorig") || a?.href || "", snippet: e.querySelector(".gs-snippet")?.textContent ?? "" };
    }));
    const seen = new Set<string>();
    const out: SerpItem[] = [];
    for (const x of items) {
      const url = clip(x.url, 500);
      if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
      seen.add(url);
      out.push({ title: clip(x.title, 300), snippet: clip(x.snippet, 600), url });
    }
    return { ok: true, items: out, provider: "recruitmentgeek" };
  } catch (e) {
    await dropSession();
    return { ok: false, error: `recruitmentgeek.com could not be read: ${e instanceof Error ? e.message.split("\n")[0] : "unknown error"}` };
  } finally {
    lastAt = Date.now();
    closeLater();
  }
}

/** One page (from 0) of the results for `q`, one search at a time. Never throws. */
export function fetchRecruitmentGeek(q: string, page: number): Promise<SerpFetch> {
  const run = queue.then(() => readPage(q, page), () => readPage(q, page));
  queue = run.catch(() => undefined);
  return run;
}
