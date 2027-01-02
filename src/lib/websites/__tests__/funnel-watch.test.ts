// Per-lead video watching: what counts as watched, which videos may be tracked, and that watching ends up on the right lead.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanRanges, mergeParts, partsOf, percentOf, rangeTracker } from "../funnels/watch";

vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => undefined }));
vi.mock("@/lib/tracking/dispatch", async (original) => ({ ...(await original<typeof import("@/lib/tracking/dispatch")>()), dispatchEvent: async () => undefined }));

describe("what counts as watched", () => {
  it("counts played parts once, and nothing for a skip or a replay", () => {
    expect(percentOf(partsOf([[0, 60]], 120))).toBe(50);
    expect(percentOf(partsOf([[0, 60], [0, 60], [10, 30]], 120))).toBe(50);
    expect(percentOf(partsOf([[0, 12], [108, 120]], 120))).toBe(20);
    // Reports for a long video, each shorter than one part, still add up to the whole of it.
    const tens = Array.from({ length: 360 }, (_, i): [number, number] => [i * 10, i * 10 + 10]);
    expect(tens.reduce((all, r) => mergeParts(all, partsOf([r], 3600)), "")).toBe("1".repeat(100));
  });

  it("drops ranges that are not inside the video", () => {
    expect(cleanRanges([[0, 5], [5, 5], [8, 3], [-1, 2], [0, 500], ["0", "9"], [Number.NaN, 4], null], 100)).toEqual([[0, 5]]);
    expect(cleanRanges("all of it", 100)).toEqual([]);
    expect(cleanRanges([[0, 5]], 0)).toEqual([]);
  });

  it("does not fill the gap when the viewer jumps ahead", () => {
    const t = rangeTracker();
    for (const at of [0, 0.5, 1, 1.5]) t.tick(at);
    t.cut(); // seeking
    for (const at of [90, 90.5, 91]) t.tick(at);
    expect(t.take()).toEqual([[0, 1.5], [90, 91]]);
    t.tick(91.5);
    t.tick(40); // a jump the player did not announce
    expect(t.take()).toEqual([[91, 91.5]]);
  });
});

const dir = mkdtempSync(join(tmpdir(), "watch-"));
const STORES = ["AUTH_STORE_PATH", "ADMIN_ACCESS_PATH", "SLUG_REGISTRY_PATH", "WEBSITES_STORE_PATH", "WEBSITE_FUNNELS_STORE_PATH", "CRM_STORE_PATH", "CRM_INBOX_PATH",
  "LINK_IN_BIO_HOSTS_PATH", "TRACKING_STORE_PATH", "RECENT_SIGNUPS_PATH"];

describe("watch reports and leads", () => {
  beforeAll(() => {
    for (const k of STORES) vi.stubEnv(k, join(dir, `${k}.json`));
    vi.resetModules();
  });
  afterAll(() => vi.unstubAllEnvs());

  async function setup() {
    const sites = await import("../store");
    const funnels = await import("../funnels/store");
    const store = await import("../funnels/watch-store");
    const { addPageNode, emptyGraph } = await import("../funnels/graph");
    const { blankDoc } = await import("../plan-to-doc");
    const { writeCrm, readCrm } = await import("@/lib/crm/store");
    const { POST: watch } = await import("@/app/api/site/[slug]/watch/route");
    const { POST: lead } = await import("@/app/api/t/lead/route");
    store.resetWatchesForTests();
    if (!readCrm().doc) writeCrm({ pipelines: [{ id: "pl1", name: "Sales" }], lanes: [], leads: [] }, 0, []);

    const doc = blankDoc("Shop", "pending");
    const page = doc.pages[0];
    page.tree = [
      { id: "vid", type: "video", props: { url: "/api/uploads/intro.mp4" }, styles: {} },
      { id: "yt", type: "video", props: { url: "https://youtu.be/abcdefghijk" }, styles: {} },
      { id: "other", type: "video", props: { url: "https://example.com/embed/1" }, styles: {} },
    ] as unknown as typeof page.tree;
    const site = sites.createSite({ name: `Shop ${Math.random().toString(36).slice(2, 7)}`, doc, source: "blank" });
    sites.publishSite(site.id);
    const funnel = funnels.createFunnel("Launch", site.id);
    const graph = addPageNode(emptyGraph(), { id: "page_a", pageId: page.id, stepType: "landing" });
    funnels.setPublished(funnel.id, { graph, at: 1 });

    const ctx = { params: Promise.resolve({ slug: site.slug }) };
    const post = (url: string, body: object, cookie?: string) =>
      new NextRequest(url, { method: "POST", body: JSON.stringify(body), headers: cookie ? { cookie } : {} });
    const report = (body: object = {}, cookie?: string) =>
      watch(post(`http://localhost/api/site/${site.slug}/watch`, { pageId: page.id, nodeId: "vid", duration: 100, ranges: [[0, 25]], ...body }, cookie), ctx);
    const submit = (eventId: string, cookie?: string) =>
      lead(post("http://localhost/api/t/lead", { eventId, pipelineId: "pl1", name: "Asha", sourceMeta: { eventId, url: `http://localhost/site/${site.slug}`, funnelId: funnel.id } }, cookie));
    const cookieOf = (res: Response) => /fnl_v=[^;]+/.exec(res.headers.get("set-cookie") ?? "")?.[0];
    return { funnels, store, funnel, report, submit, cookieOf };
  }

  it("keeps nothing while the funnel's tracking is off", async () => {
    const t = await setup();
    const res = await t.report();
    expect(res.status).toBe(204);
    expect(t.cookieOf(res)).toBeUndefined();
    expect(t.cookieOf(await t.submit("evt_tracking_is_off_1"))).toBeUndefined();
    expect(await t.store.watchedByLead("evt_tracking_is_off_1")).toEqual([]);
  });

  it("puts watching from before and after the form on the lead", async () => {
    const t = await setup();
    t.funnels.setTrackVideo(t.funnel.id, true);
    const cookie = t.cookieOf(await t.report())!;
    expect(cookie).toBeDefined();
    await t.submit("evt_watched_half_00001", cookie);
    await t.report({ ranges: [[25, 50]] }, cookie);
    const seen = await t.store.watchedByLead("evt_watched_half_00001");
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ nodeId: "vid", percent: 50, funnelId: t.funnel.id });

    t.funnels.deleteFunnel(t.funnel.id);
    expect(await t.store.watchedByLead("evt_watched_half_00001")).toEqual([]);
  });

  it("recognises someone who sent the form before pressing play", async () => {
    const t = await setup();
    t.funnels.setTrackVideo(t.funnel.id, true);
    const cookie = t.cookieOf(await t.submit("evt_form_before_play_1"))!;
    await t.report({}, cookie);
    expect(await t.store.watchedByLead("evt_form_before_play_1")).toMatchObject([{ percent: 25 }]);
  });

  it("ignores other embeds, unknown elements and nonsense", async () => {
    const t = await setup();
    t.funnels.setTrackVideo(t.funnel.id, true);
    for (const bad of [{ nodeId: "other" }, { nodeId: "nope" }, { pageId: "nope" }, { duration: -1 }, { ranges: [[0, 900]] }]) {
      const res = await t.report(bad);
      expect(res.status).toBe(204);
      expect(t.cookieOf(res), JSON.stringify(bad)).toBeUndefined();
    }
  });

  it("counts a YouTube video too", async () => {
    const t = await setup();
    t.funnels.setTrackVideo(t.funnel.id, true);
    const cookie = t.cookieOf(await t.report({ nodeId: "yt" }))!;
    await t.submit("evt_watched_youtube_01", cookie);
    expect(await t.store.watchedByLead("evt_watched_youtube_01")).toMatchObject([{ nodeId: "yt", percent: 25 }]);
  });

  it("counts a personal link for its lead in any browser, without mixing two leads", async () => {
    const t = await setup();
    t.funnels.setTrackVideo(t.funnel.id, true);
    await t.submit("evt_personal_asha_001");
    await t.submit("evt_personal_ravi_001");
    // One browser that never sent a form watches anonymously, then opens both links.
    const cookie = t.cookieOf(await t.report({ ranges: [[75, 100]] }))!;
    await t.report({ ref: "evt_personal_asha_001" }, cookie);
    await t.report({ ref: "evt_personal_ravi_001", ranges: [[0, 50]] }, cookie);
    expect(await t.store.watchedByLead("evt_personal_asha_001")).toMatchObject([{ percent: 25 }]);
    expect(await t.store.watchedByLead("evt_personal_ravi_001")).toMatchObject([{ percent: 50 }]);
  });

  it("ignores a tag that is not one of this workspace's leads", async () => {
    const t = await setup();
    t.funnels.setTrackVideo(t.funnel.id, true);
    await t.report({ ref: "evt_nobody_at_all_001" });
    expect(await t.store.watchedByLead("evt_nobody_at_all_001")).toEqual([]);
  });

  it("removes what is older than 180 days", async () => {
    const t = await setup();
    await t.store.recordWatch({ siteId: "s", pageId: "p", nodeId: "n", visitorId: "v", videoUrl: "u", funnelId: "f", duration: 10, parts: partsOf([[0, 10]], 10) }, 1_000);
    expect(await t.store.cleanupWatches(1_000 + t.store.KEEP_MS - 1)).toBe(0);
    expect(await t.store.cleanupWatches(1_001 + t.store.KEEP_MS)).toBe(1);
  });
});
