import { Suspense } from "react";
import { PublicSeoReport } from "@/components/seo-geo/public-report";

export default function SeoReportPublicPage() {
  return (
    <Suspense fallback={null}>
      <PublicSeoReport />
    </Suspense>
  );
}
