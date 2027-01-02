// The "SEO health" of one page: eight plain checks the owner can act on, and the score out of 100 they add up to.

import type { FunnelDoc, PageDoc } from "@/components/builder/model";
import { pageFacts } from "./seo";

export const TITLE_GOOD = { min: 30, max: 60 }, DESC_GOOD = { min: 70, max: 155 };
export interface HealthCheck { label: string; ok: boolean }

export function pageHealth(doc: FunnelDoc, page: PageDoc): { score: number; checks: HealthCheck[] } {
  const title = (page.seo?.title ?? "").trim();
  const description = (page.seo?.description || doc.site?.description || "").trim();
  const within = (n: number, r: { min: number; max: number }) => n >= r.min && n <= r.max;
  const faqs = (page.seo?.faqs?.length ?? 0) + pageFacts(page).faqs.length;
  const checks: HealthCheck[] = [
    { label: "Has a search title", ok: !!title },
    { label: "Title length is just right", ok: within(title.length, TITLE_GOOD) },
    { label: "Has a search description", ok: !!description },
    { label: "Description length is just right", ok: within(description.length, DESC_GOOD) },
    { label: "Has a share image", ok: !!(page.seo?.image || doc.site?.image) },
    { label: "Visible to search engines", ok: !page.seo?.noindex && !doc.site?.hidden },
    { label: "Has structured data", ok: !!(page.seo?.schema || doc.site?.businessName) },
    { label: "Has an FAQ", ok: faqs > 0 },
  ];
  return { score: Math.round((checks.filter((c) => c.ok).length / checks.length) * 100), checks };
}
