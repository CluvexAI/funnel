import type { Metadata } from "next";
import { Suspense } from "react";
import { LogoEditorRoute } from "@/components/logos/logo-editor-route";

export const metadata: Metadata = { title: "Edit logo" };

export default function EditLogoPage() {
  return (
    <Suspense fallback={null}>
      <LogoEditorRoute />
    </Suspense>
  );
}
