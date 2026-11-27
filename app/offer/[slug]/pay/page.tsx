"use client";

// The payment page of an offer. The slug is read in the browser (like the other dynamic pages), so the route can be prerendered without blocking.

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { OfferPayPage } from "@/components/offers/pay-page";

function Pay() {
  const params = useParams<{ slug: string }>();
  const slug = Array.isArray(params.slug) ? params.slug[0] : params.slug;
  return slug ? <OfferPayPage slug={decodeURIComponent(slug)} /> : null;
}

export default function Page() {
  return (
    <Suspense fallback={<div className="offer-pay"><p style={{ textAlign: "center", padding: "3rem" }}>Loading…</p></div>}>
      <Pay />
    </Suspense>
  );
}
