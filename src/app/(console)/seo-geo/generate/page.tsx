import type { Metadata } from "next";
import { Suspense } from "react";
import { RankGenerator } from "@/components/seo-geo/rank-generator";

export const metadata: Metadata = { title: "Keyword and ranking copy generator" };

// Money keywords plus title, headline, sub-headline, meta title, meta description and the other on-page parameters that affect ranking.
export default function GeneratePage() {
  return (
    <Suspense fallback={null}>
      <RankGenerator />
    </Suspense>
  );
}
