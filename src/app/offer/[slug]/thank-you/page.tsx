"use client";

// Page 3 of an offer's funnel: the thank-you page. The slug is read in the browser (like the other dynamic pages), so the route can be prerendered without blocking.

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { OfferThanksPage } from "@/components/offers/thanks-page";

function Thanks() {
  const params = useParams<{ slug: string }>();
  const slug = Array.isArray(params.slug) ? params.slug[0] : params.slug;
  return slug ? <OfferThanksPage slug={decodeURIComponent(slug)} /> : null;
}

export default function Page() {
  return (
    <Suspense fallback={<p style={{ textAlign: "center", padding: "3rem" }}>Loading…</p>}>
      <Thanks />
    </Suspense>
  );
}
