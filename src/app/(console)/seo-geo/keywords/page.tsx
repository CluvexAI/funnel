import type { Metadata } from "next";
import { KeywordResearch } from "@/components/seo-geo/keyword-research";

export const metadata: Metadata = { title: "Keyword Research | SEO, AEO & GEO Optimizer" };

// Search a keyword: its volume, difficulty, cost per click and competition, and a table of keyword ideas to filter, save and export.
export default function KeywordResearchPage() {
  return <KeywordResearch />;
}
