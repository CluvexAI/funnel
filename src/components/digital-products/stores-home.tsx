"use client";

// Digital Products home: the seller's stores as cards (Manage / open / delete) and a "New store" button. Managing a store opens its own
// screen (products, orders, storefront, payment). Several stores can exist; each has its own address, look and products.
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Modal, toast } from "@/components/pipeline/ui";
import { StoreConsole } from "./store-console";
import { templateOf, type StoreProfile } from "@/lib/digital-products/shared";
import { confirmDialog } from "@/components/ui/dialogs";

type StoreRow = StoreProfile & { productCount: number };
type View = "mine" | "client";

async function api<T extends object>(url: string, method = "GET", body?: object) {
  try {
    const r = await fetch(url, { method, cache: "no-store", headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    return (await r.json().catch(() => ({ ok: false, error: "Something went wrong." }))) as { ok: boolean; error?: string } & Partial<T>;
  } catch { return { ok: false, error: "Couldn't reach the server." } as { ok: boolean; error?: string } & Partial<T>; }
}

export function StoresHome({ clientTab }: { clientTab?: ReactNode }) {
  const [stores, setStores] = useState<StoreRow[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<View>("mine");
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [host, setHost] = useState("");
  const [error, setError] = useState("");

  useEffect(() => { setHost(window.location.host); }, []);

  const load = useCallback(async () => {
    const r = await api<{ stores: StoreRow[] }>("/api/digital-products/store");
    if (!r.ok || !r.stores) { setError(String(r.error ?? "Could not load your stores.")); return; }
    setStores(r.stores);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    const n = name.trim();
    if (!n) return;
    setCreating(true);
    const r = await api<{ store: StoreProfile }>("/api/digital-products/store", "POST", { name: n });
    setCreating(false);
    if (!r.ok || !r.store) return toast(String(r.error ?? "Could not create the store."), "error");
    setNaming(false);
    setName("");
    await load();
    setSelected(r.store.id);
  };

  const urlOf = (s: StoreRow) => `${window.location.protocol}//${host}/s/${s.slug}`;
  const copy = (s: StoreRow) => navigator.clipboard.writeText(urlOf(s)).then(() => toast("Store link copied.", "success"), () => toast("Copy failed. Select the link and copy it.", "error"));

  const setPublished = async (s: StoreRow, published: boolean) => {
    const r = await api<{ store: StoreProfile }>("/api/digital-products/store/" + s.id, "PUT", { published });
    if (!r.ok || !r.store) return toast(String(r.error ?? "Could not change the store."), "error");
    toast(published ? `Your store is live at ${host}/s/${r.store.slug}` : "Your store is unpublished.", "success");
    await load();
  };

  const remove = async (s: StoreRow) => {
    if (!(await confirmDialog(`Delete "${s.name}"${s.productCount ? ` and its ${s.productCount} product${s.productCount === 1 ? "" : "s"}` : ""}? Its address will stop working. Past orders are kept.`))) return;
    const r = await api("/api/digital-products/store/" + s.id, "DELETE");
    if (!r.ok) return toast(String(r.error ?? "Could not delete the store."), "error");
    await load();
  };

  const current = stores?.find((s) => s.id === selected);
  if (current) {
    return (
      <StoreConsole
        key={current.id} initial={current}
        onBack={() => { setSelected(null); void load(); }}
        onChange={(s) => setStores((list) => (list ?? []).map((x) => (x.id === s.id ? { ...x, ...s } : x)))}
      />
    );
  }

  const TABS: [View, string][] = [["mine", "My stores"], ["client", "Client stores"]];
  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem", flexWrap: "wrap", marginBottom: "1.25rem" }} className="animate-fade-up">
        <div style={{ display: "flex", alignItems: "center", gap: "0.8rem" }}>
          <Link href="/apps" aria-label="Back" className="btn-secondary" style={{ borderRadius: 99, width: 36, height: 36, display: "grid", placeItems: "center", textDecoration: "none", padding: 0 }}>←</Link>
          <div>
            <h1 className="page-title" style={{ margin: 0, fontSize: "1.3rem" }}>Digital Products</h1>
            <p className="page-subtitle" style={{ margin: 0 }}>Create as many stores as you like — each with its own link, look, products and payments.</p>
          </div>
        </div>
        {view === "mine" && stores ? <button className="btn-primary" style={{ borderRadius: 14, fontSize: "0.85rem", fontWeight: 700, padding: "0.55rem 1.1rem" }} onClick={() => setNaming(true)}>＋ New store</button> : null}
      </div>

      {clientTab ? (
        <div role="tablist" aria-label="Digital products" style={{ display: "flex", gap: 6, marginBottom: "1.25rem" }}>
          {TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={view === id} className={view === id ? "btn-primary" : "btn-secondary"} style={{ fontSize: "0.82rem", borderRadius: 14, fontWeight: 700 }} onClick={() => setView(id)}>{label}</button>)}
        </div>
      ) : null}

      {view === "client" ? clientTab : error ? <div className="card" role="alert">{error}</div> : stores === null ? <p style={{ color: "var(--text-muted)" }}>Loading…</p> : stores.length === 0 ? (
        <div className="card" style={{ textAlign: "center", padding: "2.5rem" }}>
          <h2 style={{ fontSize: "1rem", fontWeight: 700 }}>Create your first store</h2>
          <p style={{ fontSize: "0.82rem", color: "var(--text-muted)", margin: "0.4rem 0 1rem" }}>Sell eBooks, templates and downloads from your own link, in a look you pick.</p>
          <button className="btn-primary" style={{ fontSize: "0.82rem" }} onClick={() => setNaming(true)}>＋ New store</button>
        </div>
      ) : (
        <div style={{ display: "grid", gap: "1.1rem", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 296px))" }}>
          {stores.map((s) => {
            const t = templateOf(s.template);
            return (
              <div key={s.id} className="card" style={{ padding: 0, overflow: "hidden" }}>
                <div style={{ height: 88, display: "grid", placeItems: "center", background: `linear-gradient(135deg, ${s.accent}55, transparent), ${t.bg}` }}>
                  {s.logoUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={s.logoUrl} alt="" width={44} height={44} style={{ borderRadius: 12, objectFit: "cover", border: `2px solid ${s.accent}` }} />
                    : <span aria-hidden style={{ width: 44, height: 44, borderRadius: 12, background: s.accent, display: "grid", placeItems: "center", fontWeight: 900, color: "#fff" }}>{s.name.slice(0, 1).toUpperCase()}</span>}
                </div>
                <div style={{ padding: "0.9rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                    <strong style={{ fontSize: "0.95rem", overflowWrap: "anywhere" }}>{s.name}</strong>
                    <span className={`badge ${s.published ? "badge-success" : "badge-neutral"}`} style={{ fontSize: "0.64rem" }}>{s.published ? "● Live" : "● Draft"}</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, margin: "0.3rem 0 0.8rem", fontSize: "0.72rem" }}>
                    {s.published && host
                      ? <a href={urlOf(s)} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent-light, var(--accent))", overflowWrap: "anywhere", flex: 1, minWidth: 0 }}>{host}/s/{s.slug}</a>
                      : <span style={{ color: "var(--text-muted)", overflowWrap: "anywhere", flex: 1, minWidth: 0 }}>{host || "…"}/s/{s.slug} · publish to go live</span>}
                    {host ? <button type="button" className="btn-ghost" aria-label={`Copy link for ${s.name}`} title="Copy link" style={{ fontSize: "0.72rem", padding: "2px 6px" }} onClick={() => void copy(s)}>⧉ Copy</button> : null}
                  </div>
                  <div style={{ display: "flex", gap: "0.5rem" }}>
                    <button className="btn-secondary" style={{ flex: 1, fontSize: "0.8rem", fontWeight: 700 }} onClick={() => setSelected(s.id)}>✎ Manage</button>
                    <button className={s.published ? "btn-secondary" : "btn-primary"} style={{ fontSize: "0.76rem", fontWeight: 700 }} onClick={() => void setPublished(s, !s.published)}>{s.published ? "Unpublish" : "🌐 Publish"}</button>
                    {s.published && host ? <a className="btn-secondary" aria-label={`Open ${s.name}`} style={{ textDecoration: "none", display: "grid", placeItems: "center", padding: "0 0.7rem" }} href={`${window.location.protocol}//${host}/s/${s.slug}`} target="_blank" rel="noopener noreferrer">↗</a> : null}
                    <button className="btn-secondary" aria-label={`Delete ${s.name}`} style={{ color: "var(--red-400)", padding: "0 0.7rem" }} onClick={() => void remove(s)}>🗑</button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {naming ? (
        <Modal title="New store" subtitle="A fresh store with its own public link, look, products and payments." onClose={() => { setNaming(false); setName(""); }} width={440}>
          <form onSubmit={(e) => { e.preventDefault(); void create(); }} style={{ display: "grid", gap: "0.8rem" }}>
            <input className="input" aria-label="Store name" value={name} maxLength={60} placeholder="e.g. My Template Shop" autoFocus onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="btn-primary" disabled={!name.trim() || creating}>{creating ? "Creating…" : "＋ Create store"}</button>
          </form>
        </Modal>
      ) : null}
    </>
  );
}
