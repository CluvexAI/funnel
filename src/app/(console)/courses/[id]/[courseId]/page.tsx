"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { CourseEditor } from "@/components/courses/editor";

// useParams() is runtime-only URL data, so it must be read behind <Suspense>
// (Next.js cacheComponents: blocking-prerender-client-hook). Thin shell, real page inside.
export default function CourseEditorPage() {
  return (
    <Suspense fallback={<div className="skeleton" style={{ height: 240, borderRadius: "var(--radius-card)" }} />}>
      <CourseEditorInner />
    </Suspense>
  );
}

function CourseEditorInner() {
  const params = useParams();
  const id = typeof params?.id === "string" ? params.id : "";
  const courseId = typeof params?.courseId === "string" ? params.courseId : "";
  return id && courseId ? <CourseEditor academyId={id} courseId={courseId} key={courseId} /> : null;
}
