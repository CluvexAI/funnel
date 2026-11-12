"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { WebinarEditor } from "@/components/webinars/editor";

// useParams() is runtime-only URL data, so it must be read behind <Suspense>
// (Next.js cacheComponents: blocking-prerender-client-hook). Thin shell, real page inside.
export default function WebinarEditorPage() {
  return (
    <Suspense fallback={<div className="skeleton" style={{ height: 240, borderRadius: "var(--radius-card)" }} />}>
      <WebinarEditorInner />
    </Suspense>
  );
}

function WebinarEditorInner() {
  const params = useParams();
  const id = typeof params?.id === "string" ? params.id : "";
  return id ? <WebinarEditor id={id} key={id} /> : null;
}
