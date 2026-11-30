import type { Metadata } from "next";
import { PageOptimizer } from "@/components/seo-geo/page-optimizer";

export const metadata: Metadata = { title: "Page Optimizer" };

// Check one page against the search it should answer, and get copy-ready fixes.
export default function PageOptimizerPage() {
  return <PageOptimizer />;
}
