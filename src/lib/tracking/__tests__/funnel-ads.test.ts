// @vitest-environment jsdom
// What a funnel page tells Meta and Google, and when.

import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultAds, type PageAds } from "@/lib/websites/funnels/ads";
import { loadAds, reportAd } from "../funnel-ads";

const ads: PageAds = { ...defaultAds(), pixelId: "123456789", googleTagId: "AW-987654321", labels: { lead: "LEADLABEL", demo: "", offer: "" } };
const w = window as unknown as { fbq: ReturnType<typeof vi.fn>; gtag: ReturnType<typeof vi.fn> };
afterEach(() => { document.head.innerHTML = ""; });

describe("funnel ad events", () => {
  it("loads each vendor once for an ID", () => {
    loadAds(ads);
    loadAds(ads);
    const scripts = [...document.head.querySelectorAll("script")];
    expect(scripts.filter((s) => s.src.includes("gtag/js?id=AW-987654321"))).toHaveLength(1);
    expect(scripts.filter((s) => s.textContent?.includes("fbq('init','123456789')"))).toHaveLength(1);
  });

  it("sends the shared event id, counts a Google conversion only with a label, and respects a switched-off event", () => {
    w.fbq = vi.fn(); w.gtag = vi.fn();
    reportAd(ads, "lead", "ev_1");
    expect(w.fbq).toHaveBeenLastCalledWith("trackSingle", "123456789", "Lead", {}, { eventID: "ev_1" });
    expect(w.gtag).toHaveBeenLastCalledWith("event", "conversion", { send_to: "AW-987654321/LEADLABEL", transaction_id: "ev_1" });
    reportAd(ads, "demo50", "ev_2");
    expect(w.fbq).toHaveBeenLastCalledWith("trackSingleCustom", "123456789", "DemoWatched50", {}, { eventID: "ev_2" });
    reportAd({ ...ads, events: { ...ads.events, offer: false } }, "offer", "ev_3");
    expect(w.fbq).toHaveBeenCalledTimes(2);
    expect(w.gtag).toHaveBeenCalledTimes(1);
  });
});
