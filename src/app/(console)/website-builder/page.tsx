import type { Metadata } from "next";
import { WebsitesHome } from "@/components/websites/websites-home";

export const metadata: Metadata = { title: "Website Builder" };

// My Websites: the list, with Create new website (blank, AI, templates).
export default function WebsiteBuilderPage() {
  return <WebsitesHome />;
}
