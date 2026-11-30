"use client";

// A seller's public digital store. Like the other public pages (shop, course, webinar, pay) it loads its data from a public API
// route instead of rendering on the server, so there is no server-rendered page to block or time.
import { Suspense, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { StoreFront } from "@/components/digital-products/storefront";
import type { PublicProduct, PublicStore } from "@/lib/digital-products/shared";

type State = { status: "loading" } | { status: "missing" } | { status: "ready"; store: PublicStore; products: PublicProduct[] };

function StoreContent() {
  const { slug } = useParams<{ slug: string }>();
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let live = true;
    fetch(`/api/s/${encodeURIComponent(slug)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => { if (live) setState(d.ok ? { status: "ready", store: d.store, products: d.products } : { status: "missing" }); })
      .catch(() => { if (live) setState({ status: "missing" }); });
    return () => { live = false; };
  }, [slug]);

  useEffect(() => { if (state.status === "ready") document.title = state.store.headline || state.store.name; }, [state]);

  if (state.status === "loading") return <div style={{ minHeight: "100vh", background: "#0a0a0f" }} />;
  if (state.status === "missing") {
    return (
      <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#0a0a0f", color: "#f3f2ff", fontFamily: "system-ui,sans-serif", textAlign: "center", padding: 24 }}>
        <div><h1 style={{ fontSize: 22, margin: "0 0 6px" }}>This store isn&apos;t available</h1><p style={{ margin: 0, color: "#9ca3af" }}>It may be unpublished, or the address is wrong.</p></div>
      </main>
    );
  }
  return <main><StoreFront store={state.store} products={state.products} mode="live" /></main>;
}

export default function PublicStorePage() {
  return <Suspense fallback={<div style={{ minHeight: "100vh", background: "#0a0a0f" }} />}><StoreContent /></Suspense>;
}
