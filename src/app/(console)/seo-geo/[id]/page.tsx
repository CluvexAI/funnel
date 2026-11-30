import type { Metadata } from "next";
import { Suspense } from "react";
import { SeoReportRoute } from "@/components/seo-geo/seo-report";

export const metadata: Metadata = { title: "SEO, AEO & GEO report" };

export default function SeoReportPage() {
  return (
    <Suspense fallback={null}>
      <SeoReportRoute />
    </Suspense>
  );
}
