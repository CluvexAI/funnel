"use client";

import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { migrateDoc, type FunnelDoc } from "@/components/builder/model";
import { DocRenderer } from "@/components/builder/renderer";
import { PopupHost } from "@/components/builder/popup-runtime";
import { injectTrackingCode } from "@/components/builder/tracking";

/** The public page of a published website: the snapshot only. Unpublished or unknown names show "not available". */
export function PublicSite() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const wanted = useSearchParams().get("page");
  const [state, setState] = useState<{ name: string; doc: FunnelDoc } | null | undefined>(undefined);

  useEffect(() => {
    let off = false;
    fetch(`/api/site/${encodeURIComponent(String(slug ?? "").toLowerCase())}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { name?: string; doc?: unknown } | null) => {
        if (off) return;
        const doc = j?.doc ? migrateDoc(j.doc) : null;
        setState(doc ? { name: j?.name ?? "", doc } : null);
      })
      .catch(() => { if (!off) setState(null); });
    return () => { off = true; };
  }, [slug]);

  const tracking = state?.doc.tracking;
  useEffect(() => { if (tracking) return injectTrackingCode(tracking); }, [tracking]);
  useEffect(() => { if (state?.name) document.title = state.name; }, [state?.name]);

  if (state === undefined) return <div style={{ minHeight: "100vh" }} />;
  if (!state) return <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", fontFamily: "system-ui, sans-serif", textAlign: "center" }}><div><h1 style={{ fontSize: "1.4rem" }}>This website is not available</h1><p style={{ color: "#6b7280" }}>It may not be published yet.</p></div></div>;

  const { doc } = state;
  const page = doc.pages.find((p) => p.slug === wanted || p.id === wanted) ?? doc.pages.find((p) => p.id === doc.startPageId) ?? doc.pages[0];
  if (!page) return null;
  return (
    <>
      <DocRenderer tree={page.tree} global={doc.global} mode="live" pipelineId={doc.pipelineId} onNavigate={(pid) => { const t = doc.pages.find((p) => p.id === pid); if (t) router.push(`/site/${String(slug)}?page=${t.slug}`); }} />
      <PopupHost popups={page.popups} global={doc.global} mode="live" pipelineId={doc.pipelineId} />
    </>
  );
}
