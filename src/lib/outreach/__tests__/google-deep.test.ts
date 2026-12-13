// The deep Google search runs on the server as one job: every page of a query, then its variants, merged by profile link, with progress, a stop,
// a daily count of queries (not pages), and the people left out listed with what their text did not show. No network.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-gd-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");
process.env.OUTREACH_STORE_PATH_RS_3 = path.join(dir, "o3.json");
process.env.OUTREACH_STORE_PATH_RS_4 = path.join(dir, "o4.json");
process.env.OUTREACH_GOOGLE_SEARCHES_PER_DAY = "50";

const S = await import("../search");
const P = await import("../serp-provider");
const D = await import("../google-deep");
const { runInWorkspace } = await import("@/lib/workspace-context");

const f = (p: Partial<import("../search").Filters>) => ({ ...S.emptyFilters(), ...p });
const meter: Parameters<typeof D.deepStart>[1] = async (fn) => { try { return { ok: true, value: await fn() }; } catch (e) { return { ok: false, status: 502, error: e instanceof Error ? e.message : "x" }; } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Each query gives two pages of two people; every person's slug is made from the query and page, except one fixed person every query repeats. */
const serp = (log: string[]) => async (q: string, page: number) => {
  log.push(`${q}|${page}`);
  if (page >= 2) return { ok: true as const, provider: "brightdata", items: [] };
  const tag = Buffer.from(q).toString("hex").slice(-10);
  const items = [
    { title: "Same Person - Developer | LinkedIn", snippet: "Kolkata, West Bengal, India · Developer", url: "https://www.linkedin.com/in/same-person" },
    { title: `Dev ${tag}${page} - Developer | LinkedIn`, snippet: "Kolkata, West Bengal, India · Developer", url: `https://www.linkedin.com/in/dev-${tag}-${page}` },
    { title: `Far ${tag}${page} - Developer | LinkedIn`, snippet: "Austin, Texas, United States · Developer", url: `https://www.linkedin.com/in/far-${tag}-${page}` },
  ];
  return { ok: true as const, provider: "brightdata", items };
};
const deps = (log: string[]) => ({
  configured: () => true, provider: () => "brightdata", fetchSerp: serp(log),
  captureToDatabase: async () => ({ ok: true }) as never,
  byUrls: async (urls: string[]) => urls.map((url) => ({ id: url, url })) as never,
});
const input = { filters: f({ jobTitles: ["Developer"], locations: ["Kolkata"] }), text: "", useAi: false };
async function finish(id: string) { for (let i = 0; i < 400; i++) { const s = D.deepStatus(id); if (s && s.status !== "running") return s; await sleep(15); } throw new Error("the search did not end"); }

describe("the deep Google search job", () => {
  it("reads every page of every variant, merges people by profile link, lists who was left out, and counts queries, not pages", async () => {
    await runInWorkspace("rs_3", async () => {
      const log: string[] = [];
      const before = P.googleUsage().used;
      const start = D.deepStart(input, meter, deps(log));
      expect(start.status).toBe("running");
      const end = await finish(start.id);
      expect(end.status).toBe("done");
      expect(end.exhausted).toBe(true);
      expect(end.variants).toBeGreaterThan(1);
      expect(end.pages).toBeGreaterThan(end.variants); // more than one page was read
      const slugs = end.rows.map((r) => r.url);
      expect(new Set(slugs).size).toBe(slugs.length); // the person every query repeats is there once
      expect(slugs).toContain("https://www.linkedin.com/in/same-person");
      expect(end.people).toBe(end.rows.length);
      expect(end.left).toBeGreaterThan(0);
      expect(end.leftOut[0]).toMatchObject({ missing: ["location"] });
      expect(end.leftOut[0].url).toMatch(/linkedin\.com\/in\/far-/);
      // One count per query (a variant's first page), not one per page.
      const queries = new Set(log.map((x) => x.split("|")[0])).size;
      expect(P.googleUsage().used - before).toBe(queries);
      expect(log.length).toBeGreaterThan(queries);
    });
  });

  it("is only visible to the workspace that started it, and a second start while one runs returns the running one", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => { release = r; });
    const id = await runInWorkspace("rs_3", async () => {
      const slow = { ...deps([]), fetchSerp: async () => { await gate; return { ok: true as const, provider: "brightdata", items: [] }; } };
      const a = D.deepStart(input, meter, slow);
      expect(D.deepStart(input, meter, slow).id).toBe(a.id);
      return a.id;
    });
    expect(runInWorkspace("rs_4", () => D.deepStatus(id))).toBeNull();
    release();
    await runInWorkspace("rs_3", () => finish(id));
  });

  it("stops when asked and keeps what it found", async () => {
    await runInWorkspace("rs_3", async () => {
      const log: string[] = [];
      let n = 0;
      const stopper = { ...deps(log), fetchSerp: async (q: string, page: number) => { if (++n === 2) D.deepStop(id); return serp(log)(q, page); } };
      const id = D.deepStart({ ...input, filters: f({ jobTitles: ["Designer"], locations: ["Kolkata"] }) }, meter, stopper).id;
      const end = await finish(id);
      expect(end.status).toBe("stopped");
      expect(end.pages).toBeGreaterThanOrEqual(1);
      expect(end.rows.length).toBeGreaterThan(0);
      expect(end.exhausted).toBe(false);
    });
  });

  it("says why it stopped when Google is not set up, and never reports an unknown id", async () => {
    await runInWorkspace("rs_3", async () => {
      const end = await finish(D.deepStart(input, meter, { ...deps([]), configured: () => false, browserOn: () => false }).id);
      expect(end.pages).toBe(0);
      expect(end.stop).toMatch(/isn't set up/);
      expect(D.deepStatus("nope")).toBeNull();
      expect(D.deepStop("nope")).toBe(false);
    });
  });
});
