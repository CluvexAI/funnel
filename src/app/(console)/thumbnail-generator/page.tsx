import type { Metadata } from "next";
import { ThumbnailsHome } from "@/components/thumbnails/thumbnails-home";

export const metadata: Metadata = { title: "Thumbnail Generator" };

// My thumbnails: the list, with Create thumbnails.
export default function ThumbnailGeneratorPage() {
  return <ThumbnailsHome />;
}
