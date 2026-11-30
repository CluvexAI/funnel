"use client";

// Inspector control for the Digital Products elements: choose which of the seller's own products the element sells.
import { useEffect, useState } from "react";
import type { SellerProduct } from "@/lib/digital-products/shared";

export function ProductPicker({ value, onChange, style }: { value: string; onChange: (id: string) => void; style: React.CSSProperties }) {
  const [products, setProducts] = useState<SellerProduct[] | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/digital-products/products", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => { if (live) setProducts(d.ok ? d.products : []); })
      .catch(() => { if (live) setProducts([]); });
    return () => { live = false; };
  }, []);
  const chosen = products?.find((p) => p.id === value);
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <select style={style} value={value} onChange={(e) => onChange(e.target.value)} aria-label="Digital product">
        <option value="">{products === null ? "Loading…" : products.length ? "Choose a product…" : "No products yet"}</option>
        {(products ?? []).map((p) => <option key={p.id} value={p.id}>{p.title}{p.status === "live" ? "" : " (draft)"}</option>)}
      </select>
      {chosen && chosen.status !== "live" ? <div style={{ fontSize: "0.68rem", color: "#f59e0b" }}>This product is a draft. Publish it under Digital Products so visitors can buy it.</div> : null}
      {value && products && !chosen ? <div style={{ fontSize: "0.68rem", color: "#f87171" }}>This product no longer exists.</div> : null}
      <a href="/digital-products" target="_blank" rel="noopener noreferrer" style={{ fontSize: "0.7rem", color: "var(--accent-light, var(--accent))" }}>Create or edit products ↗</a>
    </div>
  );
}
