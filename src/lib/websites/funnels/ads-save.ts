// Saving a funnel's ad tracking. It is read when a page is requested, so it is live at once for a published funnel.

import { setFunnelPixel } from "@/lib/tracking/store";
import { getSite, patchSiteDocs } from "@/lib/websites/store";
import { cleanAds, defaultAds, type AdSettings } from "./ads";
import { isPixelId, pixelIdOf, stripPixelBlock } from "./pixel";
import { funnelsOfSite, getFunnel, setAds, setPixelId, type SiteFunnel } from "./store";

type Refused = { ok: false; status: number; code: string; error: string };
export type AdsResult = { ok: true } | Refused;
export interface AdsView extends AdSettings {
  pixelId: string;
  /** The website's tracking code already has a Facebook Pixel added by hand. */
  handPixel: boolean;
  published: boolean;
  /** The campaign link's name, or "" before the first publish. */
  link: string;
}

const fail = (status: number, code: string, error: string): Refused => ({ ok: false, status, code, error });
export const hasHandPixel = (header: string): boolean => /fbq\(\s*['"]init['"]/.test(stripPixelBlock(header));

export function adsView(f: SiteFunnel): AdsView | null {
  const site = getSite(f.siteId);
  if (!site) return null;
  const header = site.doc.tracking.header;
  return { ...(f.ads ?? defaultAds()), pixelId: f.pixelId ?? pixelIdOf(header), handPixel: hasHandPixel(header), published: !!f.published && !!site.published, link: f.campaign?.slug ?? "" };
}

/** Why this Pixel ID can't be used on the funnel, or null. */
export function pixelProblem(f: SiteFunnel, pixelId: string): Refused | null {
  if (pixelId && !isPixelId(pixelId)) return fail(400, "invalid", "A Facebook Pixel ID is 5 to 20 digits.");
  const header = getSite(f.siteId)?.doc.tracking.header ?? "";
  return pixelId && hasHandPixel(header) ? fail(409, "pixel", "This website already has a Facebook Pixel in its Tracking Code. Remove it there first, or leave the ID empty.") : null;
}

/** Stores the ID as the funnel's setting and removes the old copy from the website's code. */
export function storePixel(f: SiteFunnel, pixelId: string, now = Date.now()): void {
  const site = getSite(f.siteId);
  const old = site ? pixelIdOf(site.doc.tracking.header) : "";
  if (site && old) {
    // Other funnels of this website that relied on that copy keep the ID as their own setting.
    for (const other of funnelsOfSite(site.id)) if (other.id !== f.id && other.pixelId === undefined) setPixelId(other.id, old, now);
    patchSiteDocs(site.id, (doc) => {
      const header = stripPixelBlock(doc.tracking.header);
      return header === doc.tracking.header ? doc : { ...doc, tracking: { ...doc.tracking, header } };
    }, now);
  }
  setPixelId(f.id, pixelId, now);
  setFunnelPixel(f.id, pixelId);
}

export function saveAds(funnelId: string, input: Record<string, unknown>, now = Date.now()): AdsResult {
  const f = getFunnel(funnelId);
  if (!f) return fail(404, "not_found", "Funnel not found.");
  const pixelId = typeof input.pixelId === "string" ? input.pixelId.trim() : "";
  const settings = cleanAds(input);
  if (typeof settings === "string") return fail(400, "invalid", settings);
  const problem = pixelProblem(f, pixelId);
  if (problem) return problem;
  storePixel(f, pixelId, now);
  setAds(f.id, settings, now);
  return { ok: true };
}
