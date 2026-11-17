import type { Metadata } from "next";
import { Suspense } from "react";
import { WebsiteEditorRoute } from "@/components/websites/website-routes";

export const metadata: Metadata = { title: "Website editor" };

export default function WebsiteEditorPage() {
  return (
    <Suspense fallback={null}>
      <WebsiteEditorRoute />
    </Suspense>
  );
}
