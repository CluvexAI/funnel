// The small picture on a website or funnel card: the first sections of one page and the site's look, nothing else. The card draws it scaled down.

import type { AnyNode, FunnelDoc, GlobalStyles } from "@/components/builder/model";

export interface Thumb { tree: AnyNode[]; global: GlobalStyles }

/** How many top-level sections the card picture needs. More would only be cropped away. */
export const THUMB_SECTIONS = 3;

/** The first screen of `pageId` (or the start page). Null when the page is missing or empty. */
export function thumbOf(doc: FunnelDoc | null | undefined, pageId?: string | null): Thumb | null {
  if (!doc) return null;
  const page = doc.pages.find((p) => p.id === pageId) ?? doc.pages.find((p) => p.id === doc.startPageId) ?? doc.pages[0];
  if (!page || page.tree.length === 0) return null;
  return { tree: page.tree.slice(0, THUMB_SECTIONS), global: doc.global };
}
