"use client";

import { Suspense, useEffect, useMemo } from "react";
import Link from "next/link";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import { FunnelLanding } from "@/components/funnel/landing";
import { magnetStateForSlug } from "@/components/funnel/presets";
import { useFunnel, useFunnelResolved } from "@/components/funnel/storage";
import { useBuilderDoc, useBuilderResolved } from "@/components/builder/storage";
import { injectTrackingCode } from "@/components/builder/tracking";
import { DocRenderer } from "@/components/builder/renderer";
import { PopupHost } from "@/components/builder/popup-runtime";
import { AgentTicker } from "@/components/pipeline/agent";
import type { PageState } from "@/components/funnel/state";

function PublicFunnelContent() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const isPreview = searchParams.get("preview") === "true";

  const slug = typeof params?.slug === "string" ? params.slug : "new-customer-offer";

  const defaults: PageState = useMemo(() => magnetStateForSlug(slug), [slug]);
  const saved = useFunnel(slug);
  const state = saved ?? defaults;
  const funnelResolved = useFunnelResolved(slug);
  const builderResolved = useBuilderResolved(slug);

  // Count one view per browser tab session for the owner's Analytics (never for the owner's preview).
  useEffect(() => {
    if (isPreview || !slug) return;
    const mark = `cx:lmv:${slug}`;
    try {
      if (window.sessionStorage.getItem(mark)) return;
      window.sessionStorage.setItem(mark, "1");
    } catch { /* storage unavailable: the server still allows one view per address per 30 minutes */ }
    void fetch(`/api/lead-magnets/${encodeURIComponent(slug)}/view`, { method: "POST", keepalive: true }).catch(() => undefined);
  }, [isPreview, slug]);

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

  // Builder documents take precedence: pages built in the visual builder render
  // through the shared renderer (plan §7.2 editor/runtime parity).
  const builderDoc = useBuilderDoc(slug);
  const requestedPage = searchParams.get("page");
  const builderPage =
    builderDoc?.pages.find((p) => p.slug === requestedPage || p.id === requestedPage) ??
    builderDoc?.pages.find((p) => p.id === builderDoc.startPageId) ??
    builderDoc?.pages[0] ??
    null;

  // Tracking snippets (plan §5.11) run on live views only — Preview is sandboxed
  // so owner test visits never fire real pixels.
  const tracking = builderDoc?.tracking;
  useEffect(() => {
    if (!tracking || isPreview) return;
    // The server already put the header code into the HTML (layout.tsx): injecting it again would count every page view twice.
    const serverHasHeader = !!document.getElementById("cx-server-pixel");
    return injectTrackingCode(serverHasHeader ? { ...tracking, header: "" } : tracking);
  }, [tracking, isPreview]);

  // Guided-editor funnels: base pixel on the opt-in page (live views only, like builder funnels).
  const guidedBase = builderDoc ? "" : state.trackingBase ?? "";
  useEffect(() => {
    if (!guidedBase.trim() || isPreview || document.getElementById("cx-server-pixel")) return;
    return injectTrackingCode({ header: guidedBase, footer: "" });
  }, [guidedBase, isPreview]);

  // Hold a blank page until we know which design is real, so a visitor never sees the preset first and the
  // published page second.
  if (!(funnelResolved && builderResolved)) {
    return <div style={{ minHeight: "100vh", background: "var(--bg-base)" }} />;
  }

  if (builderDoc && builderPage) {
    return (
      <>
        {banner}
        <DocRenderer
          tree={builderPage.tree}
          global={builderDoc.global}
          mode="live"
          pipelineId={builderDoc.pipelineId}
          onNavigate={(pageId) => {
            const target = builderDoc.pages.find((p) => p.id === pageId);
            if (target) router.push(`/f/${slug}?page=${target.slug}`);
          }}
        />
        {/* Page popups — fired per their triggers, stacked by priority order. */}
        <PopupHost popups={builderPage.popups} global={builderDoc.global} mode="live" pipelineId={builderDoc.pipelineId} />
        {footer}
        <AgentTicker />
      </>
    );
  }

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
