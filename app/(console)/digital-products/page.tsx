"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { MyProducts } from "@/components/digital-products/my-products";
import { OrdersTable } from "@/components/digital-products/orders-table";

interface Product {
  id: string; name: string; description: string; price: number; compareAtPrice: number | null; currency: string;
  type: "menu_item" | "service" | "digital" | "physical"; status: "draft" | "live"; source: string; isAvailable: boolean; stock: number | null;
  imageUrl: string; portalId: string; portalName: string; portalSlug: string; portalStatus: string;
}
interface PortalRow { id: string; name: string; slug: string; status: string; productCount: number }

const TYPE_LABEL: Record<string, string> = { digital: "Digital", service: "Service", physical: "Physical", menu_item: "Menu item" };
const money = (n: number, cur: string) => new Intl.NumberFormat("en-IN", { style: "currency", currency: cur || "INR", maximumFractionDigits: 0 }).format(n);

function ClientStoreProducts() {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [portals, setPortals] = useState<PortalRow[]>([]);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [portalId, setPortalId] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    fetch("/api/digital-products", { cache: "no-store" })
      .then((r) => r.json())
      .then((r) => { if (r.ok) { setProducts(r.products); setPortals(r.portals); } else setError(String(r.error ?? "Could not load products.")); })
      .catch(() => setError("Could not load products."));
  }, []);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (products ?? []).filter((p) =>
      (!portalId || p.portalId === portalId) && (!status || p.status === status) &&
      (!needle || p.name.toLowerCase().includes(needle) || p.portalName.toLowerCase().includes(needle)));
  }, [products, q, portalId, status]);

  const stats = useMemo(() => {
    const all = products ?? [];
    return [
      { label: "Products", value: String(all.length) },
      { label: "Live", value: String(all.filter((p) => p.status === "live").length) },
      { label: "Stores", value: String(portals.filter((p) => p.productCount > 0).length) },
    ];
  }, [products, portals]);

  return (
    <>
      {error ? <div className="card" role="alert">{error}</div> : products === null ? <p style={{ color: "var(--text-muted)" }}>Loading…</p> : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: "0.75rem", marginBottom: "1.25rem" }}>
            {stats.map((s) => <div key={s.label} className="metric-card"><div className="metric-value" style={{ fontSize: "1.4rem" }}>{s.value}</div><div className="metric-label">{s.label}</div></div>)}
          </div>

          <div className="card" style={{ marginBottom: "1rem", display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
            <input className="input" style={{ flex: "1 1 200px" }} placeholder="Search product or store…" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
            <select className="input" style={{ width: "auto" }} aria-label="Store" value={portalId} onChange={(e) => setPortalId(e.target.value)}>
              <option value="">All stores</option>
              {portals.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.productCount})</option>)}
            </select>
            <select className="input" style={{ width: "auto" }} aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Live &amp; draft</option><option value="live">Live</option><option value="draft">Draft</option>
            </select>
          </div>

          {products.length === 0 ? (
            <div className="card" style={{ textAlign: "center", padding: "2.5rem" }}>
              <h2 style={{ fontSize: "1rem", fontWeight: 700 }}>No products yet</h2>
              <p style={{ fontSize: "0.82rem", color: "var(--text-muted)", margin: "0.4rem 0 1rem" }}>Digital products appear here as soon as a client store has some. A store's services and other items are managed in Client Portals.</p>
              <Link href="/client-portals" className="btn-primary" style={{ fontSize: "0.82rem", textDecoration: "none" }}>Open Client Portals</Link>
            </div>
          ) : shown.length === 0 ? <div className="card"><p style={{ fontSize: "0.85rem" }}>Nothing matches those filters.</p></div> : (
            <div style={{ display: "grid", gap: "0.85rem", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))" }}>
              {shown.map((p) => (
                <article key={p.id} className="card" style={{ padding: 0, overflow: "hidden", display: "flex", flexDirection: "column" }}>
                  {p.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.imageUrl} alt={p.name} loading="lazy" style={{ width: "100%", height: 140, objectFit: "cover", background: "var(--bg-hover)" }} />
                  ) : <div style={{ height: 140, background: "var(--bg-hover)", display: "grid", placeItems: "center", fontSize: "2rem" }} aria-hidden="true">🛍️</div>}
                  <div style={{ padding: "0.8rem", display: "flex", flexDirection: "column", gap: "0.35rem", flex: 1 }}>
                    <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                      <span className="badge badge-neutral" style={{ fontSize: "0.6rem" }}>{TYPE_LABEL[p.type] ?? p.type}</span>
                      <span className={`badge ${p.status === "live" ? "badge-success" : "badge-warning"}`} style={{ fontSize: "0.6rem" }}>{p.status}</span>
                      {!p.isAvailable ? <span className="badge badge-danger" style={{ fontSize: "0.6rem" }}>unavailable</span> : null}
                      {p.source === "ai" ? <span className="badge badge-accent" style={{ fontSize: "0.6rem" }}>AI</span> : null}
                    </div>
                    <b style={{ fontSize: "0.88rem" }}>{p.name}</b>
                    <div style={{ fontSize: "0.9rem" }}>
                      {money(p.price, p.currency)}
                      {p.compareAtPrice && p.compareAtPrice > p.price ? <s style={{ color: "var(--text-muted)", fontSize: "0.75rem", marginLeft: 6 }}>{money(p.compareAtPrice, p.currency)}</s> : null}
                    </div>
                    {p.description ? <p style={{ fontSize: "0.74rem", color: "var(--text-muted)", margin: 0, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{p.description}</p> : null}
                    <div style={{ marginTop: "auto", paddingTop: "0.4rem", fontSize: "0.72rem", display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
                      <span style={{ color: "var(--text-secondary)" }}>{p.portalName}{p.stock != null ? ` · ${p.stock} in stock` : ""}</span>
                      <span style={{ display: "flex", gap: "0.6rem" }}>
                        <a href={`/shop/${p.portalSlug}`} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent-light)" }}>Store</a>
                        <a href={`/p/${p.portalSlug}`} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent-light)" }}>Studio</a>
                      </span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}

type Tab = "mine" | "orders" | "stores";
const TABS: [Tab, string][] = [["mine", "My products"], ["orders", "Orders"], ["stores", "Client store products"]];

export default function DigitalProductsPage() {
  const [tab, setTab] = useState<Tab>("mine");
  return (
    <>
      <div className="animate-fade-up" style={{ marginBottom: "1.25rem" }}>
        <h1 className="page-title">Digital Products</h1>
        <p className="page-subtitle">Sell eBooks and downloads from your Lead Magnet pages: buyers pay, then download. Client-store products are listed in the last tab.</p>
      </div>
      <div role="tablist" style={{ display: "flex", gap: 6, marginBottom: "1.25rem", flexWrap: "wrap" }}>
        {TABS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "btn-primary" : "btn-secondary"} style={{ fontSize: "0.82rem" }} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === "mine" ? <MyProducts /> : tab === "orders" ? <OrdersTable /> : <ClientStoreProducts />}
    </>
  );
}
