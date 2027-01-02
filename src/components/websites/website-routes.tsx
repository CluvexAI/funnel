"use client";

import Link from "next/link";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { migrateDoc, type FunnelDoc } from "@/components/builder/model";
import { DocRenderer } from "@/components/builder/renderer";
import { PopupHost } from "@/components/builder/popup-runtime";
import { WebsiteEditor } from "./website-editor";

/** Reads the website id in the browser, so the page itself needs no request data while it is prerendered. */
export function WebsiteEditorRoute() {
  const { id } = useParams<{ id: string }>();
  const query = useSearchParams();
  return <WebsiteEditor id={String(id ?? "")} pageId={query.get("page") ?? undefined} funnelId={query.get("funnel") ?? undefined} />;
}

/** Draft preview for the owner: renders the working copy (the public page only ever shows the published copy). */
export function WebsitePreviewRoute() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const wanted = useSearchParams().get("page");
  const [doc, setDoc] = useState<FunnelDoc | null | undefined>(undefined);
  useEffect(() => {
    let off = false;
    fetch(`/api/websites/${encodeURIComponent(String(id ?? ""))}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { site?: { doc: unknown } } | null) => { if (!off) setDoc(j?.site ? migrateDoc(j.site.doc) : null); })
      .catch(() => { if (!off) setDoc(null); });
    return () => { off = true; };
  }, [id]);
  if (doc === undefined) return <div style={{ minHeight: "100vh" }} />;
  if (!doc) return <div style={{ minHeight: "60vh", display: "grid", placeItems: "center" }}>Website not found. <Link href="/website-builder" style={{ color: "var(--accent)", marginLeft: 8 }}>Back</Link></div>;
  const page = doc.pages.find((p) => p.slug === wanted || p.id === wanted) ?? doc.pages.find((p) => p.id === doc.startPageId) ?? doc.pages[0];
  return (
    <>
      <div style={{ background: "#F59E0B", color: "#000", padding: "0.5rem 1rem", fontSize: "0.8rem", fontWeight: 700, textAlign: "center" }}>
        👁 DRAFT PREVIEW. Visitors only see what you publish. <Link href={`/website-builder/${String(id)}/editor`} style={{ color: "#000", textDecoration: "underline", marginLeft: 8 }}>Back to editor</Link>
      </div>
      <DocRenderer tree={page.tree} global={doc.global} mode="preview" pipelineId={doc.pipelineId} onNavigate={(pid) => { const t = doc.pages.find((p) => p.id === pid); if (t) router.push(`/website-builder/${String(id)}/preview?page=${t.slug}`); }} />
      <PopupHost popups={page.popups} global={doc.global} mode="preview" pipelineId={doc.pipelineId} />
    </>
  );
}
