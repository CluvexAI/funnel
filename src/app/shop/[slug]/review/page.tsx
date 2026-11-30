"use client";

// /shop/:slug/review — the PUBLIC "Rate your experience" page owners share with
// customers (QR, WhatsApp, receipts). Two steps: rate + write here, then the
// review is copied and Google's own review dialog opens for the store's
// connected Business Profile. Uses only the public shop catalog.

import { Suspense, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { fetchShop } from "@/components/client-portals/api";
import { GoogleReviewFlow } from "@/components/client-portals/google-review-flow";

export default function ShopReviewPage() {
  return (
    <Suspense fallback={<Shell />}>
      <ShopReviewInner />
    </Suspense>
  );
}

function Shell({ children }: { children?: React.ReactNode }) {
  return (
    <main
      style={{
        minHeight: "100dvh",
        background: "radial-gradient(120% 80% at 50% 0%, #1E293B 0%, #0B1120 70%)",
        display: "grid",
        placeItems: "center",
        padding: "1.5rem 1rem",
        boxSizing: "border-box",
      }}
    >
      {children}
    </main>
  );
}

function ShopReviewInner() {
  const params = useParams<{ slug: string }>();
  const slug = typeof params?.slug === "string" ? params.slug : "";
  const [state, setState] = useState<
    { status: "loading" } | { status: "error"; message: string } | { status: "ready"; name: string; url: string | null }
  >({ status: "loading" });

  useEffect(() => {
    if (!slug) return;
    fetchShop(slug)
      .then(({ catalog }) => setState({ status: "ready", name: catalog.businessName, url: catalog.googleReviewUrl }))
      .catch((e: Error) => setState({ status: "error", message: e.message || "Store not found." }));
  }, [slug]);

  if (state.status === "loading") {
    return (
      <Shell>
        <div style={{ color: "#94A3B8", fontSize: "0.85rem" }}>Loading…</div>
      </Shell>
    );
  }
  if (state.status === "error") {
    return (
      <Shell>
        <div style={{ color: "#CBD5E1", fontSize: "0.9rem", textAlign: "center" }}>{state.message}</div>
      </Shell>
    );
  }

  return (
    <Shell>
      <div style={{ width: "100%", maxWidth: 400 }}>
        <div style={{ textAlign: "center", color: "#E2E8F0", fontWeight: 800, fontSize: "1.1rem", marginBottom: "0.9rem" }}>
          {state.name}
        </div>
        <GoogleReviewFlow businessName={state.name} reviewUrl={state.url} />
      </div>
    </Shell>
  );
}
