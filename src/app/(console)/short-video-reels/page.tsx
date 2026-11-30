import type { Metadata } from "next";
import { ReelStudio } from "@/components/short-reels/studio";

export const metadata: Metadata = { title: "Short Video Reels" };

// Short Video Reels: the studio workspace of the Tool Library tool.
export default function ShortVideoReelsPage() {
  return <ReelStudio />;
}
