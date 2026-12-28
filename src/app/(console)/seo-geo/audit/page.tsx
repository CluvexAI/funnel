import type { Metadata } from "next";
import { Suspense } from "react";
import { SeoHome } from "@/components/seo-geo/seo-home";

export const metadata: Metadata = { title: "Site Audit | SEO, AEO & GEO Optimizer" };

// Scan a website (quick or full) and open its report. The scanner and the list of past scans, as they were; ?url= fills the address box.
// The address is read inside Suspense, so the page frame shows at once and only this part waits for it (the page can be navigated to instantly).
async function WithAddress({ searchParams }: { searchParams: Promise<{ url?: string }> }) {
  const { url } = await searchParams;
  return <SeoHome initialUrl={typeof url === "string" ? url.slice(0, 300) : ""} />;
}

export default function SiteAuditPage({ searchParams }: { searchParams: Promise<{ url?: string }> }) {
  return (
    <Suspense fallback={<SeoHome initialUrl="" />}>
      <WithAddress searchParams={searchParams} />
    </Suspense>
  );
}
