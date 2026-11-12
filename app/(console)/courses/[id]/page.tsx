"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { AcademyDashboard } from "@/components/courses/academy";

// useParams() is runtime-only URL data, so it must be read behind <Suspense>
// (Next.js cacheComponents: blocking-prerender-client-hook). Thin shell, real page inside.
export default function AcademyPage() {
  return (
    <Suspense fallback={<div className="skeleton" style={{ height: 240, borderRadius: "var(--radius-card)" }} />}>
      <AcademyPageInner />
    </Suspense>
  );
}

function AcademyPageInner() {
  const params = useParams();
  const id = typeof params?.id === "string" ? params.id : "";
  return id ? <AcademyDashboard id={id} key={id} /> : null;
}
