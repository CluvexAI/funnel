"use client";

// /shop/:slug/poster — the printable shop QR poster (A4). Shows the same poster
// that "Download poster" saves as a PNG: store name, QR for the shop link,
// steps and the link. `?print=1` opens the print dialog automatically.

import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { fetchShop } from "@/components/client-portals/api";
import { downloadPoster, renderPosterBlob } from "@/lib/client-portals/poster";

export default function ShopPosterPage() {
  return (
    <Suspense fallback={<div style={{ minHeight: "100vh", background: "#F1F5F9" }} />}>
      <ShopPosterInner />
    </Suspense>
  );
}

function ShopPosterInner() {
  const params = useParams<{ slug: string }>();
  const search = useSearchParams();
  const slug = typeof params?.slug === "string" ? params.slug : "";
  const autoPrint = search.get("print") === "1";
  const [name, setName] = useState("");
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shopUrl, setShopUrl] = useState("");

  useEffect(() => {
    if (!slug) return;
    let objectUrl: string | null = null;
    let cancelled = false;
    (async () => {
      try {
        const { catalog } = await fetchShop(slug);
        const url = `${window.location.origin}/shop/${slug}`;
        const blob = await renderPosterBlob({ businessName: catalog.businessName, shopUrl: url, primary: catalog.theme.primary });
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setName(catalog.businessName);
        setShopUrl(url);
        setSrc(objectUrl);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not build the poster.");
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [slug]);

  useEffect(() => {
    if (src && autoPrint) {
      const t = setTimeout(() => window.print(), 400);
      return () => clearTimeout(t);
    }
  }, [src, autoPrint]);

  return (
    <div style={{ minHeight: "100vh", background: "#E2E8F0", padding: "1.25rem", boxSizing: "border-box" }}>
      <style>{`
        @page { size: A4; margin: 0; }
        @media print {
          html, body { background: #fff !important; }
          .poster-bar { display: none !important; }
          .poster-wrap { padding: 0 !important; }
          .poster-img { box-shadow: none !important; width: 210mm !important; max-width: none !important; }
        }
      `}</style>
      <div className="poster-bar" style={{ maxWidth: 560, margin: "0 auto 1rem", display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button
          type="button"
          disabled={!src}
          onClick={() => void downloadPoster({ businessName: name, shopUrl }, `${slug}-poster`)}
          style={{ background: "#2563EB", color: "#fff", border: "none", borderRadius: 10, padding: "0.6rem 1.1rem", fontWeight: 700, cursor: "pointer", opacity: src ? 1 : 0.5 }}
        >
          ⬇ Download PNG
        </button>
        <button
          type="button"
          disabled={!src}
          onClick={() => window.print()}
          style={{ background: "#fff", color: "#0F172A", border: "1px solid #0F172A", borderRadius: 10, padding: "0.6rem 1.1rem", fontWeight: 700, cursor: "pointer", opacity: src ? 1 : 0.5 }}
        >
          🖨 Print / Save as PDF
        </button>
        <button type="button" onClick={() => window.history.back()} style={{ background: "none", color: "#475569", border: "none", fontWeight: 600, cursor: "pointer" }}>
          ← Back
        </button>
      </div>
      <div className="poster-wrap" style={{ display: "flex", justifyContent: "center" }}>
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className="poster-img"
            src={src}
            alt={`${name} shop QR poster`}
            style={{ width: "100%", maxWidth: 560, height: "auto", background: "#fff", boxShadow: "0 20px 60px rgba(15,23,42,0.25)" }}
          />
        ) : (
          <div style={{ color: error ? "#B91C1C" : "#64748B", fontSize: "0.9rem", padding: "3rem 0" }}>
            {error ?? "Building your poster…"}
          </div>
        )}
      </div>
    </div>
  );
}
