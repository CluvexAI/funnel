// Video tracking setup and the button under a video: what is saved goes live at once, bad input is refused, and a click counts once.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { offerOf } from "@/components/builder/video-offer";
import { pixelIdOf, stripPixelBlock } from "../funnels/pixel";

const dir = mkdtempSync(join(tmpdir(), "setup-"));
const STORES = ["AUTH_STORE_PATH", "ADMIN_ACCESS_PATH", "SLUG_REGISTRY_PATH", "WEBSITES_STORE_PATH", "WEBSITE_FUNNELS_STORE_PATH", "CRM_STORE_PATH", "CRM_INBOX_PATH"];

describe("the offer button", () => {
  it("needs text and a safe link", () => {
    expect(offerOf({ offerText: "Buy", offerUrl: "https://x.in", offerAt: "90" })).toEqual({ text: "Buy", url: "https://x.in", at: 90 });
    expect(offerOf({ offerText: "Buy", offerUrl: "javascript:alert(1)" })).toBeNull();
    expect(offerOf({ offerText: "Buy", offerUrl: "//evil.example" })).toBeNull();
    expect(offerOf({ offerText: "", offerUrl: "https://x.in" })).toBeNull();
  });
});

describe("the old Facebook Pixel block", () => {
  it("is still read, and is removed without touching other code", () => {
    const old = "<meta name='a'>\n<!-- cluvex-pixel -->\n<script>\nfbq('init', '111111');\n</script>\n<!-- /cluvex-pixel -->";
    expect(pixelIdOf(old)).toBe("111111");
    expect(stripPixelBlock(old)).toBe("<meta name='a'>");
  });
});

describe("video setup", () => {
  beforeAll(() => {
    for (const k of STORES) vi.stubEnv(k, join(dir, `${k}.json`));
    vi.resetModules();
  });
  afterAll(() => vi.unstubAllEnvs());

  it("creates the pages, saves the video and button live, and counts a click once", async () => {
    const sites = await import("../store");
    const funnels = await import("../funnels/store");
    const watches = await import("../funnels/watch-store");
    const { createDemoPages, saveVideoSetup, videoSetup } = await import("../funnels/video-setup");
    const { emptyGraph } = await import("../funnels/graph");
    const { blankDoc } = await import("../plan-to-doc");

    const site = sites.createSite({ name: "Shop", doc: blankDoc("Shop", "pending"), source: "blank" });
    const funnel = funnels.createFunnel("Launch", site.id);
    expect(funnel.graph).toEqual(emptyGraph());
    expect(createDemoPages(funnel.id)).toMatchObject({ ok: true });
    const draft = videoSetup(funnels.getFunnel(funnel.id)!)!;
    expect(draft.pages.map((p) => p.name)).toEqual(["Sign up", "Demo"]);
    expect(draft.videos).toMatchObject([{ pageName: "Demo", url: "" }]);

    // Publish, then change settings: they reach the live page without publishing again.
    sites.publishSite(site.id);
    funnels.setPublished(funnel.id, { graph: funnels.getFunnel(funnel.id)!.graph, at: 1 });
    const { pageId, nodeId } = draft.videos[0];
    const input = { pageId, nodeId, url: "https://youtu.be/dQw4w9WgXcQ", offerText: "Start free", offerUrl: "https://x.in/join", offerAt: 600, pixelId: "123456789", tracking: true };
    expect(saveVideoSetup(funnel.id, input)).toEqual({ ok: true, live: true });
    const live = sites.getSite(site.id)!.published!.doc;
    expect(JSON.stringify(live.pages)).toContain('"offerAt":600');
    // A setting, not custom code, so it is there on /site/ addresses too.
    expect(live.tracking.header).not.toContain("fbq");
    expect(funnels.getFunnel(funnel.id)!.pixelId).toBe("123456789");
    const { funnelAds } = await import("../funnels/watch-page");
    expect(funnelAds(site.id, pageId, "", () => false)).toMatchObject({ pixelId: "123456789", googleTagId: "", consent: false });
    expect(funnelAds(site.id, "not-a-step", "", () => false)).toBeNull();

    const { adsView, saveAds } = await import("../funnels/ads-save");
    const ads = { pixelId: "123456789", googleTagId: "aw-987654321", labels: { lead: "abcD_12-x", demo: "", offer: "" }, events: { offer: false }, consent: true };
    expect(saveAds(funnel.id, ads)).toEqual({ ok: true });
    expect(funnelAds(site.id, pageId, "", () => false)).toEqual({ pixelId: "123456789", googleTagId: "AW-987654321", labels: { lead: "abcD_12-x", demo: "", offer: "" }, events: { view: true, lead: true, demo: true, offer: false }, consent: true });
    for (const bad of [{ googleTagId: "GTM-ABC123" }, { pixelId: "1');x//" }, { labels: { lead: "a'});alert(1)//" } }])
      expect(saveAds(funnel.id, { ...ads, ...bad })).toMatchObject({ ok: false });
    expect(adsView(funnels.getFunnel(funnel.id)!)).toMatchObject({ googleTagId: "AW-987654321", published: true });
    expect(funnels.getFunnel(funnel.id)!.trackVideo).toBe(true);

    expect(saveVideoSetup(funnel.id, { ...input, url: "https://example.com/page" })).toMatchObject({ ok: false, code: "invalid" });
    expect(saveVideoSetup(funnel.id, { ...input, offerUrl: "javascript:alert(1)" })).toMatchObject({ ok: false });
    expect(saveVideoSetup(funnel.id, { ...input, pixelId: "1'); alert(1)//" })).toMatchObject({ ok: false });
    expect(saveVideoSetup(funnel.id, { ...input, nodeId: "gone" })).toMatchObject({ ok: false, status: 409 });

    const click = { siteId: site.id, pageId, nodeId, visitorId: "v1", funnelId: funnel.id };
    await watches.recordClick(click);
    await watches.recordClick(click);
    await watches.linkVisitor("v1", "evt_0000000000000001");
    expect(await watches.leadsWhoClicked(funnel.id)).toEqual(["evt_0000000000000001"]);
    const { crmWatching } = await import("../funnels/crm-report");
    expect((await crmWatching()).leads["evt_0000000000000001"]).toMatchObject({ clicked: true, percent: 0 });
    expect((await crmWatching()).funnels[0].recording).toBe(`/site/${sites.getSite(site.id)!.slug}/demo`);

    await watches.forgetLeads(["evt_0000000000000001"]);
    expect(await watches.leadsWhoClicked(funnel.id)).toEqual([]);
  });
});
