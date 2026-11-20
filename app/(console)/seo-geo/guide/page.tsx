import type { Metadata } from "next";
import { Suspense } from "react";
import { OptimizeGuide } from "@/components/seo-geo/optimize-guide";

export const metadata: Metadata = { title: "Optimization guide" };

// The step-by-step playbook for one website: what is done, what is next and how to do it.
export default function OptimizeGuidePage() {
  return (
    <Suspense fallback={null}>
      <OptimizeGuide />
    </Suspense>
  );
}
