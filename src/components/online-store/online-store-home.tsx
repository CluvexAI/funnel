"use client";

// Apps → Online Store → All stores. An Online Store is only the shop part of a Client Portal: a shop link with products, where each order
// reaches the owner as a WhatsApp message on their own number. See lib/client-portals/online-store.ts.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "@/components/pipeline/ui";
import type { PortalCard } from "@/lib/client-portals/types";
import { CreateStoreFlow } from "./create-store";
import { confirmDialog } from "@/components/ui/dialogs";

export function OnlineStoreHome() {
  const router = useRouter();
  const [stores, setStores] = useState<PortalCard[] | null>(null);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = (await (await fetch("/api/online-store", { cache: "no-store" })).json()) as { ok?: boolean; error?: string; stores?: PortalCard[] };
      if (d.ok && d.stores) setStores(d.stores); else setError(d.error ?? "Could not load your stores.");
    } catch { setError("Could not load your stores."); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const remove = async (s: PortalCard) => {
    if (!(await confirmDialog(`Delete "${s.businessName}" for good? Its shop link stops working and its products and orders are removed.`))) return;
    const d = (await fetch(`/api/online-store/${s.id}`, { method: "DELETE" }).then((r) => r.json()).catch(() => ({ ok: false, error: "Couldn't reach the server." }))) as { ok?: boolean; error?: string };
    if (!d.ok) return toast(d.error ?? "Couldn't delete the store.", "error");
    toast("Store deleted.", "success");
    await load();
  };

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem", flexWrap: "wrap", marginBottom: "1.25rem" }} className="animate-fade-up">
        <div style={{ display: "flex", alignItems: "center", gap: "0.8rem" }}>
          <Link href="/apps" aria-label="Back" className="btn-secondary" style={{ borderRadius: 99, width: 36, height: 36, display: "grid", placeItems: "center", textDecoration: "none", padding: 0 }}>←</Link>
          <div>
            <h1 className="page-title" style={{ margin: 0, fontSize: "1.3rem" }}>Online Store</h1>
            <p className="page-subtitle" style={{ margin: 0 }}>Your own shop link with products. Customers order and each order arrives on your WhatsApp.</p>
          </div>
        </div>
        {stores ? <button type="button" className="btn-primary" style={{ borderRadius: 14, fontSize: "0.85rem", fontWeight: 700, padding: "0.55rem 1.1rem" }} onClick={() => setCreating(true)}>＋ New store</button> : null}
      </div>

      {error ? <div className="card" role="alert">{error}</div> : stores === null ? <p style={{ color: "var(--text-muted)" }}>Loading…</p> : stores.length === 0 ? (
        <div className="card" style={{ textAlign: "center", padding: "2.5rem" }}>
          <div style={{ fontSize: "2rem" }} aria-hidden>🏪</div>
          <h2 style={{ fontSize: "1rem", fontWeight: 700 }}>Create your first online store</h2>
          <p style={{ fontSize: "0.82rem", color: "var(--text-muted)", margin: "0.4rem auto 1rem", maxWidth: 420 }}>Pick a template and add your WhatsApp number. Your shop is ready in a moment: customers browse and order, and the order reaches you on WhatsApp.</p>
          <button type="button" className="btn-primary" onClick={() => setCreating(true)}>＋ New store</button>
        </div>
      ) : (
        <div style={{ display: "grid", gap: "1.1rem", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 310px))" }}>
          {stores.map((s) => (
            <div key={s.id} className="card" style={{ padding: 0, overflow: "hidden" }}>
              <div style={{ height: 84, display: "grid", placeItems: "center", background: "linear-gradient(135deg, var(--accent-glow), transparent)" }}>
                <span aria-hidden style={{ width: 46, height: 46, borderRadius: 14, background: "var(--accent)", color: "#fff", display: "grid", placeItems: "center", fontWeight: 900 }}>{s.initials}</span>
              </div>
              <div style={{ padding: "0.9rem", display: "grid", gap: "0.35rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                  <strong style={{ fontSize: "0.95rem", overflowWrap: "anywhere" }}>{s.businessName}</strong>
                  <span className={`badge ${s.displayState === "active" ? "badge-success" : "badge-neutral"}`} style={{ fontSize: "0.64rem" }}>{s.displayState === "active" ? "● Live" : `● ${s.displayState}`}</span>
                </div>
                <a href={s.links.shopUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: "0.72rem", color: "var(--accent-light, var(--accent))", overflowWrap: "anywhere" }}>{s.links.shopUrl}</a>
                <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>💬 Orders to {s.contact.phone || "—"} · {s.health.products} product{s.health.products === 1 ? "" : "s"}</div>
                <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.4rem" }}>
                  <button type="button" className="btn-secondary" style={{ flex: 1, fontSize: "0.8rem", fontWeight: 700 }} onClick={() => router.push(`/online-store/${s.slug}`)}>✎ Manage</button>
                  <a className="btn-secondary" aria-label={`Open ${s.businessName}`} style={{ textDecoration: "none", display: "grid", placeItems: "center", padding: "0 0.7rem" }} href={s.links.shopUrl} target="_blank" rel="noopener noreferrer">↗</a>
                  <button type="button" className="btn-secondary" aria-label={`Delete ${s.businessName}`} style={{ color: "var(--red-400)", padding: "0 0.7rem" }} onClick={() => void remove(s)}>🗑</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {creating ? <CreateStoreFlow onClose={() => setCreating(false)} onCreated={(s) => { setCreating(false); router.push(`/online-store/${s.slug}`); }} /> : null}
    </>
  );
}
