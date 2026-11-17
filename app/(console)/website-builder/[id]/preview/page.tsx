import type { Metadata } from "next";
import { Suspense } from "react";
import { WebsitePreviewRoute } from "@/components/websites/website-routes";

export const metadata: Metadata = { title: "Website preview" };

export default function WebsitePreviewPage() {
  return (
    <Suspense fallback={null}>
      <WebsitePreviewRoute />
    </Suspense>
  );
}
