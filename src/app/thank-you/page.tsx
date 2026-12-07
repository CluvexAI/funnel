"use client";

import { Suspense, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { ThankYouView } from "@/components/funnel/thank-you-view";
import { magnetStateForSlug } from "@/components/funnel/presets";
import { useFunnel } from "@/components/funnel/storage";
import { useThankYouData } from "@/components/funnel/use-thank-you";

function ThankYouContent() {
  const params = useSearchParams();
  const slug = params.get("slug") ?? "";
  const { name, email } = useThankYouData(params.get("name") ?? "", params.get("email") ?? "");

  const defaults = useMemo(() => magnetStateForSlug(slug || "new-customer-offer"), [slug]);
  const saved = useFunnel(slug);
  const state = saved ?? defaults;

  return <ThankYouView state={state} mode="live" name={name} email={email} />;
}

export default function ThankYouPage() {
  return (
    <Suspense fallback={<div style={{ minHeight: "100vh", background: "#0b0613" }} />}>
      <ThankYouContent />
    </Suspense>
  );
}
