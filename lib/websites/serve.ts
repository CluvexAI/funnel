// Shared by the public site page and the crawl-file route: find a published site by its slug (in whichever workspace owns it) and work out where it is
// being served from (its own domain, or the platform address), so canonical links and sitemap addresses always point at the right host.

import { liveHostOf } from "@/lib/link-in-bio/shared";
import { findWorkspace, runInWorkspace } from "@/lib/workspace-context";
import { getSiteBySlug, type WebsiteRecord } from "./store";
import type { Where } from "./seo";

export interface Served { rec: WebsiteRecord; ws: string | null }

/** The published site with this public name, and the workspace it lives in. Null when there is none or it is not published. */
export function findPublished(slug: string): Served | null {
  const s = slug.toLowerCase();
  const ws = findWorkspace(() => getSiteBySlug(s)?.published) ?? null;
  const rec = runInWorkspace(ws, () => getSiteBySlug(s));
  return rec?.published ? { rec, ws } : null;
}

export interface HostInfo { host: string; proto: string }

/** Where the site is being served for this request. `onOwnDomain` is true when the visitor is on the site's own, live domain. */
export function whereFor(rec: WebsiteRecord, req: HostInfo): { where: Where; onOwnDomain: boolean; liveHost: string } {
  const liveHost = liveHostOf({ domain: rec.domain, published: !!rec.published });
  const host = req.host.toLowerCase().replace(/:\d+$/, "");
  const bare = (h: string) => h.replace(/^www\./, "");
  const onOwnDomain = !!liveHost && bare(host) === bare(liveHost);
  if (liveHost) {
    // Always point search engines at the live domain, even when the page is opened on the platform address.
    return { where: { origin: `https://${liveHost}`, prefix: "" }, onOwnDomain, liveHost };
  }
  const origin = `${req.proto === "http" && /^localhost|^127\./.test(host) ? "http" : "https"}://${req.host}`;
  return { where: { origin, prefix: `/site/${rec.slug}` }, onOwnDomain: false, liveHost: "" };
}
