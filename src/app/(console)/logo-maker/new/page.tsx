import type { Metadata } from "next";
import { Suspense } from "react";
import { LogoWizard } from "@/components/logos/wizard";

export const metadata: Metadata = { title: "Create a logo" };

// Name, Icon, Layout, then the editor. The wizard reads ?name= in the browser, so it sits in Suspense.
export default function NewLogoPage() {
  return (
    <Suspense fallback={null}>
      <LogoWizard />
    </Suspense>
  );
}
