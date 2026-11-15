"use client";

// The Products tab: the seller's digital products as cards (cover, status, price, views, sold) with Edit / Delete.
import { formatPrice } from "./checkout";
import type { SellerProductRow } from "@/lib/digital-products/shared";

export type ProductRow = SellerProductRow & { views: number };

export function ProductGrid({ products, onEdit, onDelete, onNew, onToggleLive, onMakeAllLive }: { products: ProductRow[]; onEdit: (p: ProductRow) => void; onDelete: (p: ProductRow) => void; onNew: () => void; onToggleLive: (p: ProductRow) => void; onMakeAllLive: (drafts: ProductRow[]) => void }) {
  if (!products.length) {
    return (
      <div className="card" style={{ textAlign: "center", padding: "2.5rem" }}>
        <h2 style={{ fontSize: "1rem", fontWeight: 700 }}>No digital products yet</h2>
        <p style={{ fontSize: "0.82rem", color: "var(--text-muted)", margin: "0.4rem 0 1rem" }}>Create your first product, upload the file and set a price. Save it, then add as many more as you like.</p>
        <button type="button" className="btn-primary" onClick={onNew}>＋ New product</button>
      </div>
    );
  }
  const drafts = products.filter((p) => p.status !== "live");
  return (
    <div style={{ display: "grid", gap: "0.9rem" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.7rem", flexWrap: "wrap", fontSize: "0.82rem" }}>
        <span style={{ color: "var(--text-muted)" }}><b style={{ color: "var(--text-primary, inherit)" }}>{products.length - drafts.length} live</b> · {drafts.length} draft · any number of products can be live in your store at once</span>
        {drafts.length ? <button type="button" className="btn-primary" style={{ fontSize: "0.76rem", fontWeight: 700 }} onClick={() => onMakeAllLive(drafts)}>Make all {drafts.length} draft{drafts.length === 1 ? "" : "s"} live</button> : null}
      </div>
    <div style={{ display: "grid", gap: "0.9rem", gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))" }}>
      {products.map((p) => (
        <article key={p.id} className="card" style={{ padding: 0, overflow: "hidden", display: "flex", minHeight: 136 }}>
          {p.coverUrl
            ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={p.coverUrl} alt="" loading="lazy" style={{ width: 102, objectFit: "cover", background: "var(--bg-hover)", flexShrink: 0 }} />
            : <div aria-hidden="true" style={{ width: 102, background: "var(--bg-hover)", display: "grid", placeItems: "center", fontSize: "1.8rem", flexShrink: 0 }}>📘</div>}
          <div style={{ padding: "0.85rem 1rem", display: "grid", gap: "0.35rem", flex: 1, minWidth: 0, alignContent: "start" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
              <b style={{ fontSize: "0.92rem", overflowWrap: "anywhere" }}>{p.title}</b>
              <span className={`badge ${p.status === "live" ? "badge-success" : "badge-neutral"}`} style={{ fontSize: "0.6rem", flexShrink: 0 }}>{p.status === "live" ? "Live" : "Draft"}</span>
            </div>
            <div style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--accent-light, var(--accent))" }}>{formatPrice(p.price, p.currency)}</div>
            <div style={{ display: "flex", gap: "0.9rem", fontSize: "0.74rem", color: "var(--text-muted)" }}>
              <span title="Views">👁 {p.views}</span><span title="Sold">🛒 {p.sold} sold</span><span>{p.files.length} file{p.files.length === 1 ? "" : "s"}</span>
            </div>
            <div style={{ display: "flex", gap: 6, marginTop: "auto" }}>
              <button type="button" className="btn-secondary" style={{ flex: 1, fontSize: "0.78rem", fontWeight: 700, whiteSpace: "nowrap" }} onClick={() => onEdit(p)}>✎ Edit</button>
              <button type="button" className={p.status === "live" ? "btn-secondary" : "btn-primary"} style={{ fontSize: "0.74rem", whiteSpace: "nowrap" }} title={p.status === "live" ? "Hide it from the store" : p.files.length ? "Show it in the store" : "Add a file first"} onClick={() => onToggleLive(p)}>{p.status === "live" ? "Unpublish" : "Make live"}</button>
              <button type="button" className="btn-ghost" aria-label={`Delete ${p.title}`} style={{ fontSize: "0.78rem", color: "var(--red-400)" }} onClick={() => onDelete(p)}>🗑</button>
            </div>
          </div>
        </article>
      ))}
      {/* Always the last tile: a store can hold as many products as you like. */}
      <button type="button" onClick={onNew} aria-label="Add another product" style={{ minHeight: 136, borderRadius: 16, border: "2px dashed var(--border)", background: "transparent", color: "var(--text-muted)", cursor: "pointer", display: "grid", placeItems: "center", alignContent: "center", gap: 4, fontWeight: 700 }}>
        <span style={{ fontSize: "1.6rem", lineHeight: 1 }}>＋</span>
        <span style={{ fontSize: "0.85rem" }}>Add another product</span>
      </button>
    </div>
    </div>
  );
}
