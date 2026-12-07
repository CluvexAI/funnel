// @vitest-environment jsdom
// Browser side: touches survive page hops, a failed submit stays in the outbox and is re-sent, the pixel gets the lead's event id.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { captureTouch, firePixels, flushOutbox, newEventId, sendLead } from "../client";

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.restoreAllMocks(); history.replaceState(null, "", "/f/demo"); });

describe("touch capture", () => {
  it("keeps the first touch, replaces the last on a new paid click, and survives a page without params", () => {
    history.replaceState(null, "", "/f/demo?utm_campaign=A&gclid=G1&cx_kw=shoes");
    expect(captureTouch().firstTouch).toMatchObject({ utm_campaign: "A", gclid: "G1", cx_kw: "shoes" });
    history.replaceState(null, "", "/f/demo/thank-you"); // second hop, no params
    const hop = captureTouch();
    expect(hop.lastTouch).toMatchObject({ gclid: "G1", utm_campaign: "A" });
    history.replaceState(null, "", "/f/demo?fbclid=FB9&utm_campaign=B");
    const next = captureTouch();
    expect(next.firstTouch).toMatchObject({ gclid: "G1" });
    expect(next.lastTouch).toMatchObject({ fbclid: "FB9", utm_campaign: "B" });
    expect(next.lastTouch?.fbc).toMatch(/^fb\.1\.\d+\.FB9$/);
  });
  it("does not record an organic console visit as a first touch when told not to force", () => {
    history.replaceState(null, "", "/dashboard");
    expect(captureTouch(false).firstTouch).toBeUndefined();
  });
});

describe("lead delivery", () => {
  it("sends once with the attribution, and clears the outbox only after the server confirmed", async () => {
    history.replaceState(null, "", "/f/demo?gclid=G1");
    const f = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", f);
    const r = await sendLead({ name: "A", pipelineId: "p", sourceMeta: {} });
    expect(r.confirmed).toBe(true);
    const body = JSON.parse((f.mock.calls[0] as unknown as [string, { body: string }])[1].body);
    expect(body.eventId).toBe(r.eventId);
    expect(body.sourceMeta.attribution.lastTouch.gclid).toBe("G1");
    expect(JSON.parse(localStorage.getItem("cx_outbox") ?? "[]")).toHaveLength(0);
  });

  it("keeps a failed lead in the outbox and re-sends the same event id later", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const p = sendLead({ name: "A", pipelineId: "p" }, "ev_aaaaaaaaaaaaaaaa");
    await vi.advanceTimersByTimeAsync(2000);
    expect((await p).confirmed).toBe(false);
    vi.useRealTimers();
    expect(JSON.parse(localStorage.getItem("cx_outbox")!)).toHaveLength(1);
    const f = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", f);
    await flushOutbox();
    expect(JSON.parse((f.mock.calls[0] as unknown as [string, { body: string }])[1].body).eventId).toBe("ev_aaaaaaaaaaaaaaaa");
    expect(JSON.parse(localStorage.getItem("cx_outbox")!)).toHaveLength(0);
  });
});

describe("browser pixels", () => {
  it("fires Meta Lead with eventID and the dataLayer event with the same id", () => {
    const fbq = vi.fn();
    (window as unknown as { fbq: unknown }).fbq = fbq;
    const id = newEventId();
    expect(firePixels(id)).toContain("meta");
    expect(fbq).toHaveBeenCalledWith("track", "Lead", {}, { eventID: id });
    expect((window as unknown as { dataLayer: { event: string; event_id: string }[] }).dataLayer.at(-1)).toEqual({ event: "cluvex_lead", event_id: id });
  });
});
