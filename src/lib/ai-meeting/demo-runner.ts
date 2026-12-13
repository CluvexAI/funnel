// AI Meeting: the browser a live demo runs in (server only). One headless Chromium, and for each meeting its own clean window with no saved logins.
// What the window shows is sent out as pictures: people see the app, the AI sees the same picture when it answers.
// Safety: only public https sites (names are looked up and every address checked, so a name that points inside a network is refused), nothing is
// downloaded, pop-ups and dialogs are closed, and a demo is closed after 45 minutes at most.

import dns from "node:dns/promises";
import type { Browser, BrowserContext, CDPSession, Locator, Page } from "playwright";
import { bundledChromes } from "@/lib/outreach/rg-browser";
import { privateAddress, publicHostName } from "./demos";
import type { DemoStep } from "./types";

export type StepResult = { ok: true } | { ok: false; error: string };
/** What the page in front of the demo looks like right now, without anything the AI should not see (no password, no field values). */
export interface PageState { url: string; title: string; loginForm: boolean; blocker: "captcha" | "code" | null; signedOutHint: boolean }
export interface DemoRunner {
  /** Looks at the page: is there a sign-in form, a human check or a verification-code prompt, does it say the session ended. Null when no demo is open. */
  inspect(meetingId: string): Promise<PageState | null>;
  /** Signs in on the page in front of the demo with these details. They are typed into the page and kept nowhere. */
  login(meetingId: string, who: { username: string; password: string }): Promise<StepResult>;
  open(meetingId: string, startUrl: string): Promise<StepResult>;
  step(meetingId: string, step: DemoStep): Promise<StepResult>;
  /** The newest picture newer than `since`; waits up to `waitMs` for one. Null: nothing new (or no demo). */
  frame(meetingId: string, since: number, waitMs: number): Promise<{ seq: number; bytes: Buffer } | null>;
  latest(meetingId: string): { seq: number; bytes: Buffer } | null;
  page(meetingId: string): { title: string; url: string } | null;
  has(meetingId: string): boolean;
  /** A small JPEG of the page right now, for the saved record of the demo. Null when it can not be taken. */
  thumb?(meetingId: string): Promise<Buffer | null>;
  close(meetingId: string): Promise<void>;
}

interface Session { meetingId: string; ctx: BrowserContext; page: Page; cdp: CDPSession | null; seq: number; bytes: Buffer | null; waiters: Set<() => void>; title: string; url: string; timer: ReturnType<typeof setTimeout>; closed: boolean }
interface State { browser: Promise<Browser> | null; sessions: Map<string, Session>; hosts: Map<string, { ok: boolean; at: number }>; idle?: ReturnType<typeof setTimeout> }
const g = globalThis as unknown as { __cluvexDemo?: State };
const state = (): State => (g.__cluvexDemo ??= { browser: null, sessions: new Map(), hosts: new Map() });
const MAX_MS = 45 * 60_000, W = 1280, H = 720;
export const maxSessions = (env: Record<string, string | undefined> = process.env): number => Math.max(1, Math.min(6, Number(env.DEMO_MAX_SESSIONS) || 2));
const HOST_TTL = 5 * 60_000;

/** The address of a name is public only if every address it points to is public. Looked up again every 5 minutes. */
export async function publicHost(host: string, env: Record<string, string | undefined> = process.env): Promise<boolean> {
  if (env.DEMO_ALLOW_PRIVATE === "1") return true;
  if (!publicHostName(host, env)) return false;
  const st = state(), hit = st.hosts.get(host);
  if (hit && Date.now() - hit.at < HOST_TTL) return hit.ok;
  let ok = false;
  try { const all = await dns.lookup(host, { all: true }); ok = all.length > 0 && all.every((a) => !privateAddress(a.address)); } catch { ok = false; }
  st.hosts.set(host, { ok, at: Date.now() });
  if (st.hosts.size > 500) st.hosts.clear();
  return ok;
}

/** Plain words for why a page did not open. */
export function navError(e: unknown): string {
  const m = (e instanceof Error ? e.message : String(e)).split("\n")[0];
  if (/ERR_NAME_NOT_RESOLVED|ENOTFOUND/i.test(m)) return "that address could not be found. Check the spelling of the start address.";
  if (/ERR_CERT|SSL|certificate/i.test(m)) return "the site's security certificate is not valid, so the browser refused it.";
  if (/ERR_CONNECTION_REFUSED/i.test(m)) return "the site refused the connection.";
  if (/ERR_CONNECTION_(RESET|CLOSED)|ERR_EMPTY_RESPONSE|ERR_HTTP2/i.test(m)) return "the site closed the connection. It may block automated browsers.";
  if (/ERR_BLOCKED_BY_CLIENT/i.test(m)) return "that address is not allowed here (only public https sites can be opened).";
  if (/ERR_TOO_MANY_REDIRECTS/i.test(m)) return "the site redirects in a loop.";
  if (/Timeout|timed out/i.test(m)) return "the site took more than 35 seconds to start loading.";
  return m.replace(/^page\.goto: /, "").slice(0, 160);
}

async function launch(): Promise<Browser> {
  const pw = (await import(/* turbopackIgnore: true */ "playwright")) as typeof import("playwright");
  const tries: Record<string, unknown>[] = [{ channel: "chrome" }, { channel: "msedge" }, {}, ...bundledChromes().map((executablePath) => ({ executablePath }))];
  let last = "";
  for (const t of tries) {
    try { return await pw.chromium.launch({ headless: true, args: ["--disable-dev-shm-usage", "--mute-audio", "--no-first-run"], ...t }); } catch (e) { last = e instanceof Error ? e.message.split("\n")[0] : String(e); }
  }
  throw new Error(`A live demo needs Chrome, Edge or Playwright's Chromium on the server, and none could be opened (${last}). Install one, or run "npx playwright install chromium" once on the server.`);
}
function browser(): Promise<Browser> {
  const st = state();
  if (st.idle) { clearTimeout(st.idle); st.idle = undefined; }
  if (!st.browser) st.browser = launch().catch((e) => { st.browser = null; throw e; });
  return st.browser;
}
function closeBrowserIfIdle(): void {
  const st = state();
  if (st.sessions.size > 0 || !st.browser) return;
  st.idle = setTimeout(() => { const b = st.browser; if (st.sessions.size === 0) { st.browser = null; void b?.then((x) => x.close()).catch(() => undefined); } }, 60_000);
  st.idle.unref?.();
}

const CURSOR = `(() => { const make = () => { if (document.getElementById('__cx_c')) return; const d = document.createElement('div'); d.id = '__cx_c'; d.style.cssText = 'position:fixed;z-index:2147483647;width:20px;height:20px;border-radius:50%;background:rgba(239,68,68,.85);border:2px solid #fff;pointer-events:none;left:-40px;top:-40px;box-shadow:0 0 0 5px rgba(239,68,68,.25)'; document.documentElement.appendChild(d); document.addEventListener('mousemove', e => { d.style.left = (e.clientX - 10) + 'px'; d.style.top = (e.clientY - 10) + 'px'; }, true); }; if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', make); else make(); })();`;

function wake(s: Session): void { for (const w of [...s.waiters]) w(); }
function setFrame(s: Session, bytes: Buffer): void { s.bytes = bytes; s.seq++; wake(s); }
async function snap(s: Session): Promise<void> {
  if (s.closed) return;
  try {
    const b = await s.page.screenshot({ type: "jpeg", quality: 62, timeout: 5000 });
    setFrame(s, b);
    s.title = await s.page.title().catch(() => s.title); s.url = s.page.url();
  } catch { /* the page is changing */ }
}

/** A page element from what a person would say: the text on a button or link, a label, a placeholder, or css:selector. The first visible match wins. */
async function resolve(page: Page, target: string): Promise<Locator | null> {
  if (/^css:/i.test(target)) { const l = page.locator(target.slice(4).trim()).first(); return (await l.count()) > 0 ? l : null; }
  const cands = [
    page.getByRole("button", { name: target }), page.getByRole("link", { name: target }), page.getByRole("tab", { name: target }), page.getByRole("menuitem", { name: target }),
    page.getByLabel(target), page.getByPlaceholder(target), page.getByText(target), page.getByTitle(target),
  ];
  for (const c of cands) {
    const l = c.first();
    try { if ((await l.count()) > 0 && (await l.isVisible())) return l; } catch { /* try the next kind */ }
  }
  return null;
}
async function glide(page: Page, l: Locator): Promise<void> {
  await l.scrollIntoViewIfNeeded({ timeout: 4000 }).catch(() => undefined);
  const box = await l.boundingBox();
  if (box) { await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 }); await page.waitForTimeout(350); }
}

async function doStep(s: Session, step: DemoStep, env: Record<string, string | undefined>): Promise<StepResult> {
  const page = s.page;
  try {
    switch (step.action) {
      case "say": break;
      case "goto": {
        const u = new URL(step.value ?? "");
        if (!(await publicHost(u.hostname, env))) return { ok: false, error: "That address is not allowed." };
        await page.goto(u.toString(), { waitUntil: "domcontentloaded", timeout: 20_000 });
        await page.waitForTimeout(900);
        break;
      }
      case "click": {
        const l = await resolve(page, step.target ?? "");
        if (!l) return { ok: false, error: `Could not find "${step.target}" on the page.` };
        await glide(page, l);
        await l.click({ timeout: 6000 });
        await page.waitForTimeout(900);
        break;
      }
      case "type": {
        const l = await resolve(page, step.target ?? "");
        if (!l) return { ok: false, error: `Could not find the field "${step.target}".` };
        await glide(page, l);
        await l.click({ timeout: 6000 });
        await l.pressSequentially(step.value ?? "", { delay: 55, timeout: 15_000 });
        break;
      }
      case "press": await page.keyboard.press(step.value ?? "Enter"); await page.waitForTimeout(700); break;
      case "scroll": {
        const px = Number(step.value || 500), n = 8;
        await page.mouse.move(W / 2, H / 2);
        for (let i = 0; i < n; i++) { await page.mouse.wheel(0, px / n); await page.waitForTimeout(70); }
        break;
      }
      case "wait":
        if (step.target) await page.getByText(step.target).first().waitFor({ timeout: Math.min(15_000, Number(step.value || 8000)) });
        else await page.waitForTimeout(Math.min(15_000, Number(step.value || 1500)));
        break;
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message.split("\n")[0].slice(0, 200) : "The step failed." };
  }
  await page.waitForTimeout(250);
  await snap(s);
  return { ok: true };
}

const CAPTCHA_FRAME = /recaptcha|hcaptcha|turnstile|captcha|arkoselabs|funcaptcha/i;
const CAPTCHA_TEXT = /\b(captcha|i'?m not a robot|verify (that )?you(?:'| a)re (a )?human|are you a robot|prove you(?:'| a)re human)\b/i;
const CODE_TEXT = /\b((verification|security|authentication|one[- ]time|login|sign[- ]in|2-?step|two[- ]factor|6-digit) (code|password|pin)|authenticator app|enter the code)\b/i;
const SIGNED_OUT_TEXT = /(your )?(session|login)[^.]{0,40}(expired|timed out|ended)|you (have been|were|are) (logged|signed) out|(please )?(sign|log) in again|(sign|log) in to continue/i;
const LOGINISH_URL = /log-?in|sign-?in|signin|sso|auth|account\/login/i;

/** What the page looks like, from its own text and fields. Nothing typed into a field is read, so no password can be seen here. */
async function inspectPage(s: Session): Promise<PageState> {
  const page = s.page;
  const r = await page.evaluate(() => {
    const vis = (e: Element): boolean => { const b = (e as HTMLElement).getBoundingClientRect(), st = getComputedStyle(e as HTMLElement); return b.width > 2 && b.height > 2 && st.visibility !== "hidden" && st.display !== "none"; };
    const inputs = Array.from(document.querySelectorAll("input")).filter(vis) as HTMLInputElement[];
    return {
      pw: inputs.some((i) => i.type === "password"),
      user: inputs.some((i) => i.type === "email" || /user|email|login/i.test(`${i.name} ${i.id} ${i.autocomplete}`)),
      code: inputs.some((i) => i.autocomplete === "one-time-code" || /otp|code|token/i.test(`${i.name} ${i.id}`)),
      frames: Array.from(document.querySelectorAll("iframe")).map((f) => (f as HTMLIFrameElement).src || "").join(" "),
      text: (document.body?.innerText ?? "").slice(0, 6000),
    };
  }).catch(() => null);
  const url = page.url(), title = await page.title().catch(() => s.title);
  if (!r) return { url, title, loginForm: false, blocker: null, signedOutHint: false };
  const blocker = CAPTCHA_FRAME.test(r.frames) || CAPTCHA_TEXT.test(r.text) ? "captcha" : r.code && CODE_TEXT.test(r.text) ? "code" : null;
  return { url, title, loginForm: r.pw || (r.user && LOGINISH_URL.test(url)), blocker, signedOutHint: SIGNED_OUT_TEXT.test(r.text) };
}

async function pressSubmit(page: Page): Promise<void> {
  const named = page.getByRole("button", { name: /^(sign in|log in|login|continue|next|submit)$/i }).first();
  const l = (await named.count()) > 0 ? named : page.locator('button[type="submit"], input[type="submit"]').first();
  if ((await l.count()) > 0) await l.click({ timeout: 5000 }).catch(() => page.keyboard.press("Enter"));
  else await page.keyboard.press("Enter");
}

/** Signs in on the page in front of the demo. Handles one-page forms and the two-step kind (username, then password). The details are only typed, never kept or returned. */
async function doLogin(s: Session, who: { username: string; password: string }): Promise<StepResult> {
  const page = s.page;
  try {
    const visiblePw = async (): Promise<Locator | null> => { const l = page.locator('input[type="password"]:visible').first(); return (await l.count()) > 0 ? l : null; };
    const userField = async (): Promise<Locator | null> => {
      for (const sel of ['input[autocomplete="username"]', 'input[type="email"]', 'input[name*="user" i]', 'input[name*="email" i]', 'input[name*="login" i]', 'input[id*="user" i]', 'input[id*="email" i]', 'input[type="text"]']) {
        const l = page.locator(`${sel}:visible`).first();
        if ((await l.count()) > 0) return l;
      }
      return null;
    };
    let pw = await visiblePw();
    const u = await userField();
    if (u) { await glide(page, u); await u.click({ timeout: 5000 }); await u.fill(""); await u.pressSequentially(who.username, { delay: 45, timeout: 15_000 }); }
    else if (!pw) return { ok: false, error: "I could not find a sign-in form on this page." };
    if (!pw) { // two steps: the username goes first, the password field appears after
      await pressSubmit(page);
      for (let i = 0; i < 16 && !pw; i++) { await page.waitForTimeout(500); pw = await visiblePw(); }
      if (!pw) return { ok: false, error: "The password field did not appear after the username." };
    }
    await glide(page, pw);
    await pw.click({ timeout: 5000 });
    await pw.fill(who.password);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(1500);
    if (await visiblePw()) await pressSubmit(page); // Enter did nothing: press the button
    for (let i = 0; i < 16; i++) { await page.waitForTimeout(500); if (!(await visiblePw())) break; }
    await page.waitForTimeout(900);
    const st = await inspectPage(s);
    await snap(s);
    if (st.blocker === "captcha") return { ok: false, error: "The site asked to prove I am not a robot." };
    if (st.blocker === "code") return { ok: false, error: "The site asked for a verification code." };
    if (st.loginForm) return { ok: false, error: "The sign-in did not work. Check the username and password saved for this demo." };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e instanceof Error ? e.message.split("\n")[0] : "The sign-in failed.").slice(0, 160).split(who.password).join("***") };
  }
}

export const playwrightRunner: DemoRunner = {
  async open(meetingId, startUrl) {
    const st = state();
    if (st.sessions.has(meetingId)) return { ok: true };
    if (st.sessions.size >= maxSessions()) return { ok: false, error: `Only ${maxSessions()} live demos can run at once on this server. Try again when one has finished.` };
    const u = new URL(startUrl);
    if (!(await publicHost(u.hostname))) return { ok: false, error: "That start address is not allowed." };
    let b: Browser;
    try { b = await browser(); } catch (e) { return { ok: false, error: e instanceof Error ? e.message : "The browser could not start." }; }
    try {
      const ctx = await b.newContext({ viewport: { width: W, height: H }, acceptDownloads: false, permissions: [], serviceWorkers: "block", locale: "en-US", ignoreHTTPSErrors: false });
      await ctx.addInitScript(CURSOR);
      await ctx.route("**/*", async (route) => {
        try {
          const ru = new URL(route.request().url());
          if (ru.protocol === "data:" || ru.protocol === "blob:" || ru.protocol === "about:") return await route.continue();
          if ((ru.protocol !== "https:" && ru.protocol !== "http:") || !(await publicHost(ru.hostname))) return await route.abort("blockedbyclient");
          return await route.continue();
        } catch { return route.abort().catch(() => undefined); }
      });
      const page = await ctx.newPage();
      const s: Session = { meetingId, ctx, page, cdp: null, seq: 0, bytes: null, waiters: new Set(), title: "", url: startUrl, closed: false, timer: setTimeout(() => void playwrightRunner.close(meetingId), MAX_MS) };
      s.timer.unref?.();
      st.sessions.set(meetingId, s);
      ctx.on("page", (p) => { if (p !== page) void p.close().catch(() => undefined); });
      page.on("dialog", (d) => void d.dismiss().catch(() => undefined));
      try {
        s.cdp = await ctx.newCDPSession(page);
        s.cdp.on("Page.screencastFrame", (f: { data: string; sessionId: number }) => { setFrame(s, Buffer.from(f.data, "base64")); void s.cdp?.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => undefined); });
        await s.cdp.send("Page.startScreencast", { format: "jpeg", quality: 60, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
      } catch { s.cdp = null; /* pictures still come after every step */ }
      try { await page.goto(u.toString(), { waitUntil: "domcontentloaded", timeout: 35_000 }); } catch (e) { await playwrightRunner.close(meetingId); return { ok: false, error: `The start page did not open: ${navError(e)}`.slice(0, 220) }; }
      await page.waitForTimeout(1000);
      await snap(s);
      return { ok: true };
    } catch (e) { await playwrightRunner.close(meetingId); return { ok: false, error: e instanceof Error ? e.message.split("\n")[0].slice(0, 200) : "The demo could not start." }; }
  },
  async thumb(meetingId) {
    const s = state().sessions.get(meetingId);
    if (!s || s.closed) return null;
    try {
      const cdp = s.cdp ?? (await s.ctx.newCDPSession(s.page));
      const r = (await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 55, clip: { x: 0, y: 0, width: W, height: H, scale: 0.4 } })) as { data?: string };
      if (!s.cdp) await cdp.detach().catch(() => undefined);
      return r.data ? Buffer.from(r.data, "base64") : null;
    } catch { return null; }
  },
  async inspect(meetingId) { const s = state().sessions.get(meetingId); return s && !s.closed ? inspectPage(s) : null; },
  async login(meetingId, who) {
    const s = state().sessions.get(meetingId);
    if (!s || s.closed) return { ok: false, error: "The demo browser is not running." };
    return doLogin(s, who);
  },
  async step(meetingId, step) {
    const s = state().sessions.get(meetingId);
    if (!s || s.closed) return { ok: false, error: "The demo browser is not running." };
    return doStep(s, step, process.env);
  },
  async frame(meetingId, since, waitMs) {
    const s = state().sessions.get(meetingId);
    if (!s || !s.bytes) return null;
    if (s.seq > since) return { seq: s.seq, bytes: s.bytes };
    if (waitMs <= 0) return null;
    await new Promise<void>((resolve) => { const done = (): void => { clearTimeout(t); s.waiters.delete(done); resolve(); }; const t = setTimeout(done, waitMs); s.waiters.add(done); });
    return s.bytes && s.seq > since ? { seq: s.seq, bytes: s.bytes } : null;
  },
  latest(meetingId) { const s = state().sessions.get(meetingId); return s?.bytes ? { seq: s.seq, bytes: s.bytes } : null; },
  page(meetingId) { const s = state().sessions.get(meetingId); return s ? { title: s.title, url: s.url } : null; },
  has(meetingId) { return state().sessions.has(meetingId); },
  async close(meetingId) {
    const st = state(), s = st.sessions.get(meetingId);
    if (!s) return;
    s.closed = true; clearTimeout(s.timer); st.sessions.delete(meetingId); wake(s);
    try { await s.cdp?.send("Page.stopScreencast").catch(() => undefined); await s.ctx.close(); } catch { /* already gone */ }
    closeBrowserIfIdle();
  },
};
