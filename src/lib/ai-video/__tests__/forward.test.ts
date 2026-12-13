// AI Video Creation: the rules for forwarding /ai-video/studio requests to the studio, and for starting it. No network, nothing started.
import { describe, expect, it } from "vitest";
import { adminOnly, answerHeaders, forwardHeaders, isInternal, sameSiteChange, studioTarget, startingPage, wantsPage } from "../forward";
import { lockState } from "../supervisor";

const O = "http://127.0.0.1:3010";

describe("where a request goes", () => {
  it("keeps the path and query, on the studio's own origin", () => {
    const t = studioTarget("/ai-video/studio/en/settings", "?provider=x", O);
    expect(t.ok && t.url.href).toBe("http://127.0.0.1:3010/ai-video/studio/en/settings?provider=x");
    expect(studioTarget("/ai-video/studio", "", O)).toMatchObject({ ok: true, rest: "/" });
  });
  it("refuses anything that would leave the studio's pages (dot segments, encoded or not, other paths, other hosts)", () => {
    for (const p of ["/ai-video/studio/../../api/control", "/ai-video/studio/%2e%2e/%2e%2e/api/x", "/ai-video/studiox", "/api/x", "//evil.example.com/ai-video/studio/a"]) {
      expect(studioTarget(p, "", O).ok, p).toBe(false);
    }
  });
});

describe("who may reach what", () => {
  it("keeps the provider settings and the calls that change providers or models to admins", () => {
    for (const [m, p] of [["GET", "/en/settings"], ["GET", "/settings"], ["GET", "/pt-BR/settings/x"], ["GET", "/api/providers"], ["POST", "/api/providers/abc/test"], ["PATCH", "/api/catalog"], ["POST", "/api/catalog/discover"]] as const) {
      expect(adminOnly(m, p), `${m} ${p}`).toBe(true);
    }
  });
  it("leaves making videos, the gallery and reading the model list to everyone", () => {
    for (const [m, p] of [["GET", "/en"], ["POST", "/api/generate"], ["POST", "/api/generate-image"], ["GET", "/api/models"], ["GET", "/api/catalog"], ["PATCH", "/api/gallery"], ["GET", "/api/download/abc"], ["GET", "/api/tasks"]] as const) {
      expect(adminOnly(m, p), `${m} ${p}`).toBe(false);
    }
  });
  it("shuts the studio's scheduler and workflow hooks for everyone", () => {
    for (const p of ["/api/internal/process-tasks", "/api/internal/reconcile-workflows", "/.well-known/workflow/v1/flow"]) expect(isInternal(p), p).toBe(true);
    expect(isInternal("/api/generate")).toBe(false);
  });
  it("lets a change through only from Cluvex's own pages", () => {
    expect(sameSiteChange("GET", null, "localhost:3000")).toBe(true);
    expect(sameSiteChange("POST", "http://localhost:3000", "localhost:3000")).toBe(true);
    expect(sameSiteChange("POST", "https://evil.example.com", "localhost:3000")).toBe(false);
    expect(sameSiteChange("POST", null, "localhost:3000")).toBe(false);
    expect(sameSiteChange("DELETE", "not a url", "localhost:3000")).toBe(false);
  });
});

describe("what the studio gets and what comes back", () => {
  it("passes a short list of headers, the language cookie only, the token, and the studio's own origin", () => {
    const h = forwardHeaders(new Headers({
      cookie: "cluvex_session=SECRET; NEXT_LOCALE=en; other=1", authorization: "Bearer x", "x-forwarded-for": "1.2.3.4", "sec-fetch-site": "same-origin",
      origin: "http://localhost:3000", "content-type": "multipart/form-data; boundary=x", accept: "*/*", "x-cluvex-studio-token": "forged",
    }), "TOKEN", O);
    expect(h.get("cookie")).toBe("NEXT_LOCALE=en");
    expect(h.get("x-cluvex-studio-token")).toBe("TOKEN");
    expect(h.get("origin")).toBe(O);
    expect(h.get("content-type")).toContain("multipart");
    for (const n of ["authorization", "x-forwarded-for", "sec-fetch-site"]) expect(h.get(n), n).toBeNull();
    expect(JSON.stringify([...h.entries()])).not.toContain("SECRET");
  });
  it("sends no cookie when there is no language cookie", () => {
    expect(forwardHeaders(new Headers({ cookie: "cluvex_session=SECRET" }), "T", O).get("cookie")).toBeNull();
  });
  it("points a redirect to the studio's own address back at Cluvex, drops what fetch already decoded, and keeps the cookies", () => {
    const up = new Headers({ location: `${O}/ai-video/studio/en`, "content-encoding": "gzip", "content-length": "9", "content-type": "text/html" });
    up.append("set-cookie", "NEXT_LOCALE=en; Path=/");
    const out = answerHeaders(up, O, "http://localhost:3000");
    expect(out.get("location")).toBe("http://localhost:3000/ai-video/studio/en");
    expect(out.get("content-encoding")).toBeNull();
    expect(out.get("content-length")).toBeNull();
    expect(out.get("content-type")).toBe("text/html");
    expect(out.getSetCookie()).toEqual(["NEXT_LOCALE=en; Path=/"]);
    const internal = answerHeaders(new Headers({ "x-middleware-rewrite": "http://localhost:3010/x", "x-middleware-next": "1", "x-nextjs-cache": "HIT", "content-type": "text/html" }), O, "http://localhost:3000");
    expect([...internal.keys()]).toEqual(["content-type"]); // Next refuses a route handler that returns x-middleware-rewrite
    expect(answerHeaders(new Headers({ location: "https://elsewhere.example.com/x" }), O, "http://localhost:3000").get("location")).toBe("https://elsewhere.example.com/x");
  });
});

describe("starting the studio by itself", () => {
  const now = 1_000_000_000;
  const alive = () => true;
  const dead = () => false;
  it("waits for a start that is under way, and says when it is stuck, crashed, or there was none", () => {
    expect(lockState(null, now, alive)).toBe("none");
    expect(lockState({ pid: 1, at: now - 10_000 }, now, alive)).toBe("starting");
    expect(lockState({ pid: 1, at: now - 20 * 60_000 }, now, alive)).toBe("stuck");
    expect(lockState({ pid: 1, at: now - 10_000 }, now, dead)).toBe("crashed");
    expect(lockState({ pid: 1, at: now - 20 * 60_000 }, now, dead)).toBe("none"); // an old lock of a process that is gone: start again
  });
});

import { studioTheme } from "../theme";

describe("the studio in Cluvex's colours", () => {
  it("turns an accent into the studio's colour variables, with text that can be read on it", () => {
    expect(studioTheme("#EC4899")).toEqual({ "--primary": "rgb(236, 72, 153)", "--primary-rgb": "236 72 153", "--primary-foreground": "#ffffff" });
    expect(studioTheme(" #fff ")?.["--primary-foreground"]).toBe("#0b1118");
    expect(studioTheme("rgb(213, 255, 71)")?.["--primary-rgb"]).toBe("213 255 71");
  });
  it("leaves the studio's own colours when the accent is not a colour it can read", () => {
    for (const bad of ["", "var(--x)", "pink", "#12", "url(x)"]) expect(studioTheme(bad), bad).toBeNull();
  });
});

import { hideProviderLinks } from "../forward";

describe("a reseller's studio pages", () => {
  it("hide every link to the provider settings, with the style at the end of <head>", () => {
    const out = hideProviderLinks("<html><head><title>x</title></head><body><a href=\"/ai-video/studio/en/settings\">Connect a provider</a></body></html>");
    expect(out).toContain('a[href*="/settings"]{display:none!important}');
    expect(out.indexOf("cluvex-hide-providers")).toBeLessThan(out.indexOf("</head>"));
    expect(out).toContain("<body>");
  });
  it("leave a page without a <head> as it is", () => {
    expect(hideProviderLinks("{\"json\":true}")).toBe("{\"json\":true}");
  });
});

describe("the page shown while the studio starts", () => {
  it("is only for a browser opening a page, and never shows the error code", () => {
    expect(wantsPage("GET", "text/html,application/xhtml+xml,*/*;q=0.8")).toBe(true);
    expect(wantsPage("GET", "application/json")).toBe(false);
    expect(wantsPage("GET", "*/*")).toBe(false);
    expect(wantsPage("POST", "text/html")).toBe(false);
    const html = startingPage();
    expect(html).toContain("Getting AI Video Creation ready");
    expect(html).toContain('http-equiv="refresh"');
    expect(html).not.toMatch(/ERR_STUDIO|"ok"|<script/i);
  });
});
