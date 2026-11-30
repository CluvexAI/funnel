import type { Metadata } from "next";
import { SeoHome } from "@/components/seo-geo/seo-home";

export const metadata: Metadata = { title: "SEO, AEO & GEO Optimizer" };

// Scan a website, read the report, fix what holds it back.
export default function SeoGeoPage() {
  return <SeoHome />;
}
