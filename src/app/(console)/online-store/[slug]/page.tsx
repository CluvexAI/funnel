"use client";

// Apps → Online Store → one store ("Your Store"). See components/online-store/store-home.tsx.
import { useParams } from "next/navigation";
import { Suspense } from "react";
import { StoreHome } from "@/components/online-store/store-home";

function Inner() {
  const { slug } = useParams<{ slug: string }>();
  return <StoreHome slug={slug} />;
}

export default function OnlineStorePage() {
  return <Suspense fallback={<p style={{ color: "var(--text-muted)" }}>Opening your store…</p>}><Inner /></Suspense>;
}
