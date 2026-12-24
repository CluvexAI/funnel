import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SECRET = "s".repeat(40);
let lp: typeof import("../live-preview");
beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv("CODING_RUNNER_URL", "http://127.0.0.1:3002");
  vi.stubEnv("CODING_RUNNER_TOKEN", "t".repeat(20));
  vi.stubEnv("CODING_RUNNER_SECRET", SECRET);
  lp = await import("../live-preview");
});
afterEach(() => vi.unstubAllEnvs());

describe("preview origin", () => {
  it("accepts a plain origin and refuses anything else", () => {
    expect(lp.previewOrigin({ AI_CODING_PREVIEW_ORIGIN: "https://preview.example.com/" } as never)).toEqual({ origin: "https://preview.example.com", host: "preview.example.com" });
    expect(lp.previewOrigin({ AI_CODING_PREVIEW_ORIGIN: "http://preview.localhost:3000" } as never)?.host).toBe("preview.localhost:3000");
    for (const bad of ["", "ftp://x.com", "https://x.com/path", "https://x.com?q=1", "https://user:pw@x.com", "not a url"]) expect(lp.previewOrigin({ AI_CODING_PREVIEW_ORIGIN: bad } as never)).toBeNull();
  });
});

describe("preview links", () => {
  it("verify for the project they were made for, and expire", () => {
    const t = lp.signPreview({ ws: "rs-1", projectId: "p_abc123abc123" }, 1_000)!;
    expect(lp.verifyPreview(t, 2_000)).toMatchObject({ ws: "rs-1", projectId: "p_abc123abc123" });
    expect(lp.verifyPreview(t, 1_000 + lp.LINK_TTL_MS + 1)).toBeNull();
  });
  it("refuse a changed body, a changed signature and junk", () => {
    const t = lp.signPreview({ ws: "rs-1", projectId: "p_abc123abc123" })!;
    const [body, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ ws: "rs-2", projectId: "p_abc123abc123", exp: Date.now() + 1000 })).toString("base64url");
    expect(lp.verifyPreview(`${forged}.${sig}`)).toBeNull();
    expect(lp.verifyPreview(`${body}.${sig.slice(0, -2)}AA`)).toBeNull();
    for (const junk of ["", "x", "a.b.c", "a".repeat(500)]) expect(lp.verifyPreview(junk)).toBeNull();
  });
  it("do not verify under another secret, and are not made without a runner secret", async () => {
    const t = lp.signPreview({ ws: "rs-1", projectId: "p1" })!;
    vi.resetModules(); vi.stubEnv("CODING_RUNNER_SECRET", "z".repeat(40));
    expect((await import("../live-preview")).verifyPreview(t)).toBeNull();
    vi.resetModules(); vi.stubEnv("CODING_RUNNER_SECRET", "");
    expect((await import("../live-preview")).signPreview({ ws: "a", projectId: "b" })).toBeNull();
  });
  it("refuse odd ids when signing", () => {
    expect(lp.signPreview({ ws: "../x", projectId: "p1" })).toBeNull();
    expect(lp.signPreview({ ws: "a", projectId: "a/b" })).toBeNull();
  });
});

describe("what a preview serves", () => {
  it("maps URL parts to project files, folders to index.html, and refuses traversal and hidden files", () => {
    expect(lp.previewFile(undefined)).toBe("index.html");
    expect(lp.previewFile(["css", "site.css"])).toBe("css/site.css");
    expect(lp.previewFile(["about"])).toBe("about/index.html");
    for (const bad of [["..", "x.html"], [".env"], [".git", "config"], ["a", "..", "b.js"], ["a\\b.js"], ["x".repeat(130)]]) expect(lp.previewFile(bad)).toBeNull();
  });
  it("serves text, images, fonts and media, and nothing executable", () => {
    expect(lp.typeFor("index.html")).toMatch(/^text\/html/);
    expect(lp.typeFor("app.js")).toMatch(/javascript/);
    expect(lp.typeFor("img/logo.png")).toBe("image/png");
    expect(lp.typeFor("font.woff2")).toBe("font/woff2");
    expect(lp.isBinary("logo.PNG")).toBe(true);
    expect(lp.isBinary("index.html")).toBe(false);
    for (const bad of ["run.exe", "setup.msi", "x.php", "noext", "a.sh", "a.bat"]) expect(lp.typeFor(bad)).toBeNull();
  });
  it("has a policy that blocks framing and plugins and allows only same-origin or https loads", () => {
    expect(lp.LIVE_CSP).toMatch(/frame-ancestors 'none'/);
    expect(lp.LIVE_CSP).toMatch(/default-src 'none'/);
    expect(lp.LIVE_CSP).not.toMatch(/http:(?!s)/);
  });
});
