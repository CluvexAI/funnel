import type { Metadata } from "next";
import { ContentStudio } from "@/components/seo-geo/content-studio";

export const metadata: Metadata = { title: "Content Creation" };

// Write a page or article that search and AI can quote, from facts the owner gives.
export default function ContentCreationPage() {
  return <ContentStudio />;
}
