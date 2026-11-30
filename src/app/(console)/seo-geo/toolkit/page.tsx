import type { Metadata } from "next";
import { Suspense } from "react";
import { Toolkit } from "@/components/seo-geo/toolkit";

export const metadata: Metadata = { title: "Optimization toolkit" };

// Keyword list, AI visibility tracker, links workspace, and the brand brief and named experts, for one website.
export default function ToolkitPage() {
  return (
    <Suspense fallback={null}>
      <Toolkit />
    </Suspense>
  );
}
