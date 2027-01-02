import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

async function fresh() {
  const dir = mkdtempSync(join(tmpdir(), "wv-"));
  process.env.WEBSITE_VIEWS_STORE_PATH = join(dir, "views.json");
  vi.resetModules();
  return { views: await import("../views"), store: await import("../store"), seo: await import("../seo") };
}

describe("page views and site switches", () => {
  let t: Awaited<ReturnType<typeof fresh>>;
  beforeEach(async () => { t = await fresh(); });

  it("counts per day in India time, fills quiet days with 0 and drops old days", () => {
    const now = Date.parse("2027-01-01T20:00:00Z"); // already 2 January in India
    expect(t.views.dayOf(now)).toBe("2027-01-02");
    t.views.countView("s1", now - 100 * 86_400_000);
    t.views.countView("s1", now);
    t.views.countView("s1", now);
    expect(t.views.viewsFor("s1", 2, now)).toEqual([{ day: "2027-01-02", views: 2 }, { day: "2027-01-01", views: 0 }]);
    expect(t.views.viewsFor("s1", 200, now).reduce((n, v) => n + v.views, 0)).toBe(2);
    t.views.removeViews("s1");
    expect(t.views.viewsFor("s1", 1, now)[0].views).toBe(0);
  });

  it("limits how fast one visitor can add to a count", () => {
    const allowed = Array.from({ length: 30 }, () => t.views.allowView("ip|site", 1000)).filter(Boolean).length;
    expect(allowed).toBe(20);
    expect(t.views.allowView("ip|site", 62_000)).toBe(true);
  });

  it("has both switches on until turned off, and leaves the sitemap out of robots.txt", () => {
    expect(t.store.settingsOf({})).toEqual({ sitemap: true, pageViews: true });
    expect(t.store.settingsOf({ settings: { sitemap: false } })).toEqual({ sitemap: false, pageViews: true });
    expect(t.seo.robotsTxt(undefined, { origin: "https://a.in", prefix: "" }, false)).not.toContain("Sitemap:");
  });
});
