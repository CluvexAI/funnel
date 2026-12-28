import type { Metadata } from "next";
import { SeoDashboard } from "@/components/seo-geo/seo-dashboard";

export const metadata: Metadata = { title: "SEO, AEO & GEO Optimizer" };

// The project overview: scores, what to do next, and every tool. Scanning lives in Site Audit.
export default function SeoGeoPage() {
  return <SeoDashboard />;
}
