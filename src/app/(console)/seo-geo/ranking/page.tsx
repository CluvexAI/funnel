import type { Metadata } from "next";
import { RankTracker } from "@/components/seo-geo/rank-tracker";

export const metadata: Metadata = { title: "Rank Tracking | SEO, AEO & GEO Optimizer" };

// Log where a website ranks for its keywords and watch the position move.
export default function RankingPage() {
  return <RankTracker />;
}
