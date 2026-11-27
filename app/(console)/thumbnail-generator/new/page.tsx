import type { Metadata } from "next";
import { ThumbnailWizard } from "@/components/thumbnails/wizard";

export const metadata: Metadata = { title: "Create thumbnails" };

// Video, Look, Generate.
export default function NewThumbnailPage() {
  return <ThumbnailWizard />;
}
