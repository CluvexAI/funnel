// Which videos may be tracked: uploaded, direct-file, YouTube and Vimeo videos on a published page that is a step of a published funnel with tracking on.
// Runs inside the website's workspace.

import { embedProviderOf, embedUrl, isVideoFileUrl } from "@/components/builder/media";
import { isContainer, type AnyNode, type PageDoc } from "@/components/builder/model";
import { defaultAds, type PageAds } from "./ads";
import { isPixelId, pixelIdOf } from "./pixel";
import { funnelsOfSite } from "./store";

/** The first-party cookie that ties one browser's watching to the form it later sends. Set only for tracked funnels. */
export const VISITOR_COOKIE = "fnl_v";
export const VISITOR_ID_RE = /^[A-Za-z0-9_-]{22}$/;
export const VISITOR_MAX_AGE_S = 180 * 86_400;

/** The funnel this page's watching is counted for: the one the visitor came through, otherwise the first that tracks it. */
export function trackingFunnel(siteId: string, pageId: string, cameThrough: (funnelId: string) => boolean): string | null {
  const tracked = funnelsOfSite(siteId).filter((f) => f.trackVideo && f.published?.graph.nodes.some((n) => n.kind === "page" && n.pageId === pageId));
  return (tracked.find((f) => cameThrough(f.id)) ?? tracked[0])?.id ?? null;
}

/** The ad tracking for this page, when it is a step of a published funnel that has any. The funnel the visitor came through wins. */
export function funnelAds(siteId: string, pageId: string, header: string, cameThrough: (funnelId: string) => boolean): PageAds | null {
  return adFunnel(siteId, pageId, header, cameThrough)?.ads ?? null;
}

export function adFunnel(siteId: string, pageId: string, header: string, cameThrough: (funnelId: string) => boolean): { id: string; ads: PageAds } | null {
  const old = pixelIdOf(header);
  const found = funnelsOfSite(siteId)
    .filter((f) => f.published?.graph.nodes.some((n) => n.kind === "page" && n.pageId === pageId))
    .map((f) => {
      const settings = f.ads ?? defaultAds();
      const pixel = f.pixelId ?? old;
      return { id: f.id, ads: { ...settings, pixelId: isPixelId(pixel) ? pixel : "" } };
    })
    .filter((f) => f.ads.pixelId || f.ads.googleTagId || f.ads.consent);
  return found.find((f) => cameThrough(f.id)) ?? found[0] ?? null;
}

/** The video behind an element of a page or one of its popups, or null when that element is not a trackable video. */
export function videoUrlOf(page: PageDoc, nodeId: string): string | null {
  const find = (nodes: AnyNode[]): AnyNode | undefined => {
    for (const n of nodes) {
      if (n.id === nodeId) return n;
      const inner = isContainer(n) ? find(n.children) : undefined;
      if (inner) return inner;
    }
    return undefined;
  };
  const node = find(page.tree) ?? find(page.popups.flatMap((p) => p.tree));
  if (!node || isContainer(node) || node.type !== "video") return null;
  const url = String(node.props.url ?? "");
  return isVideoFileUrl(url) || embedProviderOf(embedUrl(url)) ? url.slice(0, 2000) : null;
}

/** Every trackable video of a page and its popups, in the order they appear. */
export function videosOf(page: PageDoc): { nodeId: string; url: string }[] {
  const out: { nodeId: string; url: string }[] = [];
  const walk = (nodes: AnyNode[]) => {
    for (const n of nodes) {
      if (isContainer(n)) walk(n.children);
      else if (n.type === "video" && videoUrlOf(page, n.id)) out.push({ nodeId: n.id, url: videoUrlOf(page, n.id)! });
    }
  };
  walk(page.tree);
  walk(page.popups.flatMap((p) => p.tree));
  return out;
}
