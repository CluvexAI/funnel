import type { Metadata } from "next";
import { Suspense } from "react";
import { TechnicalWorkbench } from "@/components/seo-geo/technical-workbench";

export const metadata: Metadata = { title: "Technical workbench" };

// robots.txt builder, llms.txt wizard and the AI bot access test.
export default function TechnicalPage() {
  return (
    <Suspense fallback={null}>
      <TechnicalWorkbench />
    </Suspense>
  );
}
