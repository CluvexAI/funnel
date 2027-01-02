import type { Metadata } from "next";
import { Suspense } from "react";
import { FunnelRoute } from "@/components/websites/funnels/funnel-shell";

export const metadata: Metadata = { title: "Funnel" };

export default function FunnelPage() {
  return (
    <Suspense fallback={null}>
      <FunnelRoute />
    </Suspense>
  );
}
