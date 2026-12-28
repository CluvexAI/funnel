import type { Metadata } from "next";
import { CrawlView } from "@/components/seo-geo/crawl-view";

export const metadata: Metadata = { title: "Site Crawl | SEO, AEO & GEO Optimizer" };

// Read up to 300 pages of the website and list what to fix. It carries on by itself, even if the page is closed.
export default function CrawlPage() {
  return <CrawlView />;
}
