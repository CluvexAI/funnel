// Ad URL builder + audit, and the Won -> ad platforms feedback.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { auditUrl, buildAdUrl, suffixFor } from "../url-builder";

describe("ad url builder", () => {
  it("appends the platform suffix, keeps an existing query, and rejects bad urls", () => {
    const g = buildAdUrl("https://x.test/f/offer", "google");
    expect(g.ok && g.url).toContain("https://x.test/f/offer?utm_source=google");
    expect(g.ok && g.url).toContain("cx_kw={keyword}");
    const m = buildAdUrl("https://x.test/f/offer?ref=a", "meta");
    expect(m.ok && m.url).toContain("?ref=a&utm_source=facebook");
    expect(suffixFor("tiktok")).toContain("cx_cid=__CAMPAIGN_ID__");
    expect(buildAdUrl("not a url", "meta").ok).toBe(false);
    expect(buildAdUrl("javascript:alert(1)", "meta").ok).toBe(false);
  });
  it("audits a live url: missing parameters, unexpanded macros, click id", () => {
    expect(auditUrl("https://x.test/?utm_source=g&utm_campaign=1&cx_cid=1&cx_adset=2&cx_ad=3&gclid=Z")).toMatchObject({ ok: true, clickId: "gclid", missing: [] });
    const bad = auditUrl("https://x.test/?utm_source=g&utm_campaign=%7Bcampaignid%7D&cx_cid=1");
    expect(bad.ok).toBe(false);
    expect(bad.missing).toEqual(["cx_adset", "cx_ad"]);
    expect(bad.unresolved).toEqual(["utm_campaign"]);
  });
});

describe("Won feedback", () => {
  it("sends one Won event per newly won tracked lead, with the original click ids and the won value", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "trk-won-"));
    process.env.TRACKING_DESTINATIONS_PATH = path.join(dir, "d.json");
    process.env.TRACKING_EVENTS_PATH = path.join(dir, "e.json");
    process.env.TOKEN_ENC_KEY = "test-key-test-key-test-key-test-key";
    vi.resetModules();
    const store = await import("../store");
    const dispatch = await import("../dispatch");
    store.saveDestination({ platform: "meta", pixelId: "PIX", token: "tok" });
    const calls: { body: string }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: { body: string }) => { calls.push(init); return new Response("{}", { status: 200 }); }));
    await dispatch.dispatchEvent(dispatch.buildEvent({ id: "ev_0123456789abcdef", workspaceId: null, pipelineId: "p", page: "f/x", consented: true, email: "a@b.com", attribution: { lastTouch: { fbclid: "FB1" } } }));
    expect(calls).toHaveLength(1);

    const lead = (extra: object) => ({ leads: [{ id: "L1", sourceMeta: { eventId: "ev_0123456789abcdef" }, ...extra }] });
    expect(dispatch.trackWonLeads(lead({}), lead({}))).toBe(0);
    expect(dispatch.trackWonLeads(lead({}), lead({ wonAt: Date.now(), wonAmount: 5000 }))).toBe(1);
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    const row = JSON.parse(calls[1].body).data[0];
    expect(row).toMatchObject({ event_name: "Purchase", event_id: "ev_0123456789abcdef_w", custom_data: { value: 5000, currency: "INR" } });
    expect(row.user_data.fbc).toMatch(/FB1$/);
    // saving the CRM again with the lead already won, or a lead with no tracked event, sends nothing
    expect(dispatch.trackWonLeads(lead({ wonAt: 1 }), lead({ wonAt: 1 }))).toBe(0);
    expect(dispatch.trackWonLeads({ leads: [] }, { leads: [{ id: "L2", wonAt: 1, sourceMeta: { eventId: "ev_unknownunknownunknown" } }] })).toBe(0);
  });
});

describe("browser pixel install", () => {
  it("builds Meta base code only for numeric pixel ids, with one PageView", async () => {
    const { metaPixelSnippet } = await import("../client");
    const code = metaPixelSnippet(["2622955851476967", "evil');alert(1);//"])!;
    expect(code).toContain("fbq('init','2622955851476967');");
    expect(code).not.toContain("alert");
    expect(code.match(/PageView/g)).toHaveLength(1);
    expect(metaPixelSnippet(["abc"])).toBeNull();
  });
  it("only a Meta destination can ask for the browser pixel", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "trk-px-"));
    process.env.TRACKING_DESTINATIONS_PATH = path.join(dir, "d.json");
    process.env.TOKEN_ENC_KEY = "test-key-test-key-test-key-test-key";
    vi.resetModules();
    const store = await import("../store");
    const meta = store.saveDestination({ platform: "meta", pixelId: "2622955851476967", token: "t", loadPixel: true });
    const tt = store.saveDestination({ platform: "tiktok", pixelId: "X", token: "t", loadPixel: true });
    expect(meta.ok && meta.destination.loadPixel).toBe(true);
    expect(tt.ok && tt.destination.loadPixel).toBe(false);
  });
});
