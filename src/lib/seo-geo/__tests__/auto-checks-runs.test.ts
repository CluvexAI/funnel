// Automatic checks: off until switched on, run when due, never spend past the monthly cap (they pause with a reason), do nothing without a data account or
// without keywords / questions to check, and a failed check waits for its next interval. A fake fetcher answers; nothing touches the network.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "seo-auto-"));
process.env.SEO_GEO_PROJECTS_PATH = path.join(dir, "projects.json");
process.env.SEO_GEO_STORE_PATH = path.join(dir, "scans.json");
process.env.SEO_GEO_USAGE_PATH = path.join(dir, "usage.json");
process.env.SEO_GEO_PLAYBOOK_PATH = path.join(dir, "playbooks.json");

import { dueChecks, EVERY_MS, MAX_CHECKS_PER_TICK, runAutoChecks } from "../auto-checks";
import { addRank, cleanAuto, createProject, EMPTY_AUTO, getProject, updateAuto } from "../projects";
import { setData } from "../playbook/store";

const ENV = { DATAFORSEO_LOGIN: "login@example.com", DATAFORSEO_PASSWORD: "s3cret-pass" } as unknown as NodeJS.ProcessEnv;
const NOENV = {} as unknown as NodeJS.ProcessEnv;
const DAY = 86_400_000;
const T0 = Date.parse("2026-12-19T10:00:00Z");

let urls: string[] = [];
const answer = (result: unknown): Response => new Response(JSON.stringify({ status_code: 20000, tasks: [{ status_code: 20000, status_message: "Ok.", cost: 0.002, result: [result] }] }), { status: 200 });
const fetcher = ((url: string | URL | Request) => {
  const u = String(url); urls.push(u);
  if (u.includes("backlinks")) return Promise.resolve(answer({ rank: 100, backlinks: 50, referring_domains: 10 }));
  if (u.includes("organic")) return Promise.resolve(answer({ items: [{ type: "organic", domain: "auto-a.in", rank_group: 6, url: "https://auto-a.in/" }] }));
  return Promise.resolve(answer({ markdown: "Auto A is good.", sources: [] }));
}) as typeof fetch;

function project(host: string) {
  const p = createProject({ url: host });
  if (!p.ok) throw new Error("setup");
  return p.value;
}

describe("settings", () => {
  it("are all off by default, and a cap is kept between 1 and 500", () => {
    expect(cleanAuto(undefined)).toEqual(EMPTY_AUTO);
    expect(cleanAuto({ monthlyCap: 99999 }).monthlyCap).toBe(500);
    expect(cleanAuto({ monthlyCap: -4 }).monthlyCap).toBe(1);
    // Each check only allows its own intervals.
    expect(cleanAuto({ ranks: "monthly", backlinks: "daily", ai: "daily" })).toMatchObject({ ranks: "off", backlinks: "off", ai: "off" });
    expect(cleanAuto({ ranks: "weekly", backlinks: "monthly", ai: "weekly" })).toMatchObject({ ranks: "weekly", backlinks: "monthly", ai: "weekly" });
  });

  it("can be changed by the owner, but not the history", () => {
    const p = project("set-a.in");
    const r = updateAuto(p.id, { ranks: "weekly", monthlyCap: 12, last: { ranks: 5 }, spent: { month: "2026-12", credits: 0 }, note: "hacked" } as never);
    expect(r.ok).toBe(true);
    expect(getProject(p.id)!.auto).toMatchObject({ ranks: "weekly", monthlyCap: 12, last: {}, note: "" });
    expect(updateAuto("prj_nope", {}).ok).toBe(false);
  });
});

describe("what is due", () => {
  it("is nothing when off, everything when never run, and only what has waited long enough", () => {
    expect(dueChecks(EMPTY_AUTO, T0)).toEqual([]);
    const on = cleanAuto({ ranks: "daily", backlinks: "monthly", ai: "weekly" });
    expect(dueChecks(on, T0).sort()).toEqual(["ai", "backlinks", "ranks"]);
    const ran = { ...on, last: { ranks: T0 - 2 * 3_600_000, ai: T0 - 8 * DAY, backlinks: T0 - 10 * DAY } };
    expect(dueChecks(ran, T0)).toEqual(["ai"]);
    expect(EVERY_MS.weekly).toBe(7 * DAY);
  });
});

describe("running", () => {
  it("does nothing, and asks nothing, without a data account", async () => {
    const p = project("auto-n.in");
    updateAuto(p.id, { backlinks: "monthly" });
    urls = [];
    expect(await runAutoChecks(T0, NOENV, undefined, fetcher)).toEqual({ ran: 0, paused: 0, failed: 0, skipped: 0 });
    expect(urls).toHaveLength(0);
  });

  it("runs what is due, records it and the credits used, and does not repeat it before its interval", async () => {
    const p = project("auto-a.in");
    addRank(p.id, { keyword: "auto a keyword", position: 20 });
    setData("auto-a.in", "prompts", [{ id: "pr_autoaq1xx", q: "who is the best auto a in town?", tag: "discovery" }]);
    updateAuto(p.id, { ranks: "daily", backlinks: "monthly", ai: "weekly", monthlyCap: 50 });
    urls = [];
    const first = await runAutoChecks(T0, ENV, [getProject(p.id)!], fetcher);
    expect(first).toMatchObject({ ran: 3, failed: 0, paused: 0 });
    const a = getProject(p.id)!.auto!;
    expect(a.last).toEqual({ ranks: T0, backlinks: T0, ai: T0 });
    expect(a.spent).toEqual({ month: "2026-12", credits: 1 + 3 + 3 });
    expect(getProject(p.id)!.backlinks).toHaveLength(1);
    expect(getProject(p.id)!.ranks.at(-1)).toMatchObject({ keyword: "auto a keyword", position: 6 });
    urls = [];
    expect((await runAutoChecks(T0 + 3_600_000, ENV, [getProject(p.id)!], fetcher)).ran).toBe(0);
    expect(urls).toHaveLength(0);
    // A day later only the daily check is due again.
    expect((await runAutoChecks(T0 + DAY, ENV, [getProject(p.id)!], fetcher)).ran).toBe(1);
  });

  it("pauses with a reason, and spends nothing, when a check would go over the monthly cap", async () => {
    const p = project("auto-b.in");
    addRank(p.id, { keyword: "kw one", position: 3 });
    addRank(p.id, { keyword: "kw two", position: 4 });
    updateAuto(p.id, { backlinks: "monthly", ranks: "daily", monthlyCap: 4 });
    urls = [];
    const rep = await runAutoChecks(T0, ENV, [getProject(p.id)!], fetcher);
    // ranks cost 2 (two keywords) and run; backlinks cost 3 and would make 5 > 4.
    expect(rep).toMatchObject({ ran: 1, paused: 1 });
    const a = getProject(p.id)!.auto!;
    expect(a.spent.credits).toBe(2);
    expect(a.note).toMatch(/Paused for this month.*limit of 4 credits \(2 used\)/);
    expect(urls.some((u) => u.includes("backlinks"))).toBe(false);
    // Raising the cap clears the pause.
    updateAuto(p.id, { monthlyCap: 20 });
    expect(getProject(p.id)!.auto!.note).toBe("");
  });

  it("counts the cap per calendar month", async () => {
    const p = project("auto-c.in");
    updateAuto(p.id, { backlinks: "monthly", monthlyCap: 3 });
    await runAutoChecks(T0, ENV, [getProject(p.id)!], fetcher);
    expect(getProject(p.id)!.auto!.spent).toEqual({ month: "2026-12", credits: 3 });
    const later = T0 + 40 * DAY; // late January: due again, a new month
    expect((await runAutoChecks(later, ENV, [getProject(p.id)!], fetcher)).ran).toBe(1);
    expect(getProject(p.id)!.auto!.spent).toEqual({ month: "2027-01", credits: 3 });
  });

  it("skips a check with nothing to check, and waits out the interval after a failure", async () => {
    const p = project("auto-d.in");
    updateAuto(p.id, { ranks: "daily", ai: "weekly", backlinks: "monthly" });
    const refused = (() => Promise.resolve(new Response("{}", { status: 403 }))) as typeof fetch;
    const rep = await runAutoChecks(T0, ENV, [getProject(p.id)!], refused);
    // No keywords and no questions: both skipped. Backlinks failed (refused).
    expect(rep).toMatchObject({ ran: 0, failed: 1, skipped: 2 });
    const a = getProject(p.id)!.auto!;
    expect(a.last.backlinks).toBe(T0);
    expect(a.note).toMatch(/backlink check did not work/);
    expect(a.spent.credits).toBe(0);
    urls = [];
    await runAutoChecks(T0 + DAY, ENV, [getProject(p.id)!], fetcher);
    expect(urls.some((u) => u.includes("backlinks"))).toBe(false);
  });

  it("runs at most a few checks in one tick", async () => {
    const hosts = ["auto-e1.in", "auto-e2.in", "auto-e3.in"].map(project);
    for (const h of hosts) updateAuto(h.id, { backlinks: "monthly" });
    const rep = await runAutoChecks(T0, ENV, hosts.map((h) => getProject(h.id)!), fetcher);
    expect(rep.ran + rep.skipped).toBe(3);
    expect(rep.ran).toBeLessThanOrEqual(MAX_CHECKS_PER_TICK);
  });
});
