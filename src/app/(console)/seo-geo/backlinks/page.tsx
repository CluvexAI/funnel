import type { Metadata } from "next";
import { BacklinksView } from "@/components/seo-geo/backlinks-view";

export const metadata: Metadata = { title: "Backlinks | SEO, AEO & GEO Optimizer" };

// The links that point to the project's website: a fresh reading on request and how the numbers moved since the last one.
export default function BacklinksPage() {
  return <BacklinksView />;
}
