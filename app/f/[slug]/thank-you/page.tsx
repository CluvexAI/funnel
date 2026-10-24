"use client";

import { Suspense, use, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { ThankYouView } from "@/components/funnel/thank-you-view";
import { magnetStateForSlug } from "@/components/funnel/presets";
import { useFunnel } from "@/components/funnel/storage";

function ThankYouContent({ slug }: { slug: string }) {
  const params = useSearchParams();
  const name = params.get("name") ?? "";
  const email = params.get("email") ?? "";

  const defaults = useMemo(() => magnetStateForSlug(slug || "new-customer-offer"), [slug]);
  const saved = useFunnel(slug);
  const state = saved ?? defaults;

  return <ThankYouView state={state} mode="live" name={name} email={email} />;
}

function ThankYouShell({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return <ThankYouContent slug={slug} />;
}

export default function SlugThankYouPage({ params }: { params: Promise<{ slug: string }> }) {
  return (
    <Suspense fallback={<div style={{ minHeight: "100vh", background: "#0b0613" }} />}>
      <ThankYouShell params={params} />
    </Suspense>
  );
}
