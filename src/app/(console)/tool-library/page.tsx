import type { Metadata } from "next";
import { Suspense } from "react";
import { ToolLibraryDashboard } from "@/components/tool-library/tool-library-dashboard";

export const metadata: Metadata = { title: "Tool Library" };

// Tool Library: the Tools tab (default) and My Clients (?tab=clients). The My Clients add-on switch is enforced by its API.
export default function ToolLibraryPage() {
  return (
    <Suspense fallback={null}>
      <ToolLibraryDashboard />
    </Suspense>
  );
}
