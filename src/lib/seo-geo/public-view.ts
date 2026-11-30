// What the public link shows of a scan: the report and who prepared it, and nothing that belongs to the reseller (the proposed fixes, which Website Builder
// site it was made from, internal ids, an error text). Pure, so the route and the tests share one definition.

import type { SeoScan } from "./types";

export function publicView(s: SeoScan): Record<string, unknown> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { fixes, siteId, siteRev, previous, id, error, auto, ...rest } = s;
  const prev = previous ? { createdAt: previous.createdAt, geo: previous.geo, seo: previous.seo, aeo: previous.aeo } : null;
  return { ...rest, previous: prev };
}
