import type { Metadata } from "next";
import { Suspense } from "react";
import { PublicSite } from "@/components/websites/public-site";

export const metadata: Metadata = { title: "Website" };

// A published website. The page reads its snapshot from /api/site/<slug> in the browser, so nothing here waits on request data.
export default function SitePage() {
  return (
    <Suspense fallback={<div style={{ minHeight: "100vh" }} />}>
      <PublicSite />
    </Suspense>
  );
}
