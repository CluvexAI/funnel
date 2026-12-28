import { describe, expect, it } from "vitest";
import { cleanDemo } from "../demos";
import { createOpenMausBotRunner, ombConfig, ombStatus } from "../demo-runner-omb";

const ENV = { OPENMAUSBOT_DEMO_URL: "http://omb.test:8812/", OPENMAUSBOT_DEMO_KEY: "k".repeat(32) };
const JPEG = Buffer.from([0xff, 0xd8, 1, 0xff, 0xd9]);

/** A fake OpenMausBot demo browser. */
function fake(opts: { steps?: (body: Record<string, unknown>) => { status: number; json: unknown } } = {}) {
  const calls: { method: string; path: string; auth: string | null; body?: Record<string, unknown> }[] = [];
  let seq = 0, open = false;
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.replace("/demo-browser/v1", "") + url.search;
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    const auth = new Headers(init?.headers).get("authorization");
    calls.push({ method: init?.method ?? "GET", path, auth, body });
    if (auth !== `Bearer ${ENV.OPENMAUSBOT_DEMO_KEY}`) return new Response(JSON.stringify({ ok: false, error: "Not found." }), { status: 401 });
    const json = (status: number, b: unknown) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
    if (path === "/status") return json(200, { ok: true, sessions: open ? 1 : 0, max: 2 });
    if (path === "/sessions" && init?.method === "POST") { open = true; seq = 1; return json(200, { ok: true }); }
    if (path.endsWith("/step")) { const r = opts.steps?.(body!) ?? { status: 200, json: { ok: true } }; if (r.status === 200) seq++; return json(r.status, r.json); }
    if (path.endsWith("/login")) { seq++; return json(422, { ok: false, error: `bad password ${String(body?.password)}` }); }
    if (path.endsWith("/state")) return json(200, { ok: true, state: { url: "https://app.example.com/", title: "App", loginForm: true, blocker: "captcha", signedOutHint: false } });
    if (path.includes("/frame")) {
      const since = Number(url.searchParams.get("since"));
      if (seq <= since) return new Response(null, { status: 204 });
      return new Response(JPEG, { status: 200, headers: { "content-type": "image/jpeg", "x-frame-seq": String(seq), "x-page-url": encodeURIComponent("https://app.example.com/next"), "x-page-title": encodeURIComponent("Next page") } });
    }
    if (init?.method === "DELETE") { open = false; return json(200, { ok: true }); }
    return json(404, { ok: false, error: "Not found." });
  }) as unknown as typeof fetch;
  return { f, calls };
}
const allow = async () => true;

describe("OpenMausBot demo browser config", () => {
  it("needs a key and a real address, and never needs one in the page", async () => {
    expect(ombConfig({})).toBeNull();
    expect(ombConfig({ OPENMAUSBOT_DEMO_KEY: "k", OPENMAUSBOT_DEMO_URL: "ftp://x" })).toBeNull();
    expect(ombConfig({ OPENMAUSBOT_DEMO_KEY: "k" })?.base).toBe("http://127.0.0.1:8812/demo-browser/v1");
    expect((await ombStatus({})).configured).toBe(false);
  });
  it("says plainly when OpenMausBot is down, refuses the key, or is ready", async () => {
    const { f } = fake();
    expect(await ombStatus(ENV, f)).toMatchObject({ configured: true, reachable: true, max: 2 });
    expect(await ombStatus({ ...ENV, OPENMAUSBOT_DEMO_KEY: "wrong" }, f)).toMatchObject({ reachable: false, message: expect.stringContaining("key") });
    const down = (async () => { throw new Error("ECONNREFUSED"); }) as unknown as typeof fetch;
    expect(await ombStatus(ENV, down)).toMatchObject({ configured: true, reachable: false });
  });
});

describe("OpenMausBot runner", () => {
  it("opens, steps, keeps pictures and page info, and closes", async () => {
    const { f, calls } = fake();
    const r = createOpenMausBotRunner(ENV, f, allow);
    expect(await r.open("mtg1", "https://app.example.com/")).toEqual({ ok: true });
    expect(r.has("mtg1")).toBe(true);
    expect(r.latest("mtg1")?.bytes.subarray(0, 2).toString("hex")).toBe("ffd8");
    const before = r.latest("mtg1")!.seq;
    expect(await r.step("mtg1", { id: "1", action: "click", target: "Save" })).toEqual({ ok: true });
    expect(calls.find((c) => c.path.endsWith("/step"))?.body).toEqual({ action: "click", target: "Save" });
    expect(r.latest("mtg1")!.seq).toBeGreaterThan(before);
    expect(r.page("mtg1")).toEqual({ title: "Next page", url: "https://app.example.com/next" });
    expect(await r.thumb!("mtg1")).not.toBeNull();
    expect(await r.inspect("mtg1")).toMatchObject({ loginForm: true, blocker: "captcha" });
    await r.close("mtg1");
    expect(r.has("mtg1")).toBe(false);
    expect(calls.some((c) => c.method === "DELETE")).toBe(true);
    expect(await r.step("mtg1", { id: "2", action: "scroll", value: "200" })).toMatchObject({ ok: false });
  });

  it("opens a new browser when OpenMausBot no longer has the one it remembers, and does not when it still has it", async () => {
    const { f, calls } = fake();
    let gone = false;
    const wrapped = (async (input: string | URL | Request, init?: RequestInit) => {
      if (gone && new URL(String(input)).pathname.endsWith("/state")) return new Response(JSON.stringify({ ok: false, error: "The demo browser is not running." }), { status: 404, headers: { "content-type": "application/json" } });
      return f(input, init);
    }) as typeof fetch;
    const r = createOpenMausBotRunner(ENV, wrapped, allow);
    const opens = () => calls.filter((c) => c.method === "POST" && c.path === "/sessions").length;
    expect(await r.open("a1", "https://app.example.com/")).toEqual({ ok: true });
    expect(await r.open("a1", "https://app.example.com/")).toEqual({ ok: true });
    expect(opens()).toBe(1); // still there: nothing new is started
    gone = true; // OpenMausBot was restarted
    expect(await r.open("a1", "https://app.example.com/")).toEqual({ ok: true });
    expect(opens()).toBe(2); // the forgotten one is replaced, not believed
    expect(r.has("a1")).toBe(true);
    await r.close("a1");
  });

  it("checks addresses itself, before asking OpenMausBot", async () => {
    const { f, calls } = fake();
    const r = createOpenMausBotRunner(ENV, f, async (h) => h !== "evil.example.com");
    expect(await r.open("m", "https://localhost/")).toMatchObject({ ok: false });
    expect(await r.open("m", "https://evil.example.com/")).toMatchObject({ ok: false });
    expect(calls).toHaveLength(0);
    await r.open("m", "https://app.example.com/");
    expect(await r.step("m", { id: "g", action: "goto", value: "https://evil.example.com/x" })).toMatchObject({ ok: false });
    expect(calls.some((c) => c.path.endsWith("/step"))).toBe(false);
    await r.close("m");
  });

  it("passes a failed step's reason on, and explains a missing setup, a wrong key and an unreachable server", async () => {
    const { f } = fake({ steps: () => ({ status: 422, json: { ok: false, error: 'Could not find "Nope" on the page.' } }) });
    const r = createOpenMausBotRunner(ENV, f, allow);
    await r.open("m", "https://app.example.com/");
    expect(await r.step("m", { id: "1", action: "click", target: "Nope" })).toEqual({ ok: false, error: 'Could not find "Nope" on the page.' });
    await r.close("m");
    expect(await createOpenMausBotRunner({}, f, allow).open("x", "https://app.example.com/")).toMatchObject({ ok: false, error: expect.stringContaining("not set up") });
    expect(await createOpenMausBotRunner({ ...ENV, OPENMAUSBOT_DEMO_KEY: "wrong" }, f, allow).open("x", "https://app.example.com/")).toMatchObject({ ok: false, error: expect.stringContaining("key") });
    const down = (async () => { throw new Error("ECONNREFUSED"); }) as unknown as typeof fetch;
    expect(await createOpenMausBotRunner(ENV, down, allow).open("x", "https://app.example.com/")).toMatchObject({ ok: false, error: expect.stringContaining("not running") });
  });

  it("never lets the password come back in an error", async () => {
    const { f } = fake();
    const r = createOpenMausBotRunner(ENV, f, allow);
    await r.open("m", "https://app.example.com/");
    const out = await r.login("m", { username: "u@x.co", password: "hunter22" });
    expect(out).toMatchObject({ ok: false });
    expect(JSON.stringify(out)).not.toContain("hunter22");
    await r.close("m");
  });

  it("waits for a newer picture", async () => {
    const { f } = fake();
    const r = createOpenMausBotRunner(ENV, f, allow);
    await r.open("m", "https://app.example.com/");
    const first = r.latest("m")!;
    expect(await r.frame("m", first.seq, 0)).toBeNull();
    void r.step("m", { id: "1", action: "scroll", value: "100" });
    const next = await r.frame("m", first.seq, 3000);
    expect(next && next.seq).toBeGreaterThan(first.seq);
    await r.close("m");
  });
});

describe("a demo's browser choice", () => {
  const base = { title: "T", startUrl: "https://app.example.com/", steps: [{ action: "say", say: "Hi" }] };
  it("leaves the browser to be picked when the demo runs (automatic), and keeps an explicit choice", () => {
    expect(cleanDemo(base)).toMatchObject({ ok: true, browser: undefined });
    expect(cleanDemo({ ...base, browser: "auto" })).toMatchObject({ ok: true, browser: undefined });
    expect(cleanDemo({ ...base, browser: "openmausbot" })).toMatchObject({ ok: true, browser: "openmausbot" });
    expect(cleanDemo({ ...base, browser: "playwright" })).toMatchObject({ ok: true, browser: "playwright" });
    expect(cleanDemo({ ...base, browser: "firefox" })).toMatchObject({ ok: false });
  });
});
