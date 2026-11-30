"use client";

// Control Center: edit one reseller offer page (writing, design, live preview). Admin accounts only: the proxy refuses everyone else.
// The id is read on the client (like the other dynamic console pages), so the route can be prerendered without blocking.

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { OfferEditor } from "@/components/control/offer-editor/editor";

function Editor() {
  const params = useParams<{ id: string }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  return id ? <OfferEditor id={decodeURIComponent(id)} /> : null;
}

export default function Page() {
  return (
    <Suspense fallback={<p style={{ color: "var(--text-muted)" }}>Loading…</p>}>
      <Editor />
    </Suspense>
  );
}
