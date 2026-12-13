"use client";

// One digital store's screen: Products, Orders, Storefront (look + live preview) and Payment, with Publish and the public address.
// Products are saved one at a time (Save, or Save & add another) and appear in the store once they are live.
import Link from "next/link";
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { uploadMedia } from "@/components/builder/media";
import { Field, toast } from "@/components/pipeline/ui";
import { GatewayConnections } from "@/components/payments/settings";
import { OrdersTable } from "./orders-table";
import { ProductForm } from "./product-form";
import { ProductGrid, type ProductRow } from "./my-products";
import { StoreFront } from "./storefront";
import { STORE_ACCENTS, STORE_FONTS, STORE_LAYOUTS, STORE_TEMPLATES, safeStoreFont, safeStoreLayout, templateOf, type PublicProduct, type SellerProduct, type StoreFont, type StoreLayout, type StoreProfile } from "@/lib/digital-products/shared";
import { confirmDialog } from "@/components/ui/dialogs";

type Tab = "products" | "orders" | "storefront" | "payment";
type Look = Pick<StoreProfile, "name" | "headline" | "tagline" | "logoUrl" | "accent" | "template"> & { font: StoreFont; layout: StoreLayout };
type Gateway = "razorpay" | "stripe" | "paypal" | "upi";

const GATEWAY_LABEL: Record<Gateway, string> = { razorpay: "Razorpay (cards and UPI)", stripe: "Stripe (cards)", paypal: "PayPal", upi: "UPI (direct to your UPI ID)" };
const SAMPLE: PublicProduct[] = [
  { id: "s1", slug: "s1", title: "Ultimate Notion Template", description: "A complete productivity system with dashboards.", kind: "template", coverUrl: "", badge: "Featured", tagline: "Plan your whole year", highlights: ["Lifetime updates", "Video walkthrough", "Mobile ready"], sold: 128, price: 699, compareAtPrice: 999, currency: "INR", successMessage: "", fileCount: 1 },
  { id: "s2", slug: "s2", title: "Lightroom Preset Pack", description: "20 cinematic presets. Works on desktop and mobile.", kind: "template", coverUrl: "", badge: "", tagline: "20 cinematic presets", highlights: [], sold: 74, price: 299, compareAtPrice: null, currency: "INR", successMessage: "", fileCount: 1 },
];

/** A tiny wireframe of a layout, for the picker. */
function LayoutThumb({ kind }: { kind: StoreLayout }) {
  const b = (w: string, h: number): CSSProperties => ({ display: "block", width: w, height: h, borderRadius: 3, background: "currentColor", opacity: 0.55 });
  const wrap: CSSProperties = { display: "flex", flexWrap: "wrap", gap: 3, width: "100%", color: "var(--text-muted)" };
  if (kind === "list") return <span style={wrap}><span style={b("100%", 9)} /><span style={b("100%", 9)} /><span style={b("100%", 9)} /></span>;
  if (kind === "spotlight") return <span style={wrap}><span style={b("100%", 16)} /><span style={b("32%", 14)} /><span style={b("32%", 14)} /><span style={b("32%", 14)} /></span>;
  if (kind === "compact") return <span style={wrap}>{[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <span key={i} style={b("23%", 13)} />)}</span>;
  return <span style={wrap}>{[0, 1, 2].map((i) => <span key={i} style={b("31%", 36)} />)}</span>;
}

async function api<T extends object>(url: string, method = "GET", body?: object) {
  try {
    const r = await fetch(url, { method, cache: "no-store", headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    return (await r.json().catch(() => ({ ok: false, error: "Something went wrong." }))) as { ok: boolean; error?: string } & Partial<T>;
  } catch { return { ok: false, error: "Couldn't reach the server." } as { ok: boolean; error?: string } & Partial<T>; }
}

export function StoreConsole({ initial, onBack, onChange }: { initial: StoreProfile; onBack: () => void; onChange: (s: StoreProfile) => void }) {
  const [store, setStore] = useState<StoreProfile>(initial);
  /** How THIS store takes payments: null until loaded. `available` = the methods its buyers can use right now. */
  const [pay, setPay] = useState<{ available: Gateway[] } | null>(null);
  const [products, setProducts] = useState<ProductRow[] | null>(null);
  const [tab, setTab] = useState<Tab>("products");
  const [editing, setEditing] = useState<ProductRow | "new" | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [host, setHost] = useState("");
  const [error, setError] = useState("");
  const [look, setLook] = useState<Look>({ name: initial.name, headline: initial.headline, tagline: initial.tagline, logoUrl: initial.logoUrl, accent: initial.accent, template: initial.template, font: safeStoreFont(initial.font), layout: safeStoreLayout(initial.layout) });
  const [saving, setSaving] = useState(false);
  const [slugEdit, setSlugEdit] = useState<string | null>(null);
  const [slugError, setSlugError] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [upiId, setUpiId] = useState(initial.upiId ?? "");
  const [upiBusy, setUpiBusy] = useState(false);
  const [qrBusy, setQrBusy] = useState(false);

  useEffect(() => { setHost(window.location.host); }, []);

  const loadProducts = useCallback(async () => {
    const r = await api<{ products: ProductRow[] }>(`/api/digital-products/products?storeId=${encodeURIComponent(initial.id)}`);
    if (r.ok && r.products) setProducts(r.products); else setError(String(r.error ?? "Could not load products."));
  }, [initial.id]);
  useEffect(() => { void loadProducts(); }, [loadProducts]);

  const payUrl = `/api/digital-products/store/${initial.id}/payments`;
  const loadPay = useCallback(async () => {
    const r = await api<{ available: Gateway[] }>(payUrl);
    if (r.ok) setPay({ available: r.available ?? [] });
  }, [payUrl]);
  useEffect(() => { void loadPay(); }, [loadPay]);
  const gateways = pay?.available ?? [];

  const adopt = (s: StoreProfile) => { setStore(s); setLook({ name: s.name, headline: s.headline, tagline: s.tagline, logoUrl: s.logoUrl, accent: s.accent, template: s.template, font: safeStoreFont(s.font), layout: safeStoreLayout(s.layout) }); onChange(s); };
  const save = async (patch: object): Promise<StoreProfile | null> => {
    const r = await api<{ store: StoreProfile }>(`/api/digital-products/store/${store.id}`, "PUT", patch);
    if (!r.ok || !r.store) { toast(String(r.error ?? "Could not save."), "error"); return null; }
    adopt(r.store);
    return r.store;
  };

  const togglePublish = async () => {
    setPublishing(true);
    const s = await save({ published: !store.published });
    setPublishing(false);
    if (s) toast(s.published ? `Your store is live at ${window.location.host}/s/${s.slug}` : "Your store is unpublished.", "success");
  };
  const saveLook = async () => {
    setSaving(true);
    const s = await save(look);
    setSaving(false);
    if (s) toast("Storefront saved.", "success");
  };
  const saveSlug = async () => {
    if (slugEdit === null) return;
    setSlugError("");
    const r = await api<{ store: StoreProfile }>(`/api/digital-products/store/${store.id}`, "PUT", { slug: slugEdit });
    if (!r.ok || !r.store) return setSlugError(String(r.error ?? "That address can't be used."));
    adopt(r.store);
    setSlugEdit(null);
  };
  const uploadLogo = async (file: File | undefined) => {
    if (!file) return;
    setLogoBusy(true);
    const r = await uploadMedia("image", file);
    setLogoBusy(false);
    if (r.ok) setLook({ ...look, logoUrl: r.url }); else toast(r.error, "error");
  };
  const saveUpi = async () => {
    setUpiBusy(true);
    const r = await save({ upiId: upiId.trim() });
    setUpiBusy(false);
    if (r) { toast(r.upiId ? "UPI ID saved." : "UPI ID removed.", "success"); void loadPay(); }
  };
  const uploadQr = async (file: File | undefined) => {
    if (!file) return;
    setQrBusy(true);
    const up = await uploadMedia("image", file);
    if (!up.ok) { setQrBusy(false); return toast(up.error, "error"); }
    const r = await save({ upiQrUrl: up.url });
    setQrBusy(false);
    if (r) toast("QR code saved.", "success");
  };
  const toggleLive = async (p: ProductRow) => {
    const r = await api(`/api/digital-products/products/${p.id}`, "PUT", { status: p.status === "live" ? "draft" : "live" });
    if (!r.ok) toast(String(r.error ?? "Could not change the product."), "error");
    else toast(p.status === "live" ? "Product moved to draft." : "Product is live in your store.", "success");
    await loadProducts();
  };
  /** Publishes several drafts at once. A draft with no file or price can't go live: it is skipped and named. */
  const makeAllLive = async (drafts: ProductRow[]) => {
    const skipped: string[] = [];
    let made = 0;
    for (const p of drafts) {
      const r = await api(`/api/digital-products/products/${p.id}`, "PUT", { status: "live" });
      if (r.ok) made++; else skipped.push(p.title);
    }
    if (made) toast(`${made} product${made === 1 ? " is" : "s are"} live in your store.`, "success");
    if (skipped.length) toast(`Not published: ${skipped.join(", ")}. Each needs a price and at least one file.`, "error");
    await loadProducts();
  };
  const removeProduct = async (p: ProductRow) => {
    if (!(await confirmDialog(`Delete "${p.title}" and its files? Past orders are kept, but buyers lose access to the files.`))) return;
    await api(`/api/digital-products/products/${p.id}`, "DELETE");
    await loadProducts();
  };

  const publicUrl = store && host ? `${window.location.protocol}//${host}/s/${store.slug}` : "";
  const copy = () => { if (publicUrl) navigator.clipboard.writeText(publicUrl).then(() => toast("Address copied.", "success"), () => toast("Copy failed. Select the address and copy it.", "error")); };
  const dirty = (["name", "headline", "tagline", "logoUrl", "accent", "template"] as const).some((k) => look[k] !== store[k]) || look.font !== safeStoreFont(store.font) || look.layout !== safeStoreLayout(store.layout);

  if (error && products === null) return <div className="card" role="alert">{error}</div>;

  const previewProducts: PublicProduct[] = (products ?? []).filter((p) => p.status === "live").map((p) => ({
    id: p.id, slug: p.slug, title: p.title, description: p.description, kind: p.kind, coverUrl: p.coverUrl, badge: p.badge, price: p.price,
    compareAtPrice: p.compareAtPrice, currency: p.currency, successMessage: p.successMessage, fileCount: p.files.length,
    tagline: p.tagline ?? "", highlights: p.highlights ?? [], sold: p.sold,
  }));
  const TABS: [Tab, string][] = [["products", "📦 Products"], ["orders", "🛒 Orders"], ["storefront", "🎨 Storefront"], ["payment", "💳 Payment"]];

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem", flexWrap: "wrap", marginBottom: "1rem" }} className="animate-fade-up">
        <div style={{ display: "flex", alignItems: "center", gap: "0.8rem" }}>
          <button type="button" aria-label="Back to my stores" className="btn-secondary" style={{ borderRadius: 99, width: 36, height: 36, display: "grid", placeItems: "center", padding: 0 }} onClick={onBack}>←</button>
          <div>
            <h1 className="page-title" style={{ margin: 0, fontSize: "1.3rem" }}>{store.name}</h1>
            <p className="page-subtitle" style={{ margin: 0 }}>Sell downloads and files with instant delivery.</p>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
          {store.published && publicUrl ? <a className="btn-secondary" style={{ textDecoration: "none", fontSize: "0.82rem", fontWeight: 700 }} href={publicUrl} target="_blank" rel="noopener noreferrer">↗ View store</a> : null}
          <button className="btn-secondary" style={{ fontSize: "0.82rem", fontWeight: 700 }} disabled={publishing} onClick={() => void togglePublish()}>{publishing ? "…" : store.published ? "🌐 Unpublish" : "🌐 Publish"}</button>
          <button className="btn-primary" style={{ fontSize: "0.82rem", fontWeight: 700 }} onClick={() => { setFormKey((k) => k + 1); setEditing("new"); setTab("products"); }}>＋ New product</button>
        </div>
      </div>

      <div className="card" style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap", padding: "0.6rem 0.8rem", marginBottom: "1rem" }}>
        <span className={`badge ${store.published ? "badge-success" : "badge-neutral"}`} style={{ fontSize: "0.66rem" }}>{store.published ? "● Live" : "● Draft"}</span>
        {slugEdit === null ? (
          <>
            <code style={{ fontSize: "0.85rem", overflowWrap: "anywhere" }}>{host || "…"}/s/{store.slug}</code>
            <button className="btn-secondary" style={{ fontSize: "0.74rem" }} onClick={() => { setSlugEdit(store.slug); setSlugError(""); }}>✎ Edit</button>
            <button className="btn-secondary" style={{ fontSize: "0.74rem" }} onClick={copy}>⧉ Copy</button>
            {!store.published ? (
              <>
                <span style={{ flex: 1 }} />
                <span style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>Publish to make this address live.</span>
                <button className="btn-primary" style={{ fontSize: "0.78rem", fontWeight: 700 }} disabled={publishing} onClick={() => void togglePublish()}>{publishing ? "…" : "🌐 Publish store"}</button>
              </>
            ) : (
              <>
                <a className="btn-ghost" style={{ fontSize: "0.74rem", textDecoration: "none" }} href={publicUrl} target="_blank" rel="noopener noreferrer">Open ↗</a>
                <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{store.views} view{store.views === 1 ? "" : "s"}</span>
              </>
            )}
          </>
        ) : (
          <>
            <code style={{ fontSize: "0.85rem" }}>{host}/s/</code>
            <input className="input" aria-label="Store address" style={{ maxWidth: 220 }} value={slugEdit} maxLength={60} autoFocus onChange={(e) => setSlugEdit(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void saveSlug(); if (e.key === "Escape") setSlugEdit(null); }} />
            <button className="btn-primary" style={{ fontSize: "0.74rem" }} onClick={() => void saveSlug()}>Save</button>
            <button className="btn-ghost" style={{ fontSize: "0.74rem" }} onClick={() => setSlugEdit(null)}>Cancel</button>
            {slugError ? <span role="alert" style={{ fontSize: "0.76rem", color: "var(--red-400)" }}>{slugError}</span> : null}
          </>
        )}
      </div>

      {pay && gateways.length === 0 ? (
        <div className="card" role="alert" style={{ display: "flex", alignItems: "center", gap: "0.7rem", flexWrap: "wrap", marginBottom: "1rem", fontSize: "0.82rem", borderColor: "var(--red-400)" }}>
          <span>💳 This store has no payment method connected yet, so buyers can&apos;t pay. Add Razorpay, Stripe or PayPal in the Payment tab.</span>
          <button type="button" className="btn-primary" style={{ fontSize: "0.78rem", fontWeight: 700 }} onClick={() => { setEditing(null); setTab("payment"); }}>Open Payment tab</button>
        </div>
      ) : null}

      {editing ? (
        <ProductForm
          key={formKey} storeId={store.id} product={editing === "new" ? null : (editing as SellerProduct)} onCancel={() => setEditing(null)}
          onSaved={(another) => {
            void loadProducts();
            if (another) { setFormKey((k) => k + 1); setEditing("new"); toast("Product saved. Add the next one.", "success"); } else { setEditing(null); toast("Product saved.", "success"); }
          }}
        />
      ) : (
        <>
          <div role="tablist" aria-label="Store" style={{ display: "flex", gap: 6, marginBottom: "1.25rem", flexWrap: "wrap" }}>
            {TABS.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "btn-primary" : "btn-secondary"} style={{ fontSize: "0.82rem", borderRadius: 14, fontWeight: 700 }} onClick={() => setTab(id)}>{label}</button>
            ))}
          </div>

          {store.published && products && !products.some((p) => p.status === "live") ? (
            <div className="card" role="note" style={{ fontSize: "0.82rem", marginBottom: "1rem" }}>Your store is live, but none of its products are yet. Use <b>Make live</b> on a product so it shows on the store page.</div>
          ) : null}
          {tab === "products" ? (
            products === null ? <p style={{ color: "var(--text-muted)" }}>Loading…</p>
              : <ProductGrid products={products} onNew={() => { setFormKey((k) => k + 1); setEditing("new"); }} onEdit={(p) => { setFormKey((k) => k + 1); setEditing(p); }} onDelete={(p) => void removeProduct(p)} onToggleLive={(p) => void toggleLive(p)} onMakeAllLive={(d) => void makeAllLive(d)} />
          ) : null}

          {tab === "orders" ? <OrdersTable /> : null}

          {tab === "storefront" && look ? (
            <div style={{ display: "grid", gap: "1.1rem", gridTemplateColumns: "minmax(260px, 340px) minmax(0, 1fr)", alignItems: "start" }} className="ds-grid">
              <style>{`@media (max-width:900px){.ds-grid{grid-template-columns:minmax(0,1fr)!important}}`}</style>
              <div style={{ display: "grid", gap: "1rem" }}>
                <section className="card" style={{ display: "grid", gap: "0.7rem" }}>
                  <h2 style={{ fontSize: "0.72rem", letterSpacing: "0.08em", fontWeight: 800, margin: 0 }}>STORE PROFILE</h2>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    {look.logoUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={look.logoUrl} alt="" width={52} height={52} style={{ borderRadius: 14, objectFit: "cover" }} /> : <div aria-hidden style={{ width: 52, height: 52, borderRadius: 14, background: "var(--bg-hover)", display: "grid", placeItems: "center" }}>🛍</div>}
                    <label className="btn-secondary" style={{ fontSize: "0.78rem", cursor: "pointer" }}>{logoBusy ? "Uploading…" : look.logoUrl ? "Change logo" : "↑ Upload logo"}
                      <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { void uploadLogo(e.target.files?.[0]); e.target.value = ""; }} />
                    </label>
                    {look.logoUrl ? <button type="button" className="btn-ghost" style={{ fontSize: "0.74rem" }} onClick={() => setLook({ ...look, logoUrl: "" })}>Remove</button> : null}
                  </div>
                  <Field label="Store name" htmlFor="ds-sname"><input id="ds-sname" className="input" value={look.name} maxLength={60} onChange={(e) => setLook({ ...look, name: e.target.value })} /></Field>
                </section>
                <section className="card" style={{ display: "grid", gap: "0.7rem" }}>
                  <h2 style={{ fontSize: "0.72rem", letterSpacing: "0.08em", fontWeight: 800, margin: 0 }}>STOREFRONT COPY</h2>
                  <Field label="Headline" htmlFor="ds-head"><input id="ds-head" className="input" value={look.headline} maxLength={80} onChange={(e) => setLook({ ...look, headline: e.target.value })} /></Field>
                  <Field label="Tagline" htmlFor="ds-tag"><input id="ds-tag" className="input" value={look.tagline} maxLength={160} onChange={(e) => setLook({ ...look, tagline: e.target.value })} /></Field>
                </section>
                <section className="card" style={{ display: "grid", gap: "0.7rem" }}>
                  <h2 style={{ fontSize: "0.72rem", letterSpacing: "0.08em", fontWeight: 800, margin: 0 }}>ACCENT COLOR</h2>
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    {STORE_ACCENTS.map((c) => (
                      <button key={c} type="button" aria-label={`Accent ${c}`} aria-pressed={look.accent === c} onClick={() => setLook({ ...look, accent: c })}
                        style={{ width: 28, height: 28, borderRadius: 99, background: c, border: look.accent === c ? "3px solid var(--text-primary, #fff)" : "2px solid transparent", cursor: "pointer", padding: 0 }} />
                    ))}
                  </div>
                </section>
                <section className="card" style={{ display: "grid", gap: "0.7rem" }}>
                  <h2 style={{ fontSize: "0.72rem", letterSpacing: "0.08em", fontWeight: 800, margin: 0 }}>LAYOUT</h2>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    {STORE_LAYOUTS.map((l) => (
                      <button key={l.key} type="button" aria-pressed={look.layout === l.key} onClick={() => setLook({ ...look, layout: l.key })}
                        style={{ textAlign: "left", display: "grid", gap: 6, padding: "0.55rem 0.6rem", borderRadius: 10, cursor: "pointer", background: "transparent", color: "inherit", border: look.layout === l.key ? "2px solid var(--accent)" : "1px solid var(--border)" }}>
                        <LayoutThumb kind={l.key} />
                        <span><b style={{ fontSize: "0.8rem" }}>{l.label}</b><span style={{ display: "block", fontSize: "0.68rem", color: "var(--text-muted)" }}>{l.note}</span></span>
                      </button>
                    ))}
                  </div>
                </section>
                <section className="card" style={{ display: "grid", gap: "0.7rem" }}>
                  <h2 style={{ fontSize: "0.72rem", letterSpacing: "0.08em", fontWeight: 800, margin: 0 }}>FONT</h2>
                  <div style={{ display: "grid", gap: 6 }}>
                    {STORE_FONTS.map((f) => (
                      <button key={f.key} type="button" aria-pressed={look.font === f.key} onClick={() => setLook({ ...look, font: f.key })}
                        style={{ textAlign: "left", padding: "0.5rem 0.7rem", borderRadius: 10, cursor: "pointer", background: "transparent", color: "inherit", border: look.font === f.key ? "2px solid var(--accent)" : "1px solid var(--border)" }}>
                        <b style={{ fontSize: "0.85rem" }}>{f.label}</b> <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>· {f.note}</span>
                      </button>
                    ))}
                  </div>
                </section>
                <section className="card" style={{ display: "grid", gap: "0.7rem" }}>
                  <h2 style={{ fontSize: "0.72rem", letterSpacing: "0.08em", fontWeight: 800, margin: 0 }}>TEMPLATE ({STORE_TEMPLATES.length})</h2>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
                    {STORE_TEMPLATES.map((t) => (
                      <button key={t.key} type="button" title={t.name} aria-label={t.name} aria-pressed={look.template === t.key} onClick={() => setLook({ ...look, template: t.key, accent: t.accent })}
                        style={{ height: 64, borderRadius: 12, background: t.bg, cursor: "pointer", padding: "9px 8px 0", border: look.template === t.key ? "2px solid #f59e0b" : "1px solid var(--border)", display: "grid", gap: 6, alignContent: "start" }}>
                        <span style={{ display: "flex", gap: 5 }}>
                          {[0, 1].map((i) => <span key={i} style={{ flex: 1, height: 24, borderRadius: 7, background: t.card, border: `1px solid ${t.accent}55` }} />)}
                        </span>
                        <span style={{ display: "block", height: 6, borderRadius: 99, background: t.accent }} />
                      </button>
                    ))}
                  </div>
                  <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{templateOf(look.template).name}</span>
                </section>
                <button className="btn-primary" disabled={!dirty || saving} onClick={() => void saveLook()}>{saving ? "Saving…" : dirty ? "Save storefront" : "✓ Saved"}</button>
              </div>

              <div style={{ position: "sticky", top: "1rem" }}>
                <div style={{ fontSize: "0.7rem", letterSpacing: "0.08em", color: "var(--text-muted)", fontWeight: 700, marginBottom: "0.5rem" }}>LIVE PREVIEW</div>
                <div style={{ borderRadius: 18, overflow: "hidden", border: "1px solid var(--border)", maxHeight: 640, overflowY: "auto" }}>
                  <StoreFront store={{ slug: store.slug, name: look.name, headline: look.headline, tagline: look.tagline, logoUrl: look.logoUrl, accent: look.accent, template: look.template, font: look.font, layout: look.layout }} products={previewProducts.length ? previewProducts : SAMPLE} mode="preview" compact />
                </div>
                {!previewProducts.length ? <p style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 6 }}>Sample products shown. Your own appear here once they are live.</p> : null}
              </div>
            </div>
          ) : null}

          {tab === "payment" ? (
            <div style={{ display: "grid", gap: "1rem", maxWidth: 760 }}>
              <div className="card" style={{ display: "grid", gap: "0.5rem" }}>
                <h2 style={{ fontSize: "1rem", fontWeight: 700, margin: 0 }}>How buyers pay this store</h2>
                <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--text-muted)" }}>This store takes payments with its own accounts, never an account-wide one. Use UPI, connect a card gateway, or both: buyers choose at checkout.</p>
                {pay === null ? <p style={{ margin: 0, color: "var(--text-muted)" }}>Loading…</p> : (
                  <div style={{ fontSize: "0.82rem" }}>
                    {pay.available.length
                      ? <>Buyers can pay with: {pay.available.map((g) => GATEWAY_LABEL[g] ?? g).join(", ")}.</>
                      : <span role="status" style={{ color: "var(--red-400)" }}>No payment method is connected for this store yet, so buyers can&apos;t check out.</span>}
                  </div>
                )}
              </div>
              <div className="card" style={{ display: "grid", gap: "1rem" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <span aria-hidden style={{ width: 40, height: 40, borderRadius: 12, display: "grid", placeItems: "center", background: "var(--accent-glow)", color: "var(--accent-light)", fontSize: "1.1rem" }}>👛</span>
                  <div>
                    <h2 style={{ fontSize: "1rem", fontWeight: 700, margin: 0 }}>Get paid via UPI</h2>
                    <p style={{ margin: 0, fontSize: "0.76rem", color: "var(--text-muted)" }}>Buyers pay you directly. Add your UPI ID and QR code.</p>
                  </div>
                </div>
                <form onSubmit={(e) => { e.preventDefault(); void saveUpi(); }} style={{ display: "grid", gap: 6 }}>
                  <label htmlFor="ds-upi" style={{ fontSize: "0.72rem", fontWeight: 800, color: "var(--text-muted)" }}>Your UPI ID</label>
                  <div style={{ display: "flex", gap: 10 }}>
                    <input id="ds-upi" className="input" style={{ flex: 1 }} value={upiId} maxLength={80} placeholder="yourname@upi" autoComplete="off" spellCheck={false} onChange={(e) => setUpiId(e.target.value)} />
                    <button type="submit" className="btn-primary" style={{ fontWeight: 700 }} disabled={upiBusy || upiId.trim() === (store.upiId ?? "")}>{upiBusy ? "Saving…" : "Save"}</button>
                  </div>
                </form>
                <div style={{ display: "grid", gap: 6 }}>
                  <span style={{ fontSize: "0.72rem", fontWeight: 800, color: "var(--text-muted)" }}>UPI QR code (optional)</span>
                  {store.upiQrUrl ? (
                    <div style={{ display: "flex", alignItems: "center", gap: 14, padding: 12, borderRadius: 14, border: "1px solid var(--border)" }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={store.upiQrUrl} alt="Your UPI QR code" width={96} height={96} style={{ width: 96, height: 96, objectFit: "contain", background: "#fff", borderRadius: 10, padding: 4 }} />
                      <div style={{ display: "grid", gap: 6 }}>
                        <label className="btn-secondary" style={{ cursor: "pointer", fontSize: "0.78rem" }}>{qrBusy ? "Uploading…" : "Change QR code"}<input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { void uploadQr(e.target.files?.[0]); e.target.value = ""; }} /></label>
                        <button type="button" className="btn-ghost" style={{ fontSize: "0.76rem", color: "var(--red-400)" }} onClick={() => void save({ upiQrUrl: "" })}>Remove</button>
                      </div>
                    </div>
                  ) : (
                    <label style={{ display: "grid", placeItems: "center", padding: "1.4rem", borderRadius: 14, border: "2px dashed var(--border)", cursor: "pointer", color: "var(--accent-light)", fontWeight: 700 }}>
                      {qrBusy ? "Uploading…" : "⬆ Upload QR code"}
                      <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { void uploadQr(e.target.files?.[0]); e.target.value = ""; }} />
                    </label>
                  )}
                </div>
                <p style={{ margin: 0, fontSize: "0.72rem", color: "var(--text-muted)" }}>UPI works for products priced in ₹ (INR). A buyer pays your UPI ID or QR, then taps “I&apos;ve paid”. The order appears in your <b>Orders</b> tab as Pending: press <b>Mark paid</b> once the money arrives and their download link is emailed.</p>
              </div>
              <GatewayConnections
                base={payUrl} showCod={false} onChange={() => void loadPay()}
                intro="Secrets are saved on the server only and are never shown again."
              />
            </div>
          ) : null}
        </>
      )}
    </>
  );
}
