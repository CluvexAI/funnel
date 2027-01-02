// What a published website page looks like as a step of a funnel. Runs inside the website's workspace.

import type { PageDoc } from "@/components/builder/model";
import { campaignOf, funnelsOfSite } from "./store";
import { linkNextStep, nextPageOf, startPages } from "./campaign";

/**
 * The page with its "next step" links filled in. A page can be a step of more than one funnel: the one whose link the
 * visitor came through wins. A page outside every published funnel is returned unchanged.
 */
export function asFunnelStep(siteId: string, page: PageDoc, publishedPageIds: Set<string>, cameThrough: (funnelId: string) => boolean): PageDoc {
  const steps = funnelsOfSite(siteId).flatMap((f) => {
    const step = f.published ? nextPageOf(f.published.graph, page.id) : null;
    return step ? [{ id: f.id, ...step }] : [];
  });
  const hit = steps.find((s) => cameThrough(s.id)) ?? steps[0];
  if (!hit) return page;
  return linkNextStep(page, hit.id, hit.nextPageId && publishedPageIds.has(hit.nextPageId) ? hit.nextPageId : undefined);
}

const isBlank = (p: PageDoc): boolean => !p.tree.length && !p.popups.length;

/**
 * A new funnel's website keeps an empty home page beside its steps. Someone who opens the website's address should see the
 * funnel, not that empty page: this is the campaign link to send them to, or null to show the home page as it is.
 */
export function funnelLinkFor(siteId: string, home: PageDoc, pages: PageDoc[]): string | null {
  if (!isBlank(home)) return null;
  for (const f of funnelsOfSite(siteId)) {
    if (!f.published) continue;
    const campaign = campaignOf(f);
    const leadsOn = startPages(f.published.graph, campaign).some((s) => s.enabled && s.weight > 0 && s.pageId !== home.id && pages.some((p) => p.id === s.pageId));
    if (campaign.slug && leadsOn) return `/go/${campaign.slug}`;
  }
  return null;
}
