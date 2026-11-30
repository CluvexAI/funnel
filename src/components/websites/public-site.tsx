"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import type { FunnelDoc } from "@/components/builder/model";
import { DocRenderer } from "@/components/builder/renderer";
import { PopupHost } from "@/components/builder/popup-runtime";
import { injectTrackingCode } from "@/components/builder/tracking";

/**
 * One page of a published website. The server sends the page's finished HTML (so search engines and AI crawlers that run no JavaScript can read it);
 * this component then takes over in the browser for popups, forms, tracking and moving between pages.
 * `navBase` is "" on the site's own domain and "/site/<name>" on the platform address.
 */
export function PublicSite({ doc, pageId, navBase }: { doc: FunnelDoc; pageId: string; navBase: string }) {
  const router = useRouter();
  const tracking = doc.tracking;
  useEffect(() => { if (tracking) return injectTrackingCode(tracking); }, [tracking]);

  const page = doc.pages.find((p) => p.id === pageId) ?? doc.pages[0];
  if (!page) return null;
  const go = (pid: string) => {
    const t = doc.pages.find((p) => p.id === pid);
    if (!t) return;
    router.push(t.id === doc.startPageId ? navBase || "/" : `${navBase}/${t.slug}`);
  };
  return (
    <>
      <DocRenderer tree={page.tree} global={doc.global} mode="live" pipelineId={doc.pipelineId} onNavigate={go} />
      <PopupHost popups={page.popups} global={doc.global} mode="live" pipelineId={doc.pipelineId} />
    </>
  );
}
