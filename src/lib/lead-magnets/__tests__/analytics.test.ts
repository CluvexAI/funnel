// Lead Magnet page traffic: counts per day, "live now", the 14-day trend, and what a bad name or a full store does. No network.
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let dir = "";
const DAY = 86_400_000;
const T = Date.UTC(2026, 11, 1, 12, 0, 0); // 2026-12-01 12:00 UTC

async function load() {
  vi.resetModules();
  return import("../analytics");
}

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "lm-analytics-"));
  process.env.LEAD_MAGNET_ANALYTICS_STORE_PATH = path.join(dir, "store.json");
});
afterEach(() => {
  delete process.env.LEAD_MAGNET_ANALYTICS_STORE_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("Lead Magnet page views", () => {
  it("starts empty", async () => {
    const a = await load();
    expect(a.summary(T)).toEqual([]);
  });

  it("counts views for today, 7 and 30 days, total and live", async () => {
    const a = await load();
    expect(a.recordView("free-guide", T - 10 * DAY)).toBe(true);
    expect(a.recordView("free-guide", T - 2 * DAY)).toBe(true);
    expect(a.recordView("free-guide", T - 60_000)).toBe(true);
    expect(a.recordView("free-guide", T)).toBe(true);
    const [p] = a.summary(T);
    expect(p).toMatchObject({ slug: "free-guide", views: 4, today: 2, last7: 3, last30: 4, live: 2, lastViewAt: T });
    expect(p.daily).toHaveLength(14);
    expect(p.daily[13]).toBe(2); // today is the last point
    expect(p.daily[11]).toBe(1); // two days ago
  });

  it("stops counting a visit as live after five minutes", async () => {
    const a = await load();
    a.recordView("p", T);
    expect(a.summary(T + 4 * 60_000)[0].live).toBe(1);
    expect(a.summary(T + 6 * 60_000)[0].live).toBe(0);
  });

  it("keeps each page's numbers apart and lists the most recently visited first", async () => {
    const a = await load();
    a.recordView("older", T - 1000);
    a.recordView("newer", T);
    expect(a.summary(T).map((p) => p.slug)).toEqual(["newer", "older"]);
  });

  it("drops days older than the keep window", async () => {
    const a = await load();
    a.recordView("p", T - (a.KEEP_DAYS + 5) * DAY);
    a.recordView("p", T);
    const [p] = a.summary(T);
    expect(p.views).toBe(2); // the total is kept
    expect(p.last30).toBe(1);
  });

  it("refuses names that aren't page names", async () => {
    const a = await load();
    for (const bad of ["", "../etc", "a b", "__proto__", "x".repeat(81), "-start", "a/b"]) expect(a.recordView(bad, T), bad).toBe(false);
    expect(a.summary(T)).toEqual([]);
  });

  it("survives a damaged store file", async () => {
    const { writeFileSync } = await import("node:fs");
    writeFileSync(process.env.LEAD_MAGNET_ANALYTICS_STORE_PATH!, JSON.stringify({ version: 1, pages: { good: { views: 3, days: { "2026-12-01": 3, bad: 9, "2026-11-30": -4 }, recent: ["x", T], lastViewAt: "no" }, "../bad": { views: 1 } } }));
    const a = await load();
    const rows = a.summary(T);
    expect(rows.map((r) => r.slug)).toEqual(["good"]);
    expect(rows[0]).toMatchObject({ views: 3, today: 3, last7: 3, live: 1, lastViewAt: 0 });
  });
});
