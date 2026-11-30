"use client";

import { Suspense, use } from "react";
import { BuilderContent } from "@/components/builder/editor-shell";

// The lead-magnet page builder. The editor itself lives in components/builder/editor-shell.tsx so websites can use it too.
export default function BuilderPage(props: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<div style={{ minHeight: "60vh" }} />}>
      <BuilderShell params={props.params} />
    </Suspense>
  );
}

function BuilderShell({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <BuilderContent magnetId={id} />;
}
