"use client";

// /shop/:slug/poster — the printable install poster (CP-14): business name, QR code
// and instructions. Print → save as PDF/PNG for tables, windows and packaging.

import { Suspense, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { fetchShop } from "@/components/client-portals/api";
import { qrImageUrl } from "@/lib/client-portals/pwa";
import type { ShopCatalog } from "@/lib/client-portals/shop";

// useParams() is URL data and can't be prerendered — stream it behind <Suspense>
// (Next.js 16 cacheComponents: blocking-prerender-client-hook).
export default function ShopPosterPage() {
  return (
    <Suspense fallback={<div style={{ minHeight: "100vh", background: "#0A0A0F" }} />}>
      <ShopPosterInner />
    </Suspense>
  );
}

function ShopPosterInner() {
  const params = useParams<{ slug: string }>();
  const slug = typeof params?.slug === "string" ? params.slug : "";
  const [catalog, setCatalog] = useState<ShopCatalog | null>(null);

  useEffect(() => {
    if (!slug) return;
    fetchShop(slug)
      .then((res) => setCatalog(res.catalog))
      .catch(() => setCatalog(null));
  }, [slug]);

  // Render the same relative path on the server and the first client render,
  // then resolve the absolute origin after mount to avoid a hydration mismatch.
  const [origin, setOrigin] = useState<string | null>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const installUrl = `${origin ?? ""}/shop/${slug}`;

  return (
    <div style={{ minHeight: "100vh", background: "#0A0A0F", padding: "1.5rem" }}>
      <style>{`
        @media print {
          body { background: #fff !important; }
          .poster-no-print { display: none !important; }
          .poster-sheet { box-shadow: none !important; border: none !important; }
        }
      `}</style>

      <div className="poster-no-print" style={{ maxWidth: 520, margin: "0 auto 1.15rem", display: "flex", gap: "0.6rem" }}>
        <button type="button" className="btn-primary" onClick={() => window.print()}>🖨 Print / Save as PDF</button>
        <button type="button" className="btn-secondary" onClick={() => window.history.back()}>← Back</button>
      </div>

      <div
        className="poster-sheet"
        style={{
          maxWidth: 520,
          margin: "0 auto",
          background: "linear-gradient(160deg, #14141C 0%, #0D0D14 100%)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-lg)",
          padding: "2.5rem 2rem",
          textAlign: "center",
          boxShadow: "0 30px 80px rgba(0,0,0,0.6)",
        }}
      >
        <div style={{ fontSize: "0.72rem", letterSpacing: "0.22em", textTransform: "uppercase", color: catalog?.theme.primary ?? "#EC4899", fontWeight: 800 }}>
          Scan · Order · Enjoy
        </div>
        <div style={{ fontSize: "1.85rem", fontWeight: 800, color: "#fff", marginTop: "0.85rem", lineHeight: 1.2 }}>
          {catalog?.businessName ?? "…"}
        </div>
        <div style={{ fontSize: "0.92rem", color: "#94A3B8", marginTop: "0.55rem" }}>
          Browse our menu &amp; order online — install our app for faster re-orders.
        </div>

        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={qrImageUrl(installUrl, 360)}
          alt="Scan to open the shop"
          style={{ width: 260, height: 260, marginTop: "1.75rem", background: "#fff", padding: 14, borderRadius: 18 }}
        />

        <ol style={{ textAlign: "left", maxWidth: 320, margin: "1.75rem auto 0", color: "#CBD5E1", fontSize: "0.88rem", lineHeight: 2, paddingLeft: "1.25rem" }}>
          <li>Open your camera and scan the code</li>
          <li>Browse the menu and add items to your cart</li>
          <li>Tap “Add to Home Screen” to install our app</li>
        </ol>

        <div style={{ marginTop: "1.9rem", fontSize: "0.72rem", color: "#64748B", wordBreak: "break-all" }}>{installUrl}</div>
      </div>
    </div>
  );
}
