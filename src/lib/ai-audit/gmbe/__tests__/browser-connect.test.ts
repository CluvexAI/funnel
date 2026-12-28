// Connecting through the browser: sign in, allow, read the code from where GMB Everywhere sends the browser, and never keep or show the password.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { currentJob, startBrowserConnect, validCredentials, type Deps } from "../browser-connect";
import type { DemoRunner, PageState } from "@/lib/ai-meeting/demo-runner";

const REDIRECT = "https://app.example.com/gmb-everywhere/done";
const AUTH = "https://mcp.gmbeverywhere.com/oauth/authorize?x=1";
const CONSENT = "https://mcp.gmbeverywhere.com/connect?mcp_request=abc";
const page = (url: string, o: Partial<PageState> = {}): PageState => ({ url, title: "", loginForm: false, blocker: null, signedOutHint: false, ...o });
const SECRET = "p@ss-w0rd-Secret";

function rig(pages: PageState[], o: { loginError?: string; stepFails?: boolean; browser?: { state: "up" | "starting" | "failed"; message: string }; ready?: { state: "up" | "starting" | "failed"; message: string }; mockFails?: string; pageText?: string } = {}) {
  let i = 0, t = 0, last: PageState = pages[0];
  const log = { saved: 0, gotos: [] as string[], mocked: [] as string[], opened: [] as string[], logins: [] as { username: string; password: string }[], clicks: [] as string[], closed: 0, finished: [] as [string, string][], after: 0 };
  const cur = () => pages[Math.min(i, pages.length - 1)];
  const runner = {
    open: async (_id: string, url: string) => { log.opened.push(url); return { ok: true as const }; },
    inspect: async () => { const p = cur(); last = p; i++; return p; },
    login: async (_id: string, who: { username: string; password: string }) => { log.logins.push(who); return o.loginError ? { ok: false as const, error: o.loginError } : { ok: true as const }; },
    step: async (_id: string, s: { action?: string; target?: string; value?: string }) => { if (s.action === "goto") { log.gotos.push((s as { value?: string }).value ?? ""); return { ok: true as const }; } log.clicks.push(s.target ?? ""); return o.stepFails ? { ok: false as const, error: "no" } : { ok: true as const }; },
    page: () => ({ title: "", url: last.url }),
    close: async () => { log.closed++; },
  } as unknown as DemoRunner;
  const deps: Deps = {
    saveSession: async () => { log.saved++; return true; },
    pageText: async () => o.pageText ?? "Welcome to GMB Everywhere\nLogin\nEmail Address\nPassword",
    runner,
    ensure: async () => o.browser ?? { state: "up", message: "ready" },
    waitReady: async () => o.ready ?? { state: "up", message: "ready" },
    begin: async () => AUTH,
    finish: async (s, c) => { log.finished.push([s, c]); return { ok: true }; },
    afterConnect: async () => { log.after++; },
    mockReturn: async (u) => { log.mocked.push(u); return o.mockFails ? { ok: false as const, error: o.mockFails } : { ok: true as const }; },
    sleep: async (ms) => { t += ms; },
    now: () => t,
  };
  return { deps, log, clock: () => t };
}
const settled = async (clock: () => number) => vi.waitFor(() => expect(["connected", "failed"]).toContain(currentJob(clock())?.phase), { timeout: 3000 });
const input = { username: "me@agency.example", password: SECRET, redirectUri: REDIRECT };

beforeEach(() => { (globalThis as { __gmbeJobs?: unknown }).__gmbeJobs = new Map(); });

describe("connecting through the browser", () => {
  it("signs in, allows access, reads the code from the address it is sent to, and finishes", async () => {
    const r = rig([page(AUTH, { loginForm: true }), page(CONSENT), page(`${REDIRECT}?code=CODE1&state=STATE1`)]);
    const out = await startBrowserConnect(input, r.deps);
    expect(out.ok).toBe(true);
    await settled(r.clock);
    expect(r.log.opened).toEqual([AUTH]);
    expect(r.log.mocked).toEqual([REDIRECT]); // the way back is answered by the browser itself, before the sign-in page opens
    // the browser was opened on the sign-in page, so it is not sent there again; afterwards it goes back to Google Maps
    // ...then the web app is signed in to (for the Find more details), and the browser goes back to Google Maps
    expect(r.log.gotos).toEqual(["https://app.gmbeverywhere.com/release7/admin-pages/signup-login.html?v=2", "https://www.google.com/maps/search/restaurants%20nearby"]);
    expect(r.log.logins).toEqual([{ username: "me@agency.example", password: SECRET }, { username: "me@agency.example", password: SECRET }]);
    expect(r.log.clicks).toEqual(["Allow", "Login"]);
    expect(r.log.saved).toBe(1); // the web-app sign-in is kept for every workspace
    expect(r.log.clicks[0]).toBe("Allow");
    expect(r.log.finished).toEqual([["STATE1", "CODE1"]]);
    expect(r.log.after).toBe(1);
    expect(r.log.closed).toBe(0); // the browser stays open for the person to see
    expect(currentJob(r.clock())).toMatchObject({ phase: "connected" });
  });

  it("waits for the person to do a captcha or enter a code in the visible browser, then carries on", async () => {
    const r = rig([page(AUTH, { loginForm: true }), page(AUTH, { blocker: "captcha" }), page(AUTH, { blocker: "captcha" }), page(CONSENT), page(`${REDIRECT}?code=CX&state=SX`)]);
    await startBrowserConnect(input, r.deps); await settled(r.clock);
    expect(r.log.logins).toHaveLength(2); // GMB Everywhere, then its web app
    expect(r.log.finished).toEqual([["SX", "CX"]]);
    expect(currentJob(r.clock())).toMatchObject({ phase: "connected" });
  });

  it("gives up with a clear message when the check is never completed", async () => {
    const a = rig([page(AUTH, { blocker: "captcha" })]);
    await startBrowserConnect(input, a.deps); await settled(a.clock);
    expect(currentJob(a.clock())).toMatchObject({ phase: "failed", needs: "captcha" });
    expect(a.log.logins).toHaveLength(0);
    (globalThis as { __gmbeJobs?: unknown }).__gmbeJobs = new Map();
    const b = rig([page(AUTH, { loginForm: true }), page(CONSENT, { blocker: "code" })]);
    await startBrowserConnect(input, b.deps); await settled(b.clock);
    expect(currentJob(b.clock())).toMatchObject({ phase: "failed", needs: "code", message: expect.stringContaining("verification code") });
  });

  it("reports a wrong password without ever showing the password", async () => {
    const r = rig([page(AUTH, { loginForm: true }), page(AUTH, { loginForm: true })]);
    await startBrowserConnect(input, r.deps); await settled(r.clock);
    const j = currentJob(r.clock())!;
    expect(j.phase).toBe("failed");
    expect(j.message).toMatch(/did not accept/);
    expect(JSON.stringify(j)).not.toContain(SECRET);
  });

  it("scrubs the password and the email from an error the browser sends back", async () => {
    const r = rig([page(AUTH, { loginForm: true })], { loginError: `typed ${SECRET} for me@agency.example failed` });
    await startBrowserConnect(input, r.deps); await settled(r.clock);
    const m = currentJob(r.clock())!.message;
    expect(m).not.toContain(SECRET);
    expect(m).not.toContain("me@agency.example");
    expect(m).toContain("***");
  });

  it("fails clearly when GMB Everywhere refuses the connection", async () => {
    const r = rig([page(`${REDIRECT}?error=access_denied&state=S`)]);
    await startBrowserConnect(input, r.deps); await settled(r.clock);
    expect(currentJob(r.clock())?.message).toMatch(/access_denied/);
    expect(r.log.finished).toHaveLength(0);
  });

  it("gives up after two minutes on a page that never goes anywhere", async () => {
    const r = rig([page(AUTH, { loginForm: true }), page("https://mcp.gmbeverywhere.com/somewhere")], { stepFails: true });
    await startBrowserConnect(input, r.deps); await settled(r.clock);
    expect(currentJob(r.clock())).toMatchObject({ phase: "failed" });
    expect(currentJob(r.clock())?.message).toMatch(/two minutes/);
  });

  it("does not start when the browser is not set up, and a second start while one runs joins it", async () => {
    const off = rig([page(AUTH)], { browser: { state: "failed", message: "The browser is not set up." } });
    expect(await startBrowserConnect(input, off.deps)).toMatchObject({ ok: false, status: 503, error: expect.stringContaining("not set up") });
    expect(currentJob(0)).toBeNull();
    const r = rig([page(AUTH, { loginForm: true }), page(CONSENT), page(`${REDIRECT}?code=C&state=S`)]);
    const first = await startBrowserConnect(input, r.deps);
    const second = await startBrowserConnect(input, r.deps);
    expect(first.ok && second.ok).toBe(true);
    await settled(r.clock);
    expect(r.log.opened).toHaveLength(1);
  });
});

describe("signing in to the GMB Everywhere web app", () => {
  const flow = () => [page(AUTH, { loginForm: true }), page(CONSENT), page(`${REDIRECT}?code=CA&state=SA`)];
  it("never types the details while the Sign up form is the one showing, and says what to do", async () => {
    const r = rig(flow(), { pageText: "Welcome to GMB Everywhere\nSign up\nLogin\nName\nEmail Address\nPassword" });
    await startBrowserConnect(input, r.deps); await settled(r.clock);
    expect(r.log.logins).toHaveLength(1); // only the real sign-in to GMB Everywhere
    expect(r.log.saved).toBe(0);
    expect(currentJob(r.clock())).toMatchObject({ phase: "connected", message: expect.stringContaining("sign in once in the live browser panel") });
  });
  it("does not even try when the Login tab can not be found, and still ends connected", async () => {
    const r = rig(flow(), { stepFails: true });
    await startBrowserConnect(input, r.deps); await settled(r.clock);
    expect(r.log.logins).toHaveLength(1);
    expect(currentJob(r.clock())).toMatchObject({ phase: "connected" });
  });
  it("does not keep a sign-in that did not get past the login page", async () => {
    const wall = page("https://app.gmbeverywhere.com/release7/admin-pages/signup-login.html?v=2");
    const r = rig([page(AUTH, { loginForm: true }), page(CONSENT), page(`${REDIRECT}?code=CW&state=SW`), wall]);
    await startBrowserConnect(input, r.deps); await settled(r.clock);
    expect(r.log.saved).toBe(0);
    expect(currentJob(r.clock())).toMatchObject({ phase: "connected", message: expect.stringContaining("did not complete") });
  });
  it("keeps the password out of the note when the web app refuses it", async () => {
    let n = 0;
    const r = rig(flow());
    const real = r.deps.runner.login.bind(r.deps.runner);
    (r.deps.runner as { login: unknown }).login = async (id: string, who: { username: string; password: string }) => (++n === 2 ? { ok: false as const, error: `refused ${who.password}` } : real(id, who));
    await startBrowserConnect(input, r.deps); await settled(r.clock);
    const job = currentJob(r.clock())!;
    expect(job.phase).toBe("connected");
    expect(job.message).toContain("did not complete");
    expect(JSON.stringify(job)).not.toContain(SECRET);
  });
});

describe("a browser that was already open on something else", () => {
  it("is taken to the sign-in page first, however long its address is", async () => {
    const long = `${AUTH}&${"x=1&".repeat(120)}`;
    const r = rig([page("https://www.google.com/maps"), page(AUTH, { loginForm: true }), page(CONSENT), page(`${REDIRECT}?code=C9&state=S9`)]);
    r.deps.begin = async () => long;
    await startBrowserConnect(input, r.deps); await settled(r.clock);
    expect(r.log.gotos[0]).toBe(long);
    expect(currentJob(r.clock())).toMatchObject({ phase: "connected" });
  });
});

describe("the way back from GMB Everywhere", () => {
  it("fails clearly, before signing in, when the browser can not answer for the return page", async () => {
    const r = rig([page(AUTH, { loginForm: true })], { mockFails: "The browser is out of date and can not take the sign-in back. Restart OpenMausBot." });
    await startBrowserConnect(input, r.deps); await settled(r.clock);
    expect(currentJob(r.clock())).toMatchObject({ phase: "failed", message: expect.stringContaining("out of date") });
    expect(r.log.logins).toHaveLength(0);
  });
});

describe("an Live browser that is not running yet", () => {
  it("waits for it to start, then signs in", async () => {
    const r = rig([page(AUTH, { loginForm: true }), page(CONSENT), page(`${REDIRECT}?code=C2&state=S2`)], { browser: { state: "starting", message: "starting" } });
    const out = await startBrowserConnect(input, r.deps);
    expect(out.ok && out.job.message).toMatch(/Starting the browser/);
    await settled(r.clock);
    expect(r.log.finished).toEqual([["S2", "C2"]]);
  });
  it("fails with a clear message when it never comes up", async () => {
    const r = rig([page(AUTH)], { browser: { state: "starting", message: "starting" }, ready: { state: "failed", message: "OpenMausBot stopped while starting." } });
    await startBrowserConnect(input, r.deps); await settled(r.clock);
    expect(currentJob(r.clock())).toMatchObject({ phase: "failed", message: "OpenMausBot stopped while starting." });
    expect(r.log.opened).toHaveLength(0);
  });
});

describe("sign-in details", () => {
  it("accepts an email and password, trims the email and refuses empty, huge or control-character values", () => {
    expect(validCredentials("  me@x.com ", "pw")).toEqual({ username: "me@x.com", password: "pw" });
    expect(validCredentials("", "pw")).toBeNull();
    expect(validCredentials("me@x.com", "")).toBeNull();
    expect(validCredentials("me@x.com", "a\nb")).toBeNull();
    expect(validCredentials("x".repeat(301), "pw")).toBeNull();
    expect(validCredentials(5, "pw")).toBeNull();
  });
});
