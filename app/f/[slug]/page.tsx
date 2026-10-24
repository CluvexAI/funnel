"use client";

import { Suspense, useMemo } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { FunnelLanding } from "@/components/funnel/landing";
import { magnetStateForSlug } from "@/components/funnel/presets";
import { useFunnel } from "@/components/funnel/storage";
import { AgentTicker } from "@/components/pipeline/agent";
import type { PageState } from "@/components/funnel/state";

function PublicFunnelContent() {
  const params = useParams();
  const searchParams = useSearchParams();
  const isPreview = searchParams.get("preview") === "true";

  const slug = typeof params?.slug === "string" ? params.slug : "new-customer-offer";

  const defaults: PageState = useMemo(() => magnetStateForSlug(slug), [slug]);
  const saved = useFunnel(slug);
  const state = saved ?? defaults;

  const footer = (
    <footer
      style={{
        padding: "1.5rem 2rem",
        textAlign: "center",
        fontSize: "0.75rem",
        color: "var(--text-muted)",
        borderTop: "1px solid var(--border)",
        position: "relative",
        zIndex: 10,
      }}
    >
      © {new Date().getFullYear()} Cluvex Digital Solutions. All rights reserved.
    </footer>
  );

  const banner = isPreview ? (
    <div
      style={{
        background: "#F59E0B",
        color: "#000",
        padding: "0.5rem 1rem",
        fontSize: "0.8rem",
        fontWeight: 700,
        textAlign: "center",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: "0.5rem",
        zIndex: 50,
        position: "relative",
      }}
    >
      <span>👁 PREVIEW MODE — This is how your live audience sees your lead magnet funnel.</span>
      <Link
        href="/lead-magnets"
        style={{ color: "#000", textDecoration: "underline", marginLeft: "0.5rem" }}
      >
        Return to Dashboard
      </Link>
    </div>
  ) : undefined;

  return (
    <>
      <FunnelLanding state={state} mode="live" banner={banner} footer={footer} />
      <AgentTicker />
    </>
  );
}

export default function PublicFunnelPage() {
  return (
    <Suspense fallback={<div style={{ minHeight: "100vh", background: "var(--bg-base)" }} />}>
      <PublicFunnelContent />
    </Suspense>
  );
}
