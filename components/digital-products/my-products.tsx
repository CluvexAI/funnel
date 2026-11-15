"use client";

// "My products" tab: the seller's own digital products, with Create / Edit / Delete.
import { useCallback, useEffect, useState } from "react";
import { ProductForm } from "./product-form";
import { formatPrice } from "./checkout";
import type { SellerProduct } from "@/lib/digital-products/shared";

export function MyProducts() {
  const [products, setProducts] = useState<SellerProduct[] | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<SellerProduct | "new" | null>(null);

  const load = useCallback(() => {
    fetch("/api/digital-products/products", { cache: "no-store" }).then((r) => r.json())
      .then((d) => { if (d.ok) setProducts(d.products); else setError(String(d.error ?? "Could not load products.")); })
      .catch(() => setError("Could not load products."));
  }, []);
  useEffect(() => { load(); }, [load]);

  const remove = async (p: SellerProduct) => {
    if (!window.confirm(`Delete "${p.title}" and its files? Past orders are kept, but buyers lose access to the files.`)) return;
    await fetch(`/api/digital-products/products/${p.id}`, { method: "DELETE" }).catch(() => undefined);
    load();
  };

  if (editing) return <ProductForm product={editing === "new" ? null : editing} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />;
  if (error) return <div className="card" role="alert">{error}</div>;
  if (products === null) return <p style={{ color: "var(--text-muted)" }}>Loading…</p>;

  return (
    <div style={{ display: "grid", gap: "0.9rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--text-muted)" }}>Sell eBooks, templates and downloads from your Lead Magnet pages. Add one in the page builder under Quick Add → Digital Products.</p>
        <button type="button" className="btn-primary" style={{ fontSize: "0.85rem" }} onClick={() => setEditing("new")}>＋ Create product</button>
      </div>
      {!products.length ? (
        <div className="card" style={{ textAlign: "center", padding: "2.5rem" }}>
          <h2 style={{ fontSize: "1rem", fontWeight: 700 }}>No digital products yet</h2>
          <p style={{ fontSize: "0.82rem", color: "var(--text-muted)", margin: "0.4rem 0 1rem" }}>Create your first product, upload the file and set a price.</p>
          <button type="button" className="btn-primary" onClick={() => setEditing("new")}>Create product</button>
        </div>
      ) : (
        <div style={{ display: "grid", gap: "0.85rem", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))" }}>
          {products.map((p) => (
            <article key={p.id} className="card" style={{ padding: 0, overflow: "hidden", display: "flex", flexDirection: "column" }}>
              {p.coverUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={p.coverUrl} alt={p.title} loading="lazy" style={{ width: "100%", height: 140, objectFit: "cover", background: "var(--bg-hover)" }} /> : <div style={{ height: 140, background: "var(--bg-hover)", display: "grid", placeItems: "center", fontSize: "2rem" }} aria-hidden="true">📘</div>}
              <div style={{ padding: "0.8rem", display: "grid", gap: "0.35rem", flex: 1 }}>
                <div style={{ display: "flex", gap: 6 }}><span className={`badge ${p.status === "live" ? "badge-success" : "badge-warning"}`} style={{ fontSize: "0.6rem" }}>{p.status}</span><span className="badge badge-neutral" style={{ fontSize: "0.6rem" }}>{p.files.length} file{p.files.length === 1 ? "" : "s"}</span></div>
                <b style={{ fontSize: "0.9rem" }}>{p.title}</b>
                <div>{formatPrice(p.price, p.currency)}</div>
                <div style={{ marginTop: "auto", display: "flex", gap: 6, paddingTop: 6 }}>
                  <button type="button" className="btn-secondary" style={{ fontSize: "0.76rem" }} onClick={() => setEditing(p)}>Edit</button>
                  <button type="button" className="btn-ghost" style={{ fontSize: "0.76rem", color: "var(--red-400)" }} onClick={() => void remove(p)}>Delete</button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
