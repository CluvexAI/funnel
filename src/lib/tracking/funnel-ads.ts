// Browser side of a funnel's ad tracking: loads Meta's and Google's own code for the funnel's IDs and reports its events. Both vendors
// queue calls made before their script has arrived, so an event can be reported at once.

import { isGoogleTagId, type Conversion, type PageAds } from "@/lib/websites/funnels/ads";
import { metaPixelSnippet } from "./client";

type Fn = (...a: unknown[]) => void;
type AdsWindow = Window & { fbq?: Fn; gtag?: Fn; dataLayer?: unknown[]; cxPixels?: string[]; cxTags?: string[] };

/** Once per ID per tab. */
export function loadAds(ads: PageAds): void {
  const w = window as unknown as AdsWindow;
  const code = w.cxPixels?.includes(ads.pixelId) ? null : metaPixelSnippet([ads.pixelId]);
  if (code) {
    w.cxPixels = [...(w.cxPixels ?? []), ads.pixelId];
    const s = document.createElement("script");
    s.textContent = code;
    document.head.appendChild(s);
  }
  const tag = ads.googleTagId;
  if (!isGoogleTagId(tag) || w.cxTags?.includes(tag)) return;
  w.cxTags = [...(w.cxTags ?? []), tag];
  w.dataLayer = w.dataLayer ?? [];
  // gtag reads the arguments object itself, not an array.
  // eslint-disable-next-line prefer-rest-params
  w.gtag = w.gtag ?? function gtag() { (w.dataLayer as unknown[]).push(arguments); };
  w.gtag("js", new Date());
  w.gtag("config", tag);
  const s = document.createElement("script");
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(tag)}`;
  document.head.appendChild(s);
}

export type Moment = "view" | "lead" | "demo50" | "demo90" | "offer";

/** Meta's event for each moment (standard names, or custom ones), and the Google conversion it counts as. */
const EVENTS: Record<Moment, { meta: string; custom?: boolean; on: keyof PageAds["events"]; google?: Conversion }> = {
  view: { meta: "ViewContent", on: "view" },
  lead: { meta: "Lead", on: "lead", google: "lead" },
  demo50: { meta: "DemoWatched50", custom: true, on: "demo", google: "demo" },
  demo90: { meta: "DemoWatched90", custom: true, on: "demo" },
  offer: { meta: "OfferClick", custom: true, on: "offer", google: "offer" },
};

/** `eventId` is the one the server sends with the same event, so each platform counts it once. */
export function reportAd(ads: PageAds, moment: Moment, eventId: string): void {
  const w = window as unknown as AdsWindow;
  const e = EVENTS[moment];
  if (!ads.events[e.on]) return;
  try {
    if (ads.pixelId) w.fbq?.(e.custom ? "trackSingleCustom" : "trackSingle", ads.pixelId, e.meta, {}, { eventID: eventId });
  } catch { /* blocked */ }
  const label = e.google ? ads.labels[e.google] : "";
  try {
    if (label && ads.googleTagId) w.gtag?.("event", "conversion", { send_to: `${ads.googleTagId}/${label}`, transaction_id: eventId });
  } catch { /* blocked */ }
}
