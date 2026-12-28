// Connecting GMB Everywhere through the browser (the in-built browser on the server). Nothing opens in the person's own browser.
//
// The person types their GMB Everywhere email and password once into AI Audit. The server opens GMB Everywhere's sign-in page in an OpenMausBot session,
// types them into the page's form, clicks Allow if there is a consent page, and reads the sign-in code from the address GMB Everywhere sends the browser to.
// The password is used for that one sign-in and kept nowhere: not stored, not logged, scrubbed from every message. A captcha or a verification-code prompt can
// not be solved by the in-built browser; the job then stops and says so.

import { currentWorkspace, runInWorkspace } from "@/lib/workspace-context";
import type { DemoRunner } from "@/lib/ai-meeting/demo-runner";
import { openMausBotRunner } from "@/lib/ai-meeting/demo-runner-omb";
import { ensureOmbRunning, waitForOmb, type Ensure } from "@/lib/openmausbot/supervisor";
import { beginConnect, finishConnect, listToolsAfterConnect } from "./store";
import { onGmbeHost } from "./oauth";
import { isBuiltin, liveId, liveMock, liveRunner, liveSaveAppSession, liveText, START_PAGE } from "./live-browser";

export type JobPhase = "opening" | "signing-in" | "approving" | "needs-you" | "finishing" | "connected" | "failed";
export interface Job { phase: JobPhase; message: string; startedAt: number; updatedAt: number; needs?: "captcha" | "code" }

export interface Deps {
  runner: DemoRunner;
  /** Is the browser up? Starts it when it is not (and belongs on this computer). */
  ensure: () => Promise<Ensure>;
  /** Waits for a browser that is starting to answer. */
  waitReady: (ms: number) => Promise<Ensure>;
  begin: (redirectUri: string) => Promise<string>;
  finish: (state: string, code: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  afterConnect: () => Promise<void>;
  /** Has the browser answer for the page GMB Everywhere sends it back to, so that page never has to load. */
  mockReturn: (redirectUri: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  /** The words on the page the browser shows now. */
  pageText: () => Promise<string>;
  /** Saves the browser's sign-in to the GMB Everywhere web app, for every workspace to use. */
  saveSession: () => Promise<boolean>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}
const READY = { state: "up" as const, message: "The built-in browser is ready." };
const real = (): Deps => ({ runner: liveRunner(), ensure: () => (isBuiltin() ? Promise.resolve(READY) : ensureOmbRunning()), waitReady: (ms) => (isBuiltin() ? Promise.resolve(READY) : waitForOmb(ms)), begin: (r) => beginConnect(r), finish: (s, c) => finishConnect(s, c), afterConnect: () => listToolsAfterConnect(), mockReturn: (u) => liveMock(u), pageText: async () => { const r = await liveText(3_000); return r.ok ? r.text : ""; }, saveSession: () => liveSaveAppSession(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)), now: Date.now });

const TOTAL_MS = 120_000, HUMAN_MS = 6 * 60_000, STALE_MS = 8 * 60_000, KEEP_MS = 10 * 60_000;
const APP_LOGIN = "https://app.gmbeverywhere.com/release7/admin-pages/signup-login.html?v=2";
const APPROVE = ["Allow", "Authorize", "Approve", "Accept", "Continue", "Connect"];
const g = globalThis as unknown as { __gmbeJobs?: Map<string, Job> };
const jobs = (): Map<string, Job> => (g.__gmbeJobs ??= new Map());
const keyOf = (): string => currentWorkspace() ?? "agency";

/** The newest connection attempt of this workspace (a finished one is kept for ten minutes so the page can show how it ended). */
export function currentJob(now = Date.now()): Job | null {
  const j = jobs().get(keyOf());
  if (!j) return null;
  const done = j.phase === "connected" || j.phase === "failed";
  if (done ? now - j.updatedAt > KEEP_MS : now - j.updatedAt > STALE_MS) { jobs().delete(keyOf()); return null; }
  return { ...j };
}
const running = (now: number): boolean => { const j = currentJob(now); return !!j && j.phase !== "connected" && j.phase !== "failed"; };

export function validCredentials(u: unknown, p: unknown): { username: string; password: string } | null {
  if (typeof u !== "string" || typeof p !== "string") return null;
  const username = u.trim();
  if (!username || username.length > 300 || !p || p.length > 300) return null;
  if (/[\u0000-\u001f\u007f]/u.test(username) || /[\u0000-\u001f\u007f]/u.test(p)) return null;
  return { username, password: p };
}

export async function startBrowserConnect(input: { username: string; password: string; redirectUri: string }, deps: Deps = real()): Promise<{ ok: true; job: Job } | { ok: false; error: string; status: number }> {
  const now = deps.now();
  if (running(now)) return { ok: true, job: currentJob(now)! };
  const b = await deps.ensure();
  if (b.state === "failed") return { ok: false, error: b.message, status: 503 };
  const job: Job = { phase: "opening", message: b.state === "starting" ? "Starting the browser. The first start can take a few minutes…" : "Opening GMB Everywhere in the browser…", startedAt: now, updatedAt: now };
  const key = keyOf();
  jobs().set(key, job);
  const ws = currentWorkspace();
  void runInWorkspace(ws, () => run(key, job, input, deps, b.state === "starting")).catch(() => undefined);
  return { ok: true, job: { ...job } };
}

async function run(key: string, job: Job, input: { username: string; password: string; redirectUri: string }, d: Deps, waitForBrowser: boolean): Promise<void> {
  const { username, password, redirectUri } = input;
  // The same visible browser the person sees in AI Audit: they watch the sign-in, and can take over when it needs them.
  const sid = liveId();
  const scrub = (t: string): string => [password, username].filter(Boolean).reduce((s, x) => s.split(x).join("***"), t).slice(0, 200);
  const set = (phase: JobPhase, message: string, needs?: Job["needs"]): void => { job.phase = phase; job.message = message; job.updatedAt = d.now(); if (needs) job.needs = needs; jobs().set(key, job); };
  const fail = (message: string, needs?: Job["needs"]): void => set("failed", scrub(message), needs);
  try {
    if (waitForBrowser) {
      const up = await d.waitReady(4 * 60_000);
      if (up.state !== "up") return fail(up.state === "starting" ? "The browser did not finish starting in four minutes. Try again in a moment." : up.message);
      set("opening", "Opening GMB Everywhere in the browser…");
    }
    let authorize: string;
    try { authorize = await d.begin(redirectUri); } catch (e) { return fail(e instanceof Error ? e.message : "Could not start the GMB Everywhere sign-in."); }
    const opened = await d.runner.open(sid, authorize);
    if (!opened.ok) return fail(`The browser could not open GMB Everywhere. ${opened.error}`);
    // The way back: the browser answers for the return page itself, as its network gate would not let it reach an app on this computer.
    const mocked = await d.mockReturn(redirectUri);
    if (!mocked.ok) return fail(mocked.error);
    // A browser that was already open stays where it was: take it to the sign-in page. A new one was opened on it already.
    if (!onGmbeHost(d.runner.page(sid)?.url ?? "")) {
      const went = await d.runner.step(sid, { id: "gmbe-goto", action: "goto", value: authorize });
      if (!went.ok) return fail(`The browser could not open GMB Everywhere. ${went.error}`);
    }

    const started = d.now();
    let deadline = started + TOTAL_MS, humanSince = 0;
    let signedIn = false, tries = 0;
    const clicked = new Set<string>();
    while (d.now() < deadline) {
      const st = await d.runner.inspect(sid);
      const seen = [st?.url, d.runner.page(sid)?.url].filter((x): x is string => !!x);
      const back = seen.find((u) => u.startsWith(redirectUri));
      if (back) {
        set("finishing", "Finishing the connection…");
        const q = new URL(back).searchParams;
        if (q.get("error")) return fail(`GMB Everywhere did not allow the connection (${q.get("error")}).`);
        const code = q.get("code"), state = q.get("state");
        if (!code || !state) return fail("GMB Everywhere returned without a sign-in code. Try again.");
        const done = await d.finish(state, code);
        if (!done.ok) return fail(done.error);
        await d.afterConnect().catch(() => undefined);
        // The extension's "Find more" details are shown to a signed-in GMB Everywhere web app, so sign the browser in there too (same account; best effort).
        set("finishing", "Signing in to the GMB Everywhere web app…");
        const appNote = await signInToApp(sid, username, password, d, scrub);
        // Back to Google Maps, where the extension's buttons show, instead of leaving the browser on the answered return page.
        await d.runner.step(sid, { id: "gmbe-maps", action: "goto", value: START_PAGE }).catch(() => undefined);
        return set("connected", `GMB Everywhere is connected.${appNote}`);
      }
      if (st?.blocker) {
        // A human check or a verification code: the in-built browser can not do that, the person can, in the browser shown in AI Audit. It carries on when they are done.
        if (!humanSince) { humanSince = d.now(); deadline = Math.max(deadline, humanSince + HUMAN_MS + 5000); }
        if (d.now() - humanSince > HUMAN_MS) return fail(st.blocker === "captcha" ? "GMB Everywhere asked to prove you are human and it was not completed in six minutes." : "GMB Everywhere asked for a verification code and it was not entered in six minutes.", st.blocker);
        set("needs-you", st.blocker === "captcha" ? "GMB Everywhere wants you to prove you are human. Complete it in the browser below; the sign-in carries on by itself." : "GMB Everywhere wants a verification code. Enter it in the browser below; the sign-in carries on by itself.", st.blocker);
        await d.sleep(1500);
        continue;
      }
      humanSince = 0;
      if (st?.loginForm && !signedIn) {
        set("signing-in", "Signing in to GMB Everywhere…");
        const r = await d.runner.login(sid, { username, password });
        if (!r.ok) return fail(`The GMB Everywhere sign-in did not work. ${r.error}`);
        signedIn = true;
      } else if (st?.loginForm && signedIn) {
        return fail("GMB Everywhere did not accept that email and password.");
      } else if (st && onGmbeHost(st.url) && tries < 12) {
        // Not a sign-in form and not back yet: probably the consent page. Press the first button it has that says to go ahead.
        set("approving", "Allowing access in GMB Everywhere…");
        const label = APPROVE.find((l) => !clicked.has(l));
        tries++;
        if (label) { clicked.add(label); const r = await d.runner.step(sid, { id: `allow-${label}`, action: "click", target: label }); if (!r.ok) clicked.add(label); }
      }
      await d.sleep(1500);
    }
    const last = (() => { try { const u = new URL(d.runner.page(sid)?.url ?? ""); return `${u.hostname}${u.pathname}`; } catch { return "unknown page"; } })();
    fail(`GMB Everywhere did not finish signing in within two minutes (stopped on ${last}).`);
  } catch (e) {
    fail(e instanceof Error ? e.message : "The sign-in stopped unexpectedly.");
  }
}

/**
 * Signs the browser in to GMB Everywhere's web app (where "Find more" shows its details) with the account just connected. The page has a Sign up form and a Login form: it
 * switches to Login first and only types the details when the Sign up form is gone, so it can never try to create an account. Returns a note for the person when it could not.
 */
async function signInToApp(sid: string, username: string, password: string, d: Deps, scrub: (t: string) => string): Promise<string> {
  const skipped = " The web app sign-in, which the Find more details need, did not complete: sign in once in the live browser panel.";
  try {
    const went = await d.runner.step(sid, { id: "gmbe-app", action: "goto", value: APP_LOGIN });
    if (!went.ok) return skipped;
    const tab = await d.runner.step(sid, { id: "gmbe-app-login-tab", action: "click", target: "Login" });
    if (!tab.ok) return skipped;
    await d.sleep(800);
    if (/\bName\b/.test(await d.pageText())) return skipped; // the Sign up form is still the one showing
    const r = await d.runner.login(sid, { username, password });
    if (!r.ok) return skipped.replace("did not complete", scrub(`did not complete (${r.error})`));
    // Signed in (the page left the sign-up / login page): keep that sign-in, so no reseller has to do it again.
    const now = await d.runner.inspect(sid);
    if (!now || /signup-login/i.test(now.url)) return skipped;
    await d.saveSession().catch(() => false);
    return "";
  } catch { return skipped; }
}
