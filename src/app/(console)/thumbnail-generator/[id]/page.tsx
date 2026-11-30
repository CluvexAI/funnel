import type { Metadata } from "next";
import { Suspense } from "react";
import { ThumbnailStudioRoute } from "@/components/thumbnails/studio-route";

export const metadata: Metadata = { title: "Thumbnails" };

// The project id is read in the browser (useParams), so this page needs no request data and can be prerendered.
export default function ThumbnailStudioPage() {
  return (
    <Suspense fallback={null}>
      <ThumbnailStudioRoute />
    </Suspense>
  );
}
