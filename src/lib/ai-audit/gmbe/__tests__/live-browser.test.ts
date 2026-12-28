// The visible OpenMausBot browser: what a person may do in it, which profile link the agent opens, and that the agent never opens a browser the person did not.

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ ensure: vi.fn(), runnerOpen: vi.fn() }));
vi.mock("@/lib/ai-meeting/demo-runner", async (orig) => ({ ...(await orig<typeof import("@/lib/ai-meeting/demo-runner")>()), publicHost: async (host: string) => !/(^|\.)(intranet|internal)$/.test(host) }));
vi.mock("@/lib/openmausbot/supervisor", () => ({ ensureOmbRunning: h.ensure }));
vi.mock("@/lib/ai-meeting/demo-runner-omb", async (orig) => ({ ...(await orig<typeof import("@/lib/ai-meeting/demo-runner-omb")>()), openMausBotRunner: { open: h.runnerOpen, close: vi.fn() } }));
// These tests are about the OpenMausBot way of running the browser; the built-in one has its own tests.
const env = { OPENMAUSBOT_DEMO_KEY: "k".repeat(30), OPENMAUSBOT_DEMO_URL: "http://127.0.0.1:8812", AI_AUDIT_BROWSER: "openmausbot" };

afterEach(() => { vi.unstubAllGlobals(); (globalThis as { __gmbeLast?: unknown }).__gmbeLast = undefined; h.ensure.mockReset(); h.runnerOpen.mockReset(); (globalThis as { __gmbeAgent?: unknown }).__gmbeAgent = undefined; });

function omb(open: boolean) {
  const calls: { url: string; method: string; body: unknown; auth: string }[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : undefined, auth: String((init?.headers as Record<string, string>)?.authorization) });
    const u = String(url);
    if (u.endsWith("/state")) return open ? new Response(JSON.stringify({ ok: true, state: { url: "https://www.google.com/maps", title: "Maps", loginForm: false, blocker: null } }), { status: 200, headers: { "content-type": "application/json" } }) : new Response(JSON.stringify({ ok: false }), { status: 404, headers: { "content-type": "application/json" } });
    if (u.endsWith("/step")) return new Response(JSON.stringify({ ok: open }), { status: open ? 200 : 404, headers: { "content-type": "application/json" } });
    if (u.includes("/frame")) return open ? new Response(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), { status: 200, headers: { "content-type": "image/jpeg", "x-frame-seq": "4" } }) : new Response(JSON.stringify({ ok: false }), { status: 404, headers: { "content-type": "application/json" } });
    return new Response("{}", { status: 404 });
  });
  return calls;
}

describe("what a person may do in the live browser", () => {
  it("accepts clicks, text, keys, scrolling, back, reload and public https addresses", async () => {
    const { cleanStep } = await import("../live-browser");
    expect(await cleanStep({ action: "goto", value: "https://www.google.com/maps/place/x" }, env)).toMatchObject({ ok: true, step: { action: "goto" } });
    expect(await cleanStep({ action: "clickAt", value: "640,360" }, env)).toEqual({ ok: true, step: { action: "clickAt", value: "640,360" } });
    expect(await cleanStep({ action: "typeText", value: "hello" }, env)).toMatchObject({ ok: true });
    expect(await cleanStep({ action: "press", value: "Enter" }, env)).toMatchObject({ ok: true });
    expect(await cleanStep({ action: "scroll", value: "-500" }, env)).toEqual({ ok: true, step: { action: "scroll", value: "-500" } });
    expect(await cleanStep({ action: "back" }, env)).toEqual({ ok: true, step: { action: "back" } });
    expect(await cleanStep({ action: "reload" }, env)).toEqual({ ok: true, step: { action: "reload" } });
  });
  it("refuses private or non-https addresses, odd clicks, control characters, long text, other keys and other actions", async () => {
    const { cleanStep } = await import("../live-browser");
    const bad: unknown[] = [
      { action: "goto", value: "http://example.com" }, { action: "goto", value: "https://localhost/" }, { action: "goto", value: "https://intranet" }, { action: "goto", value: "javascript:alert(1)" }, { action: "goto" },
      { action: "clickAt", value: "a,b" }, { action: "clickAt", value: "12345,1" }, { action: "clickAt" },
      { action: "typeText", value: "a\nb" }, { action: "typeText", value: "x".repeat(301) }, { action: "typeText", value: "" },
      { action: "press", value: "F5" }, { action: "press", value: "Control" }, { action: "scroll", value: "0" }, { action: "scroll", value: "9999" }, { action: "scroll", value: "abc" },
      { action: "eval", value: "1" }, { action: "click", value: "x" }, null, "goto",
    ];
    for (const b of bad) expect((await cleanStep(b, env)).ok, JSON.stringify(b)).toBe(false);
  });
});

describe("looking at the browser", () => {
  it("looks once at a time, even when many pages ask together", async () => {
    const calls = omb(true);
    const m = await import("../live-browser");
    await Promise.all([m.liveState(env), m.liveState(env), m.liveState(env)]);
    expect(calls.filter((c) => c.url.endsWith("/state"))).toHaveLength(1);
    await m.liveState(env);
    expect(calls.filter((c) => c.url.endsWith("/state"))).toHaveLength(2);
  });
  it("keeps showing an open browser that is only slow to answer, and says closed only when OpenMausBot says so", async () => {
    const m = await import("../live-browser");
    omb(true);
    expect((await m.liveState(env)).open).toBe(true);
    vi.stubGlobal("fetch", async () => { throw new Error("timed out"); }); // no answer at all
    const busy = await m.liveState(env);
    expect(busy).toMatchObject({ open: true, url: "https://www.google.com/maps", message: expect.stringContaining("busy") });
    omb(false); // OpenMausBot answers: there is no such session
    expect((await m.liveState(env)).open).toBe(false);
    vi.stubGlobal("fetch", async () => { throw new Error("timed out"); });
    expect((await m.liveState(env)).open).toBe(false); // and a browser it has said is closed does not come back from a timeout
  });
  it("says whether the GMB Everywhere extension is installed, and which version", async () => {
    const m = await import("../live-browser");
    const dir = mkdtempSync(join(tmpdir(), "omb-ext-"));
    expect(m.extensionInfo({ OPENMAUSBOT_STATE_DIR: dir })).toEqual({ installed: false, name: "GMB Everywhere", version: "" });
    mkdirSync(join(dir, "extensions", "gmb-everywhere"), { recursive: true });
    writeFileSync(join(dir, "extensions", "gmb-everywhere", ".cluvex-installed.json"), JSON.stringify({ name: "GMB Everywhere - GBP Audit for Local SEO", version: "5.14.0" }));
    expect(m.extensionInfo({ OPENMAUSBOT_STATE_DIR: dir })).toEqual({ installed: true, name: "GMB Everywhere - GBP Audit for Local SEO", version: "5.14.0" });
    omb(false);
    expect((await m.liveState({ ...env, OPENMAUSBOT_STATE_DIR: dir })).extension).toMatchObject({ installed: true, version: "5.14.0" });
  });
});

describe("the way back from the sign-in", () => {
  it("asks the browser to answer for the return page, using the server's key, and explains an out-of-date browser", async () => {
    const calls = omb(true);
    const m = await import("../live-browser");
    expect(await m.liveMock("http://localhost:3000/gmb-everywhere/done", env)).toEqual({ ok: true });
    const step = calls.find((c) => c.url.endsWith("/step"));
    expect(step?.body).toEqual({ action: "mockPage", value: "http://localhost:3000/gmb-everywhere/done" });
    expect(step?.auth).toBe(`Bearer ${env.OPENMAUSBOT_DEMO_KEY}`);
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ ok: false, error: "That step is not valid." }), { status: 422, headers: { "content-type": "application/json" } }));
    expect(await m.liveMock("http://localhost:3000/gmb-everywhere/done", env)).toMatchObject({ ok: false, error: expect.stringContaining("out of date") });
  });
  it("is not something the page's own controls can ask for", async () => {
    const { cleanStep } = await import("../live-browser");
    expect((await cleanStep({ action: "mockPage", value: "http://localhost:3000/x" }, env)).ok).toBe(false);
  });
});

describe("the profile link", () => {
  it("is the business's Maps link, or a Maps search for its name and city", async () => {
    const { profileUrl } = await import("../live-browser");
    expect(profileUrl({ name: "Zion Beauty", city: "Kolkata", mapsUrl: "https://maps.google.com/?cid=1" })).toBe("https://maps.google.com/?cid=1");
    expect(profileUrl({ name: "Zion Beauty", city: "Kolkata" })).toBe("https://www.google.com/maps/search/?api=1&query=Zion%20Beauty%20Kolkata");
    expect(profileUrl({ name: "A", mapsUrl: "http://insecure.example/x" })).toBe("https://www.google.com/maps/search/?api=1&query=A");
    expect(profileUrl({ name: "Mocambo Restaurant and Bar", city: "Kolkata", placeId: "ChIJxe9gBXcCoDoRPDwZJjUSbGw" })).toBe("https://www.google.com/maps/search/?api=1&query=Mocambo%20Restaurant%20and%20Bar%20Kolkata&query_place_id=ChIJxe9gBXcCoDoRPDwZJjUSbGw");
    // an id that is not a Google place id is left out, so Maps searches the name instead of showing an empty place
    expect(profileUrl({ name: "A", city: "B", placeId: "0x3a02770560e5efc5:0x6c123526196a3c3f" })).toBe("https://www.google.com/maps/search/?api=1&query=A%20B");
    expect(profileUrl({ name: "A", placeId: "ChIJshort" })).toBe("https://www.google.com/maps/search/?api=1&query=A");
  });
});

describe("the AI Audit agent and the browser", () => {
  it("opens the profile in a browser the person has open, tells the page which profile it is, and uses the server's key", async () => {
    const calls = omb(true);
    const m = await import("../live-browser");
    await m.agentOpenProfile({ name: "Zion Beauty", city: "Kolkata", mapsUrl: "https://maps.google.com/?cid=7" }, env);
    expect(h.ensure).not.toHaveBeenCalled(); // already open: nothing to start
    const step = calls.find((c) => c.url.endsWith("/step"));
    expect(step?.body).toEqual({ action: "goto", value: "https://maps.google.com/?cid=7" });
    expect(step?.auth).toBe(`Bearer ${env.OPENMAUSBOT_DEMO_KEY}`);
    expect((await m.liveState(env)).agent).toMatchObject({ name: "Zion Beauty", url: "https://maps.google.com/?cid=7" });
  });
  it("opens the browser itself, on the profile, when it is closed and OpenMausBot is up", async () => {
    omb(false);
    h.ensure.mockResolvedValue({ state: "up", message: "ready" });
    h.runnerOpen.mockResolvedValue({ ok: true });
    const m = await import("../live-browser");
    await m.agentOpenProfile({ name: "Mocambo Restaurant and Bar", city: "Kolkata", placeId: "ChIJxe9gBXcCoDoRPDwZJjUSbGw" }, env);
    expect(h.runnerOpen).toHaveBeenCalledWith(expect.stringMatching(/^ai-audit-/), expect.stringContaining("query_place_id=ChIJxe9gBXcCoDoRPDwZJjUSbGw"));
    expect((await m.liveState(env)).agent).toMatchObject({ name: "Mocambo Restaurant and Bar" });
  });
  it("leaves a closed browser alone while OpenMausBot is still starting, and never throws", async () => {
    const calls = omb(false);
    h.ensure.mockResolvedValue({ state: "starting", message: "starting" });
    const m = await import("../live-browser");
    await m.agentOpenProfile({ name: "Zion Beauty" }, env);
    expect(h.runnerOpen).not.toHaveBeenCalled();
    expect(calls.some((c) => c.url.endsWith("/step"))).toBe(false);
    expect((await m.liveState(env)).agent).toBeNull();
    h.ensure.mockRejectedValue(new Error("boom"));
    await expect(m.agentOpenProfile({ name: "Zion Beauty" }, env)).resolves.toBeUndefined();
  });
  it("reports an open browser's page, a closed one, and a picture or none", async () => {
    omb(true);
    const m = await import("../live-browser");
    expect(await m.liveState(env)).toMatchObject({ open: true, url: "https://www.google.com/maps", title: "Maps" });
    expect((await m.liveFrame(0, 0, env)).kind).toBe("frame");
    omb(false);
    expect((await m.liveState(env)).open).toBe(false);
    expect((await m.liveFrame(0, 0, env)).kind).toBe("closed");
    expect(await m.liveStep({ action: "reload" }, env)).toMatchObject({ ok: false, error: expect.stringContaining("closed") });
  });
});

describe("reading the page", () => {
  it("asks for the words on the page and reports a closed browser", async () => {
    const m = await import("../live-browser");
    vi.stubGlobal("fetch", async (url: string) => String(url).includes("/text?max=500") ? new Response(JSON.stringify({ ok: true, text: "Hello", url: "https://x.example/", title: "X" }), { status: 200, headers: { "content-type": "application/json" } }) : new Response(JSON.stringify({ ok: false }), { status: 404, headers: { "content-type": "application/json" } }));
    expect(await m.liveText(500, env)).toEqual({ ok: true, text: "Hello", url: "https://x.example/", title: "X" });
    expect(await m.liveText(100_000, env)).toMatchObject({ ok: false, error: "The browser is closed." });
  });
});

describe("the built-in browser (the default)", () => {
  const builtin = { OPENMAUSBOT_STATE_DIR: "" };
  it("is what AI Audit uses unless OpenMausBot is asked for", async () => {
    const m = await import("../live-browser");
    expect(m.isBuiltin({})).toBe(true);
    expect(m.isBuiltin({ AI_AUDIT_BROWSER: "builtin" })).toBe(true);
    expect(m.isBuiltin({ AI_AUDIT_BROWSER: "openmausbot" })).toBe(false);
    expect(m.isBuiltin({ AI_AUDIT_BROWSER: " OpenMausBot " })).toBe(false);
  });
  it("says closed, and starts nothing, when no browser has been opened (it never launches Chrome just to answer a question)", async () => {
    const m = await import("../live-browser");
    const e = { ...builtin };
    expect(await m.liveState(e)).toMatchObject({ open: false, url: "" });
    expect(await m.liveFrame(0, 0, e)).toEqual({ kind: "closed" });
    expect(await m.liveText(500, e)).toMatchObject({ ok: false });
    expect(await m.liveStep({ action: "reload" }, e)).toMatchObject({ ok: false, error: expect.stringContaining("closed") });
    expect(await m.liveStep({ action: "clickAt", value: "10,10" }, e)).toMatchObject({ ok: false });
  });
  it("only answers for a real return page, and refuses a whole site, wildcards and sign-in details", async () => {
    const m = await import("../live-browser");
    for (const bad of ["http://localhost:3000/", "http://localhost:3000", "https://x.example/a*", "https://u:p@x.example/a", "file:///etc/passwd", "nonsense", ""]) {
      expect(await m.liveMock(bad, {}), bad).toMatchObject({ ok: false });
    }
  });
  it("still refuses a page that is not public https, before any browser is involved", async () => {
    const { cleanStep } = await import("../live-browser");
    expect((await cleanStep({ action: "goto", value: "http://localhost:3000/" }, {})).ok).toBe(false);
    expect((await cleanStep({ action: "goto", value: "https://intranet/x" }, {})).ok).toBe(false);
  });
});
