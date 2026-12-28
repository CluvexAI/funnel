// Search Console: the right property is found for a host (a domain property first, never an unverified one), rows are read safely, a reading is saved on the project
// and the best queries are added to the ranking log, and a missing permission, a refused or expired grant and an unknown site each say what to do. Fake answers only.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "seo-gsc-"));
process.env.SEO_GEO_PROJECTS_PATH = path.join(dir, "projects.json");
process.env.SEO_GEO_STORE_PATH = path.join(dir, "scans.json");

import { GSC_SCOPE, GscError, hasGscScope, matchSite, parseRows, parseSites, syncSearchConsole } from "../gsc";
import { createProject, getProject, rankRows } from "../projects";

const NOW = Date.parse("2026-12-19T10:00:00Z");
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });

describe("reading Google's answers", () => {
  it("lists readable properties and leaves out an unverified one", () => {
    const sites = parseSites({ siteEntry: [{ siteUrl: "sc-domain:a.in", permissionLevel: "siteOwner" }, { siteUrl: "https://b.in/", permissionLevel: "siteUnverifiedUser" }, { permissionLevel: "siteOwner" }] });
    expect(sites).toEqual([{ siteUrl: "sc-domain:a.in", permission: "siteOwner" }]);
    expect(parseSites(null)).toEqual([]);
  });

  it("matches a host to its property: domain property first, then https and http, with or without www", () => {
    const s = (...urls: string[]) => urls.map((siteUrl) => ({ siteUrl, permission: "siteOwner" }));
    expect(matchSite(s("https://a.in/", "sc-domain:a.in"), "www.A.in")?.siteUrl).toBe("sc-domain:a.in");
    expect(matchSite(s("https://www.a.in/"), "a.in")?.siteUrl).toBe("https://www.a.in/");
    expect(matchSite(s("http://a.in/"), "a.in")?.siteUrl).toBe("http://a.in/");
    expect(matchSite(s("https://other.in/"), "a.in")).toBeNull();
  });

  it("reads rows and leaves a missing number as zero", () => {
    expect(parseRows({ rows: [{ keys: ["bridal makeup"], clicks: 12, impressions: 300, ctr: 0.04, position: 7.456 }, { keys: ["x"] }, {}] })).toEqual([
      { key: "bridal makeup", clicks: 12, impressions: 300, ctr: 0.04, position: 7.5 }, { key: "x", clicks: 0, impressions: 0, ctr: 0, position: 0 },
    ]);
    expect(parseRows(undefined)).toEqual([]);
  });

  it("knows which permission is enough", () => {
    expect(hasGscScope([GSC_SCOPE])).toBe(true);
    expect(hasGscScope(["https://www.googleapis.com/auth/webmasters"])).toBe(true);
    expect(hasGscScope(["openid", "https://www.googleapis.com/auth/drive"])).toBe(false);
  });
});

function google(handlers: { sites?: unknown; status?: number; queries?: unknown[]; pages?: unknown[]; totals?: unknown }) {
  const calls: { url: string; auth: string; body: Record<string, unknown> | null }[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url), body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    calls.push({ url: u, auth: String((init?.headers as Record<string, string>).authorization), body });
    if (handlers.status && handlers.status !== 200) return json({}, handlers.status);
    if (u.endsWith("/sites")) return json(handlers.sites ?? { siteEntry: [] });
    const dims = body?.dimensions as string[] | undefined;
    if (!dims) return json({ rows: handlers.totals ?? [] });
    return json({ rows: dims[0] === "query" ? handlers.queries ?? [] : handlers.pages ?? [] });
  }) as typeof fetch;
  return { f, calls };
}
const q = (key: string, impressions: number, position: number, clicks = 1) => ({ keys: [key], clicks, impressions, ctr: clicks / impressions, position });

describe("syncing a project", () => {
  it("saves the reading, links the property and adds the best queries to the ranking log", async () => {
    const p = createProject({ url: "www.gsc-a.in" });
    if (!p.ok) throw new Error("setup");
    const g = google({ sites: { siteEntry: [{ siteUrl: "sc-domain:gsc-a.in", permissionLevel: "siteOwner" }] }, totals: [{ clicks: 120, impressions: 4000, ctr: 0.03, position: 14.2 }], queries: [q("bridal makeup pune", 900, 6.4, 50), q("rare query", 2, 3), q("far away query", 40, 140.2), q("how much", 60, 12.5)], pages: [{ keys: ["https://gsc-a.in/bridal"], clicks: 40, impressions: 800, ctr: 0.05, position: 6 }] });
    const out = await syncSearchConsole(p.value.id, "tok-123", [GSC_SCOPE], { fetcher: g.f, now: NOW });
    expect(out.siteUrl).toBe("sc-domain:gsc-a.in");
    expect(out.snap).toMatchObject({ date: "2026-12-19", days: 28, clicks: 120, impressions: 4000, position: 14.2 });
    expect(out.snap.queries[0]).toMatchObject({ key: "bridal makeup pune", clicks: 50 });
    expect(g.calls.every((c) => c.auth === "Bearer tok-123")).toBe(true);
    // The dates end two days back, because Search Console's newest data is that old.
    const body = g.calls.find((c) => c.body)!.body!;
    expect(body).toMatchObject({ startDate: "2026-11-19", endDate: "2026-12-17" });
    const saved = getProject(p.value.id)!;
    expect(saved.gsc).toMatchObject({ siteUrl: "sc-domain:gsc-a.in" });
    expect(saved.gsc!.snaps).toHaveLength(1);
    // "rare query" (2 impressions) is skipped; "far away query" is past page 10, so not in the top 100.
    expect(out.imported).toBe(3);
    const rows = rankRows(saved.ranks);
    expect(rows.find((r) => r.keyword === "bridal makeup pune")?.latest).toBe(6);
    expect(rows.find((r) => r.keyword === "far away query")?.latest).toBeNull();
    expect(rows.some((r) => r.keyword === "rare query")).toBe(false);
  });

  it("does not look the property up again once linked, and a same-day reading replaces the first", async () => {
    const p = createProject({ url: "gsc-b.in" });
    if (!p.ok) throw new Error("setup");
    const first = google({ sites: { siteEntry: [{ siteUrl: "https://gsc-b.in/", permissionLevel: "siteFullUser" }] }, totals: [{ clicks: 1, impressions: 10, ctr: 0.1, position: 5 }] });
    await syncSearchConsole(p.value.id, "t", [GSC_SCOPE], { fetcher: first.f, now: NOW, importRanks: false });
    const second = google({ totals: [{ clicks: 2, impressions: 20, ctr: 0.1, position: 4 }] });
    await syncSearchConsole(p.value.id, "t", [GSC_SCOPE], { fetcher: second.f, now: NOW + 3_600_000, importRanks: false });
    expect(second.calls.some((c) => c.url.endsWith("/sites"))).toBe(false);
    const g = getProject(p.value.id)!.gsc!;
    expect(g.snaps).toHaveLength(1);
    expect(g.snaps[0].clicks).toBe(2);
  });

  it("says what to do when the permission is missing, the site is not there, or Google refuses", async () => {
    const p = createProject({ url: "gsc-c.in" });
    if (!p.ok) throw new Error("setup");
    const noScope = await syncSearchConsole(p.value.id, "t", ["openid"], { fetcher: google({}).f }).catch((e: GscError) => e);
    expect(noScope).toMatchObject({ code: "scope", message: expect.stringMatching(/Reconnect Google/) });
    const noSite = await syncSearchConsole(p.value.id, "t", [GSC_SCOPE], { fetcher: google({ sites: { siteEntry: [{ siteUrl: "https://else.in/", permissionLevel: "siteOwner" }] } }).f }).catch((e: GscError) => e);
    expect(noSite).toMatchObject({ code: "no_site", message: expect.stringMatching(/gsc-c\.in is not a property/) });
    const refused = await syncSearchConsole(p.value.id, "t", [GSC_SCOPE], { fetcher: google({ status: 403 }).f }).catch((e: GscError) => e);
    expect(refused).toMatchObject({ code: "scope" });
    const expired = await syncSearchConsole(p.value.id, "t", [GSC_SCOPE], { fetcher: google({ status: 401 }).f }).catch((e: GscError) => e);
    expect(expired).toMatchObject({ code: "access" });
    expect(getProject(p.value.id)!.gsc).toBeUndefined();
    await expect(syncSearchConsole("prj_nope", "t", [GSC_SCOPE], {})).rejects.toThrow(/not found/);
  });
});
