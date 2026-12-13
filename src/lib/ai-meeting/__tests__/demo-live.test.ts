// A real browser run against a public page. Off unless DEMO_LIVE_TEST=1 (it opens Chromium and needs the internet).
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";

describe.runIf(process.env.DEMO_LIVE_TEST === "1")("live demo browser (real)", () => {
  it("opens a page, clicks a link, scrolls, and sends pictures", async () => {
    const { playwrightRunner: r } = await import("../demo-runner");
    const id = "mtg_live_test";
    try {
      const o = await r.open(id, "https://example.com/");
      expect(o).toEqual({ ok: true });
      const f1 = r.latest(id)!;
      expect(f1.bytes.subarray(0, 2).toString("hex")).toBe("ffd8"); // a JPEG
      expect(r.page(id)?.title).toMatch(/Example/);
      expect(await r.step(id, { id: "1", action: "scroll", value: "200" })).toEqual({ ok: true });
      const bad = await r.step(id, { id: "2", action: "click", target: "No such button anywhere" });
      expect(bad.ok).toBe(false);
      expect(await r.step(id, { id: "3", action: "click", target: "Learn more" })).toEqual({ ok: true });
      expect(r.page(id)?.url).toMatch(/iana\.org/);
      const f2 = await r.frame(id, f1.seq, 3000);
      expect(f2 && f2.seq).toBeGreaterThan(f1.seq);
      // a private address is refused, even through a link
      expect(await r.open("mtg_live_test2", "https://localhost/")).toMatchObject({ ok: false });
      expect(await r.open("mtg_live_test3", "https://127.0.0.1/")).toMatchObject({ ok: false });
    } finally { await r.close(id); await r.close("mtg_live_test2"); }
  }, 120_000);
});

// A real sign-in against a small local site: a one-page form, a two-step form, a wrong password, a logout, and a human check.
describe.runIf(process.env.DEMO_LIVE_TEST === "1")("live demo sign-in (real browser, local site)", () => {
  it("signs in, notices it is logged out, signs in again, and reports what it cannot do", async () => {
    process.env.DEMO_ALLOW_PRIVATE = "1"; // the test site is on this computer
    const PW = "Correct-Horse-9";
    const page = (body: string) => `<!doctype html><html><head><title>Demo app</title></head><body>${body}</body></html>`;
    const form = (action: string, fields: string, button: string) => page(`<form method="post" action="${action}">${fields}<button type="submit">${button}</button></form>`);
    const srv = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://x");
      const authed = /(^|; )s=1/.test(req.headers.cookie ?? "");
      const send = (html: string, code = 200) => { res.writeHead(code, { "Content-Type": "text/html" }); res.end(html); };
      const go = (to: string, cookie?: string) => { res.writeHead(302, { Location: to, ...(cookie ? { "Set-Cookie": cookie } : {}) }); res.end(); };
      let body = "";
      req.on("data", (c) => { body += c; });
      req.on("end", () => {
        const f = new URLSearchParams(body);
        if (url.pathname === "/home") return authed ? send(page("<h1>Welcome back</h1><a href='/logout'>Log out</a>")) : go("/login");
        if (url.pathname === "/logout") return go("/login", "s=0; Path=/; Max-Age=0");
        if (url.pathname === "/login" && req.method === "POST") return f.get("password") === PW ? go("/home", "s=1; Path=/") : go("/login?err=1");
        if (url.pathname === "/login") return send(form("/login", '<label>Email <input name="email" type="email"></label><label>Password <input name="password" type="password"></label>', "Sign in") + (url.searchParams.get("err") ? "<p>Invalid credentials</p>" : ""));
        if (url.pathname === "/login2" && req.method === "POST") return go("/login2/pw");
        if (url.pathname === "/login2") return send(form("/login2", '<label>Email <input name="email" type="email"></label>', "Continue"));
        if (url.pathname === "/login2/pw" && req.method === "POST") return f.get("password") === PW ? go("/home", "s=1; Path=/") : go("/login2/pw");
        if (url.pathname === "/login2/pw") return send(form("/login2/pw", '<label>Password <input name="password" type="password"></label>', "Sign in"));
        if (url.pathname === "/captcha") return send(page("<p>Please verify you are human. I'm not a robot</p>"));
        return send(page("<p>not found</p>"), 404);
      });
    });
    await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
    const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    const { playwrightRunner: r } = await import("../demo-runner");
    const id = "mtg_live_login", id2 = "mtg_live_login2", id3 = "mtg_live_login3";
    try {
      expect(await r.open(id, `${base}/login`)).toEqual({ ok: true });
      expect(await r.inspect(id)).toMatchObject({ loginForm: true, blocker: null });
      expect(await r.login(id, { username: "demo@example.com", password: "wrong-password" })).toMatchObject({ ok: false, error: expect.stringContaining("did not work") });
      expect(await r.login(id, { username: "demo@example.com", password: PW })).toEqual({ ok: true });
      expect(r.page(id)?.url).toBe(`${base}/home`);
      expect(await r.inspect(id)).toMatchObject({ loginForm: false });
      // the app logs the account out: the page asks for a sign-in again, and signing in once more works
      expect(await r.step(id, { id: "x", action: "goto", value: `${base}/logout` })).toEqual({ ok: true });
      expect(await r.inspect(id)).toMatchObject({ loginForm: true });
      expect(await r.login(id, { username: "demo@example.com", password: PW })).toEqual({ ok: true });
      expect(r.page(id)?.url).toBe(`${base}/home`);
      // a form that asks for the username first and the password on the next page
      expect(await r.open(id2, `${base}/login2`)).toEqual({ ok: true });
      expect(await r.login(id2, { username: "demo@example.com", password: PW })).toEqual({ ok: true });
      expect(r.page(id2)?.url).toBe(`${base}/home`);
      await r.close(id); await r.close(id2); // the server allows two demos at once
      // a human check is reported, never worked around
      expect(await r.open(id3, `${base}/captcha`)).toEqual({ ok: true });
      expect(await r.inspect(id3)).toMatchObject({ blocker: "captcha" });
    } finally { await r.close(id); await r.close(id2); await r.close(id3); srv.close(); delete process.env.DEMO_ALLOW_PRIVATE; }
  }, 180_000);
});
