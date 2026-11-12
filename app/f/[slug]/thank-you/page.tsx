"use client";

import { Suspense, use, useEffect, useMemo } from "react";
import { injectTrackingCode } from "@/components/builder/tracking";
import { useSearchParams } from "next/navigation";
import { ThankYouView } from "@/components/funnel/thank-you-view";
import { AccentScope } from "@/components/funnel/accent-scope";
import { magnetStateForSlug } from "@/components/funnel/presets";
import { useFunnel } from "@/components/funnel/storage";

function ThankYouContent({ slug }: { slug: string }) {
  const params = useSearchParams();
  const name = params.get("name") ?? "";
  const email = params.get("email") ?? "";

  const defaults = useMemo(() => magnetStateForSlug(slug || "new-customer-offer"), [slug]);
  const saved = useFunnel(slug);
  const state = saved ?? defaults;

  // Base pixel + every event pixel fire here — the conversion moment.
  const base = state.trackingBase ?? "";
  const eventCode = (state.trackingEvents ?? []).map((e) => e.code).filter((c) => c.trim()).join("\n");
  useEffect(() => {
    if (!base.trim() && !eventCode.trim()) return;
    return injectTrackingCode({ header: [base, eventCode].filter((c) => c.trim()).join("\n"), footer: "" });
  }, [base, eventCode]);

  return (
    <AccentScope state={state}>
      <ThankYouView state={state} mode="live" name={name} email={email} />
    </AccentScope>
  );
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
