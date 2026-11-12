"use client";

import { useEffect } from "react";

/** Counts one view per visit (the server de-duplicates per visitor address). */
export function ViewBeacon({ slug }: { slug: string }) {
  useEffect(() => {
    fetch(`/api/bio/${encodeURIComponent(slug)}/view`, { method: "POST", keepalive: true }).catch(() => { /* views are best effort */ });
  }, [slug]);
  return null;
}
