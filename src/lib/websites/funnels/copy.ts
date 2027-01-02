// "Existing funnel": start a new funnel from a copy of one you already have. The copy gets its own website (the pages are duplicated, so
// editing it never touches the original) and the same steps and arrows. The campaign link and the published map are not copied:
// a link name belongs to one funnel, and a new funnel is published on its own. Server only.

import { duplicateSite, renameSite } from "../store";
import { createFunnel, getFunnel, saveGraph, setAds, setPixelId, type SiteFunnel } from "./store";

/** The new funnel, or null when the funnel or its website is gone. */
export function copyFunnel(sourceId: string, name: string, now = Date.now()): SiteFunnel | null {
  const src = getFunnel(sourceId);
  if (!src) return null;
  const site = duplicateSite(src.siteId, now);
  if (!site) return null;
  renameSite(site.id, name, now);
  const made = createFunnel(name, site.id, now);
  saveGraph(made.id, JSON.parse(JSON.stringify(src.graph)) as SiteFunnel["graph"], made.rev, now);
  if (src.pixelId !== undefined) setPixelId(made.id, src.pixelId, now);
  if (src.ads) setAds(made.id, JSON.parse(JSON.stringify(src.ads)) as NonNullable<SiteFunnel["ads"]>, now);
  return getFunnel(made.id);
}
