// Work that goes on with nobody watching: the Search Console timetable (reads with the grant of whoever connected, free, never spends credits, explains a dead grant),
// the crawler fetching several pages at once (same result as one at a time, never more than the limit at once), and the scheduler's bookkeeping. Fakes only: no network.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "seo-bg-"));
process.env.SEO_GEO_PROJECTS_PATH = path.join(dir, "projects.json");
process.env.SEO_GEO_STORE_PATH = path.join(dir, "scans.json");
process.env.SEO_GEO_USAGE_PATH = path.join(dir, "usage.json");
process.env.SEO_GEO_PLAYBOOK_PATH = path.join(dir, "playbooks.json");
process.env.SEO_GEO_CRAWLS_PATH = path.join(dir, "crawls.json");

import type { GoogleTokenRecord } from "@/lib/google/store";
import { gscDue, runGscAuto, type GscDeps } from "../auto-checks";
import { CONCURRENCY, crawlWorkspaces, hasRunningCrawl, readCrawl, startCrawl, stepCrawl, type Getter } from "../crawl";
import { GSC_SCOPE } from "../gsc";
import { cleanAuto, createProject, getProject, saveGsc, updateAuto } from "../projects";
import { pumpCrawls, startSeoScheduler } from "../scheduler";

const DAY = 86_400_000;
const T0 = Date.parse("2026-12-19T10:00:00Z");

function project(host: string) {
  const p = createProject({ url: host });
  if (!p.ok) throw new Error("setup");
  return p.value;
}
const grant = (scopes: string[]) => ({ userId: "u_1", scopes }) as unknown as GoogleTokenRecord;
interface Calls { sync: { id: string; userId?: string }[] }
function deps(over: Partial<GscDeps> = {}): GscDeps & { calls: Calls } {
  const calls: Calls = { sync: [] };
  return {
    calls,
    enabled: () => true,
    record: () => grant([GSC_SCOPE]),
    token: async () => "tok",
    sync: (async (id: string, _t: string, _s: readonly string[], o?: { userId?: string }) => { calls.sync.push({ id, userId: o?.userId }); return { siteUrl: "sc-domain:x", snap: {} as never, imported: 0 }; }) as unknown as GscDeps["sync"],
    ...over,
  };
}
function linked(host: string, every: "daily" | "weekly" = "daily", userId: string | null = "u_1") {
  const p = project(host);
  updateAuto(p.id, { gsc: every });
  if (userId) saveGsc(p.id, "sc-domain:" + host, undefined, userId);
  return p.id;
}

describe("the Search Console timetable", () => {
  it("is off by default and only allows off, daily or weekly", () => {
    expect(cleanAuto(undefined).gsc).toBe("off");
    expect(cleanAuto({ gsc: "monthly" }).gsc).toBe("off");
    expect(cleanAuto({ gsc: "weekly" }).gsc).toBe("weekly");
    expect(gscDue(project("gsc-off.in"), T0)).toBe(false);
  });

  it("reads with the grant of whoever connected, uses no credits, and is not due again before its interval", async () => {
    const id = linked("gsc-ok.in");
    const d = deps();
    const rep = await runGscAuto(T0, [getProject(id)!], d);
    expect(rep).toMatchObject({ ran: 1, failed: 0, paused: 0 });
    expect(d.calls.sync).toEqual([{ id, userId: "u_1" }]);
    const after = getProject(id)!;
    expect(after.auto?.last.gsc).toBe(T0);
    expect(after.auto?.spent.credits ?? 0).toBe(0);
    // An hour later: not due. A day later: due again.
    expect((await runGscAuto(T0 + 3_600_000, [after], d)).ran).toBe(0);
    expect(gscDue(after, T0 + DAY)).toBe(true);
  });

  it("does nothing when Google is not set up on this server", async () => {
    const id = linked("gsc-nooauth.in");
    const d = deps({ enabled: () => false });
    expect(await runGscAuto(T0, [getProject(id)!], d)).toEqual({ ran: 0, paused: 0, failed: 0, skipped: 0 });
    expect(d.calls.sync).toEqual([]);
  });

  it("says what to do when it was never read by hand, and waits for the next interval", async () => {
    const id = linked("gsc-nouser.in", "daily", null);
    const d = deps();
    expect((await runGscAuto(T0, [getProject(id)!], d)).skipped).toBe(1);
    expect(getProject(id)!.auto?.note).toMatch(/once/i);
    expect(d.calls.sync).toEqual([]);
    expect(gscDue(getProject(id)!, T0 + 3_600_000)).toBe(false);
  });

  it("pauses with a reason when the grant is gone, lacks Search Console, or has expired", async () => {
    const a = linked("gsc-gone.in"), b = linked("gsc-scope.in"), c = linked("gsc-expired.in");
    expect((await runGscAuto(T0, [getProject(a)!], deps({ record: () => null }))).paused).toBe(1);
    expect(getProject(a)!.auto?.note).toMatch(/not connected/i);
    expect((await runGscAuto(T0, [getProject(b)!], deps({ record: () => grant(["openid"]) }))).paused).toBe(1);
    expect(getProject(b)!.auto?.note).toMatch(/not connected/i);
    expect((await runGscAuto(T0, [getProject(c)!], deps({ token: async () => null }))).paused).toBe(1);
    expect(getProject(c)!.auto?.note).toMatch(/expired/i);
  });

  it("counts a failed reading, explains it, and does not hammer Google", async () => {
    const id = linked("gsc-fail.in");
    const d = deps({ sync: (async () => { throw new Error("boom"); }) as unknown as GscDeps["sync"] });
    expect((await runGscAuto(T0, [getProject(id)!], d)).failed).toBe(1);
    expect(getProject(id)!.auto?.note).toMatch(/did not work/i);
    expect(gscDue(getProject(id)!, T0 + 60_000)).toBe(false);
  });

  it("keeps who connected when the same property is read again, and does not invent one", () => {
    const p = project("gsc-keep.in");
    saveGsc(p.id, "sc-domain:gsc-keep.in", undefined, "u_9");
    saveGsc(p.id, "sc-domain:gsc-keep.in");
    expect(getProject(p.id)!.gsc?.userId).toBe("u_9");
    const q = project("gsc-none.in");
    saveGsc(q.id, "sc-domain:gsc-none.in");
    expect(getProject(q.id)!.gsc?.userId).toBeUndefined();
  });
});

const PAGE = (links: string[]) => `<!doctype html><html><head><title>Page about soap and candles for gifts</title><meta name="description" content="Soap."></head><body><h1>Soap</h1>${links.map((l) => `<a href="${l}">x</a>`).join("")}<p>${Array.from({ length: 200 }, (_, i) => `w${i}`).join(" ")}</p></body></html>`;
const N = 24;
const paths = Array.from({ length: N }, (_, i) => `/p${i}`);

function flight(): Getter & { max: number; calls: number } {
  let now = 0;
  const g = (async (url: string) => {
    const u = new URL(url);
    g.calls++; now++; g.max = Math.max(g.max, now);
    await new Promise((r) => setTimeout(r, 5));
    now--;
    if (u.pathname === "/sitemap.xml") return { status: 404, contentType: "text/html", body: "", finalUrl: url, ms: 1, redirects: 0 };
    if (u.pathname === "/") return { status: 200, contentType: "text/html", body: PAGE(paths), finalUrl: url, ms: 1, redirects: 0 };
    return { status: 200, contentType: "text/html", body: PAGE(["/"]), finalUrl: url, ms: 1, redirects: 0 };
  }) as Getter & { max: number; calls: number };
  g.max = 0; g.calls = 0;
  return g;
}

describe("the crawler fetching several pages at once", () => {
  it("never has more than the limit in flight, and really does use several", async () => {
    const s = startCrawl("https://conc-a.test/", 30);
    if (!s.ok) throw new Error("setup");
    const get = flight();
    for (let i = 0; i < 20 && readCrawl(s.crawl.id)!.status === "running"; i++) await stepCrawl(s.crawl.id, { get, pauseMs: 0, maxFetches: 40 });
    expect(get.max).toBeGreaterThan(1);
    expect(get.max).toBeLessThanOrEqual(CONCURRENCY);
    expect(readCrawl(s.crawl.id)).toMatchObject({ status: "done" });
    expect(readCrawl(s.crawl.id)!.pages).toHaveLength(N + 1);
  });

  it("reads the same pages, in the same order, as one at a time", async () => {
    const run = async (host: string, concurrency: number) => {
      const s = startCrawl(`https://${host}/`, 30);
      if (!s.ok) throw new Error("setup");
      const get = flight();
      for (let i = 0; i < 40 && readCrawl(s.crawl.id)!.status === "running"; i++) await stepCrawl(s.crawl.id, { get, pauseMs: 0, maxFetches: 40, concurrency });
      return readCrawl(s.crawl.id)!.pages.map((p) => new URL(p.url).pathname);
    };
    const one = await run("conc-one.test", 1), many = await run("conc-many.test", 5);
    expect(many).toEqual(one);
    expect(many[0]).toBe("/");
  });

  it("stops exactly at the page cap even when a round would go past it", async () => {
    const s = startCrawl("https://conc-cap.test/", 10);
    if (!s.ok) throw new Error("setup");
    for (let i = 0; i < 10 && readCrawl(s.crawl.id)!.status === "running"; i++) await stepCrawl(s.crawl.id, { get: flight(), pauseMs: 0, maxFetches: 40, concurrency: 8 });
    expect(readCrawl(s.crawl.id)!.pages).toHaveLength(10);
  });

  it("treats a fetch that throws as an unreachable page and goes on", async () => {
    const s = startCrawl("https://conc-throw.test/", 10);
    if (!s.ok) throw new Error("setup");
    const base = flight();
    const get = (async (url: string) => { if (new URL(url).pathname === "/p3") throw new Error("socket hang up"); return base(url); }) as Getter;
    for (let i = 0; i < 10 && readCrawl(s.crawl.id)!.status === "running"; i++) await stepCrawl(s.crawl.id, { get, pauseMs: 0, maxFetches: 40 });
    const pages = readCrawl(s.crawl.id)!.pages;
    expect(pages.find((p) => p.url.endsWith("/p3"))?.status).toBe(0);
    expect(pages.length).toBeGreaterThan(5);
  });
});

describe("the scheduler's bookkeeping", () => {
  it("remembers the workspace of a started crawl so the fast pump can find it", () => {
    const s = startCrawl("https://pump-a.test/", 10);
    expect(s.ok).toBe(true);
    expect(crawlWorkspaces().has(null)).toBe(true);
    expect(hasRunningCrawl()).toBe(true);
  });

  it("drops a workspace from the pump once none of its crawls is running", async () => {
    const ws = crawlWorkspaces();
    ws.add(null);
    // Finish every crawl in the store by failing them out, so none is left running.
    const fail: Getter = async () => null;
    for (let i = 0; i < 30 && hasRunningCrawl(); i++) {
      const { listCrawls } = await import("../crawl");
      for (const c of listCrawls().filter((x) => x.status === "running")) await stepCrawl(c.id, { get: fail, pauseMs: 0 });
    }
    expect(hasRunningCrawl()).toBe(false);
    await pumpCrawls(T0);
    expect(ws.has(null)).toBe(false);
  });

  it("does not start any timer under test", () => {
    const g = globalThis as unknown as Record<symbol, { checks?: unknown } | undefined>;
    startSeoScheduler();
    expect(g[Symbol.for("cluvex.seoScheduler")]?.checks).toBeUndefined();
  });
});

describe("Google permissions for Search Console", () => {
  it("asks for the read-only Search Console permission, but does not require it of connections made before", async () => {
    const { GOOGLE_SCOPES, REQUIRED_SCOPES } = await import("@/lib/google/config");
    expect(GOOGLE_SCOPES).toContain(GSC_SCOPE);
    expect(GSC_SCOPE.endsWith("webmasters.readonly")).toBe(true);
    expect(REQUIRED_SCOPES).not.toContain(GSC_SCOPE);
    // Nothing broader than read-only was added.
    expect(GOOGLE_SCOPES.filter((s) => s.includes("webmasters"))).toEqual([GSC_SCOPE]);
  });
});
