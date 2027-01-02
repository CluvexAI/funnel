// The funnel's Stats and Contacts numbers: merging a lead's browsers, dropping old videos, and reading leads from the CRM and its inbox.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildReport, type ReportVideo } from "../funnels/report";
import { partsOf } from "../funnels/watch";

const video: ReportVideo = { key: JSON.stringify(["p", "n", "a.mp4"]), label: "Home", page: "Home", url: "a.mp4" };
const viewing = (visitorId: string, from: number, to: number, videoUrl = "a.mp4") => ({ visitorId, pageId: "p", nodeId: "n", videoUrl, parts: partsOf([[from, to]], 100) });
const lead = (eventId: string) => ({ eventId, name: eventId, email: "", phone: "", at: 1 });

describe("funnel report numbers", () => {
  const { videos, contacts } = buildReport(
    [video],
    [lead("two-browsers"), lead("never-watched")],
    [viewing("v1", 0, 25), viewing("v2", 25, 50), viewing("anon", 0, 100), viewing("v1", 50, 100, "old.mp4")],
    [{ visitorId: "v1", eventId: "two-browsers" }, { visitorId: "v2", eventId: "two-browsers" }],
  );

  it("adds up one lead's browsers and leaves out a swapped video", () => {
    expect(contacts[0].watched[video.key].percent).toBe(50);
    expect(contacts[1].watched).toEqual({});
  });

  it("counts viewers, identified leads, the average and the drop-off", () => {
    expect(videos[0]).toMatchObject({ viewers: 3, leads: 1, average: 50 });
    expect(videos[0].curve[0]).toBe(67);
    expect(videos[0].curve[99]).toBe(33);
  });

  it("shows zeros for a video nobody watched", () => {
    expect(buildReport([video], [], [], []).videos[0]).toMatchObject({ viewers: 0, leads: 0, average: 0 });
  });
});

const dir = mkdtempSync(join(tmpdir(), "report-"));
const STORES = ["AUTH_STORE_PATH", "ADMIN_ACCESS_PATH", "SLUG_REGISTRY_PATH", "WEBSITES_STORE_PATH", "WEBSITE_FUNNELS_STORE_PATH", "CRM_STORE_PATH", "CRM_INBOX_PATH"];

describe("funnel report sources", () => {
  beforeAll(() => {
    for (const k of STORES) vi.stubEnv(k, join(dir, `${k}.json`));
    vi.resetModules();
  });
  afterAll(() => vi.unstubAllEnvs());

  it("lists this funnel's leads, filed or still waiting, with what they watched", async () => {
    const sites = await import("../store");
    const funnels = await import("../funnels/store");
    const store = await import("../funnels/watch-store");
    const { funnelReport } = await import("../funnels/report");
    const { addPageNode, emptyGraph } = await import("../funnels/graph");
    const { blankDoc } = await import("../plan-to-doc");
    const { appendCaptureTo, writeCrm } = await import("@/lib/crm/store");

    const doc = blankDoc("Shop", "pending");
    const page = doc.pages[0];
    page.tree = [{ id: "vid", type: "video", props: { url: "/api/uploads/intro.mp4" }, styles: {} }] as unknown as typeof page.tree;
    const site = sites.createSite({ name: "Shop", doc, source: "blank" });
    sites.publishSite(site.id);
    const funnel = funnels.createFunnel("Launch", site.id);
    funnels.setPublished(funnel.id, { graph: addPageNode(emptyGraph(), { id: "page_a", pageId: page.id, stepType: "landing" }), at: 1 });
    funnels.setTrackVideo(funnel.id, true);

    const meta = (eventId: string, funnelId?: string) => ({ eventId, funnelId });
    writeCrm({ pipelines: [{ id: "pl1" }], lanes: [], leads: [
      { name: "Filed", email: "f@x.in", createdAt: 10, sourceMeta: meta("evt_filed_000000001", funnel.id) },
      { name: "Popup", createdAt: 5, sourceMeta: meta("evt_popup_000000001") },
      { name: "Elsewhere", createdAt: 20, sourceMeta: meta("evt_other_000000001", "fnl_0000000000000000") },
    ] }, 0, []);
    appendCaptureTo(null, { pipelineId: "pl1", name: "Waiting", sourceMeta: meta("evt_waiting_0000001", funnel.id) });
    await store.recordWatch({ siteId: site.id, pageId: page.id, nodeId: "vid", visitorId: "v1", videoUrl: "/api/uploads/intro.mp4", funnelId: funnel.id, duration: 100, parts: partsOf([[0, 40]], 100) });
    await store.linkVisitor("v1", "evt_popup_000000001");

    const report = await funnelReport(funnels.getFunnel(funnel.id)!);
    expect(report).toMatchObject({ tracking: true, published: true, watchError: "" });
    expect(report.contacts.map((c) => c.name)).toEqual(["Waiting", "Filed", "Popup"]);
    expect(Object.values(report.contacts[2].watched)).toMatchObject([{ percent: 40 }]);
    expect(report.videos).toMatchObject([{ viewers: 1, leads: 1, average: 40 }]);

    // The Funnel & Website CRM reads the same watching, across every funnel, by the form's event id.
    const { crmWatching } = await import("../funnels/crm-report");
    const crm = await crmWatching();
    expect(crm.funnels).toEqual([{ id: funnel.id, name: "Launch", tracking: true, recording: `/site/${sites.getSite(site.id)!.slug}` }]);
    expect(Object.keys(crm.leads)).toEqual(["evt_popup_000000001"]);
    expect(crm.leads["evt_popup_000000001"]).toMatchObject({ percent: 40, videos: [{ percent: 40 }] });
  });
});
