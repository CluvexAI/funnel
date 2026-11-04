"use client";

import { AdsPortal } from "@/components/ai-ads/portal";

export default function AiAdsPage() {
  return (
    <>
      <div className="page-header animate-fade-up">
        <h1 className="page-title">AI Ads Portal</h1>
        <p className="page-subtitle">
          Connect Facebook &amp; Google Ads — launch, manage and analyze campaigns in a few clicks
        </p>
      </div>
      <div className="animate-fade-up animate-delay-100">
        <AdsPortal />
      </div>
    </>
  );
}
