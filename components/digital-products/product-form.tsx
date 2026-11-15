"use client";

// Create / edit a digital product: Product Information, Pricing, Delivery (the files the buyer gets) and Search Engine Listing.
import { useEffect, useRef, useState } from "react";
import { uploadMedia } from "@/components/builder/media";
import { CURRENCIES } from "@/lib/payments/shared";
import { DELIVERABLE_EXTS, MAX_DELIVERABLE_BYTES, MAX_FILES_PER_PRODUCT, PRODUCT_KINDS, type SellerProduct } from "@/lib/digital-products/shared";

const SECTIONS = [["info", "Product Information"], ["pricing", "Pricing"], ["delivery", "Delivery"], ["seo", "Search Engine Listing"]] as const;
const sizeLabel = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

interface Draft {
  title: string; tagline: string; highlights: string; description: string; kind: string; badge: string; coverUrl: string; live: boolean;
  price: string; compareAtPrice: string; currency: string;
  maxDownloads: string; validDays: string; successMessage: string;
  seoTitle: string; seoDescription: string; handle: string;
}
const toDraft = (p: SellerProduct | null): Draft => ({
  title: p?.title ?? "", tagline: p?.tagline ?? "", highlights: (p?.highlights ?? []).join("\n"), description: p?.description ?? "", kind: p?.kind ?? "ebook", badge: p?.badge ?? "", coverUrl: p?.coverUrl ?? "", live: p ? p.status === "live" : false,
  price: p ? String(p.price) : "", compareAtPrice: p?.compareAtPrice ? String(p.compareAtPrice) : "", currency: p?.currency ?? "INR",
  maxDownloads: String(p?.delivery.maxDownloads ?? 5), validDays: String(p?.delivery.validDays ?? 7), successMessage: p?.successMessage ?? "Thank you! Your download is ready.",
  seoTitle: p?.seo.title ?? "", seoDescription: p?.seo.description ?? "", handle: p?.seo.handle ?? "",
});

async function api(url: string, method: string, body?: unknown): Promise<{ ok: boolean; error?: string; [k: string]: unknown }> {
  try {
    const r = await fetch(url, { method, headers: body === undefined ? undefined : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return (await r.json().catch(() => ({ ok: false, error: "Something went wrong." }))) as { ok: boolean; error?: string };
  } catch { return { ok: false, error: "Couldn't reach the server." }; }
}

export function ProductForm({ product, storeId, onSaved, onCancel }: { product: SellerProduct | null; storeId?: string; onSaved: (another?: boolean) => void; onCancel: () => void }) {
  const [d, setD] = useState<Draft>(() => toDraft(product));
  const [current, setCurrent] = useState<SellerProduct | null>(product);
  const [queued, setQueued] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  useEffect(() => { setCurrent(product); setD(toDraft(product)); setQueued([]); setError(""); }, [product]);

  const bodyOf = (live: boolean) => ({
    title: d.title, tagline: d.tagline, highlights: d.highlights.split("\n").map((x) => x.trim()).filter(Boolean), description: d.description, kind: d.kind, badge: d.badge, coverUrl: d.coverUrl, price: d.price, compareAtPrice: d.compareAtPrice || null, currency: d.currency,
    delivery: { maxDownloads: d.maxDownloads, validDays: d.validDays }, successMessage: d.successMessage, status: live ? "live" : "draft",
    seo: { title: d.seoTitle, description: d.seoDescription, handle: d.handle },
  });

  const uploadFile = async (productId: string, file: File): Promise<string> => {
    const fd = new FormData();
    fd.append("file", file);
    try {
      const r = await fetch(`/api/digital-products/products/${productId}/files`, { method: "POST", body: fd });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      return r.ok && j.ok ? "" : String(j.error ?? "Upload failed.");
    } catch { return "Upload failed. Check your connection."; }
  };

  const pickFiles = (list: FileList | null) => {
    if (!list) return;
    const have = (current?.files.length ?? 0) + queued.length;
    const next: File[] = [];
    for (const f of Array.from(list)) {
      const ext = (f.name.split(".").pop() ?? "").toLowerCase();
      if (!(DELIVERABLE_EXTS as readonly string[]).includes(ext)) { setError(`${f.name}: unsupported type. Use ${DELIVERABLE_EXTS.join(", ")}.`); continue; }
      if (f.size > MAX_DELIVERABLE_BYTES) { setError(`${f.name} is larger than ${MAX_DELIVERABLE_BYTES / 1048576} MB.`); continue; }
      if (have + next.length >= MAX_FILES_PER_PRODUCT) { setError(`Up to ${MAX_FILES_PER_PRODUCT} files per product.`); break; }
      next.push(f);
    }
    if (next.length) { setError(""); if (current) void uploadNow(current.id, next); else setQueued((q) => [...q, ...next]); }
    if (fileInput.current) fileInput.current.value = "";
  };

  const uploadNow = async (id: string, files: File[]) => {
    setUploading(true);
    for (const f of files) { const err = await uploadFile(id, f); if (err) { setError(`${f.name}: ${err}`); break; } }
    const r = await api(`/api/digital-products/products/${id}`, "GET");
    if (r.ok) setCurrent(r.product as SellerProduct);
    setUploading(false);
  };

  const removeFile = async (fileId: string) => {
    if (!current) return;
    const r = await api(`/api/digital-products/products/${current.id}/files?fileId=${encodeURIComponent(fileId)}`, "DELETE");
    if (!r.ok) return setError(r.error ?? "Couldn't remove the file.");
    const g = await api(`/api/digital-products/products/${current.id}`, "GET");
    if (g.ok) { const p = g.product as SellerProduct; setCurrent(p); if (p.status !== "live") set({ live: false }); }
  };

  const uploadCover = async (file: File | undefined) => {
    if (!file) return;
    const r = await uploadMedia("image", file);
    if (r.ok) set({ coverUrl: r.url }); else setError(r.error);
  };

  /** `publish` saves the product live in the store, whatever the tick-box says. */
  const save = async (another = false, publish = false) => {
    setBusy(true); setError("");
    const live = publish || d.live;
    const hasFiles = (current?.files.length ?? 0) + queued.length > 0;
    if (live && !hasFiles) { setError("Upload at least one file before publishing."); setBusy(false); return; }
    let id = current?.id ?? "";
    if (!id) {
      // New products are saved as a draft first (files need an id), then published once the files are in.
      const created = await api("/api/digital-products/products", "POST", { ...bodyOf(false), ...(storeId ? { storeId } : {}) });
      if (!created.ok) { setError(created.error ?? "Couldn't save."); setBusy(false); return; }
      id = (created.product as SellerProduct).id;
      for (const f of queued) { const err = await uploadFile(id, f); if (err) { setError(`${f.name}: ${err}. The product was saved as a draft.`); setBusy(false); const g = await api(`/api/digital-products/products/${id}`, "GET"); if (g.ok) { setCurrent(g.product as SellerProduct); setQueued([]); } return; } }
    }
    const out = await api(`/api/digital-products/products/${id}`, "PUT", bodyOf(live));
    setBusy(false);
    if (!out.ok) { setError(out.error ?? "Couldn't save."); return; }
    onSaved(another);
  };

  const nav = (id: string) => document.getElementById(`dpf-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const files = current?.files ?? [];
  const lbl: React.CSSProperties = { fontSize: "0.78rem", fontWeight: 700, display: "grid", gap: 4 };
  const hint: React.CSSProperties = { fontSize: "0.72rem", color: "var(--text-muted)", fontWeight: 400 };

  return (
    <div style={{ display: "grid", gridTemplateColumns: "190px minmax(0, 1fr)", gap: "1.25rem", alignItems: "start" }}>
      <nav aria-label="Sections" style={{ position: "sticky", top: 12, display: "grid", gap: 4 }}>
        <b style={{ fontSize: "0.95rem", marginBottom: 6 }}>{product ? "Edit Product" : "Create Product"}</b>
        {SECTIONS.map(([id, label]) => <button key={id} type="button" className="btn-ghost" style={{ textAlign: "left", fontSize: "0.82rem" }} onClick={() => nav(id)}>{label}</button>)}
      </nav>

      <div style={{ display: "grid", gap: "1rem", minWidth: 0 }}>
        <section id="dpf-info" className="card" style={{ display: "grid", gap: "0.8rem" }}>
          <h2 style={{ fontSize: "1rem", fontWeight: 700 }}>Product Information</h2>
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: "0.82rem" }}>
            <input type="checkbox" checked={d.live} onChange={(e) => set({ live: e.target.checked })} /> Include in online store <span style={hint}>(on = visitors can buy it from your landing pages)</span>
          </label>
          <label style={lbl}>Title <span style={{ color: "var(--red-400)" }}>*</span>
            <input className="input" value={d.title} maxLength={120} placeholder="Enter product name" onChange={(e) => set({ title: e.target.value })} />
          </label>
          <label style={lbl}>Subtitle <span style={hint}>(a short line under the title, e.g. Plan your whole year)</span>
            <input className="input" value={d.tagline} maxLength={80} onChange={(e) => set({ tagline: e.target.value })} />
          </label>
          <label style={lbl}>Highlights <span style={hint}>(one per line, up to 6: shown with check marks in your store)</span>
            <textarea className="input" rows={4} value={d.highlights} placeholder={"Lifetime updates\nVideo walkthrough\nMobile ready"} onChange={(e) => set({ highlights: e.target.value })} />
          </label>
          <label style={lbl}>Description
            <textarea className="input" rows={5} value={d.description} maxLength={5000} placeholder="What the buyer gets, who it is for…" onChange={(e) => set({ description: e.target.value })} />
          </label>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.8rem" }}>
            <label style={lbl}>Type
              <select className="input" value={d.kind} onChange={(e) => set({ kind: e.target.value })}>{PRODUCT_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select>
            </label>
            <label style={lbl}>Product label <span style={hint}>(e.g. Best seller)</span>
              <input className="input" value={d.badge} maxLength={30} onChange={(e) => set({ badge: e.target.value })} />
            </label>
          </div>
          <div style={lbl}>Cover image
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              {d.coverUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={d.coverUrl} alt="" style={{ width: 72, height: 72, objectFit: "cover", borderRadius: 10 }} /> : <div style={{ width: 72, height: 72, borderRadius: 10, background: "var(--bg-hover)", display: "grid", placeItems: "center" }} aria-hidden="true">📘</div>}
              <button type="button" className="btn-secondary" style={{ fontSize: "0.78rem" }} onClick={() => coverInput.current?.click()}>{d.coverUrl ? "Change" : "Upload"}</button>
              {d.coverUrl ? <button type="button" className="btn-ghost" style={{ fontSize: "0.78rem" }} onClick={() => set({ coverUrl: "" })}>Remove</button> : null}
              <input ref={coverInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { void uploadCover(e.target.files?.[0]); e.target.value = ""; }} />
            </div>
          </div>
        </section>

        <section id="dpf-pricing" className="card" style={{ display: "grid", gap: "0.8rem" }}>
          <h2 style={{ fontSize: "1rem", fontWeight: 700 }}>Pricing</h2>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 110px", gap: "0.8rem" }}>
            <label style={lbl}>Amount <span style={{ color: "var(--red-400)" }}>*</span>
              <input className="input" inputMode="decimal" value={d.price} placeholder="499" onChange={(e) => set({ price: e.target.value })} />
            </label>
            <label style={lbl}>Compare-at price
              <input className="input" inputMode="decimal" value={d.compareAtPrice} placeholder="Optional" onChange={(e) => set({ compareAtPrice: e.target.value })} />
            </label>
            <label style={lbl}>Currency
              <select className="input" value={d.currency} onChange={(e) => set({ currency: e.target.value })}>{CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}</select>
            </label>
          </div>
          <p style={{ ...hint, margin: 0 }}>One-time payment. Buyers pay with the gateways you connected under Settings → Payments.</p>
        </section>

        <section id="dpf-delivery" className="card" style={{ display: "grid", gap: "0.8rem" }}>
          <h2 style={{ fontSize: "1rem", fontWeight: 700 }}>Delivery</h2>
          <p style={{ ...hint, margin: 0 }}>The files below are private. A buyer gets them only after paying, through a link that expires.</p>
          <div style={{ display: "grid", gap: 6 }}>
            {files.map((f) => (
              <div key={f.id} style={{ display: "flex", gap: 8, alignItems: "center", padding: "8px 10px", border: "1px solid var(--border)", borderRadius: 10, fontSize: "0.82rem" }}>
                <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>📄 {f.name} <span style={hint}>{f.ext.toUpperCase()} · {sizeLabel(f.size)}</span></span>
                <button type="button" className="btn-ghost" style={{ fontSize: "0.75rem", color: "var(--red-400)" }} onClick={() => void removeFile(f.id)}>Remove</button>
              </div>
            ))}
            {queued.map((f, i) => (
              <div key={`${f.name}-${i}`} style={{ display: "flex", gap: 8, alignItems: "center", padding: "8px 10px", border: "1px dashed var(--border)", borderRadius: 10, fontSize: "0.82rem" }}>
                <span style={{ flex: 1 }}>📄 {f.name} <span style={hint}>uploads when you save</span></span>
                <button type="button" className="btn-ghost" style={{ fontSize: "0.75rem" }} onClick={() => setQueued((q) => q.filter((_, j) => j !== i))}>Remove</button>
              </div>
            ))}
          </div>
          <div>
            <button type="button" className="btn-secondary" style={{ fontSize: "0.8rem" }} disabled={uploading || files.length + queued.length >= MAX_FILES_PER_PRODUCT} onClick={() => fileInput.current?.click()}>{uploading ? "Uploading…" : "＋ Add file"}</button>
            <input ref={fileInput} type="file" multiple hidden accept={DELIVERABLE_EXTS.map((e) => `.${e}`).join(",")} onChange={(e) => pickFiles(e.target.files)} />
            <span style={{ ...hint, marginLeft: 10 }}>{DELIVERABLE_EXTS.join(", ")} · up to {MAX_DELIVERABLE_BYTES / 1048576} MB each · max {MAX_FILES_PER_PRODUCT} files</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.8rem" }}>
            <label style={lbl}>Downloads allowed per file
              <input className="input" type="number" min={1} max={50} value={d.maxDownloads} onChange={(e) => set({ maxDownloads: e.target.value })} />
            </label>
            <label style={lbl}>Link valid for (days)
              <input className="input" type="number" min={1} max={365} value={d.validDays} onChange={(e) => set({ validDays: e.target.value })} />
            </label>
          </div>
          <label style={lbl}>Message after payment
            <input className="input" value={d.successMessage} maxLength={300} onChange={(e) => set({ successMessage: e.target.value })} />
          </label>
        </section>

        <section id="dpf-seo" className="card" style={{ display: "grid", gap: "0.8rem" }}>
          <h2 style={{ fontSize: "1rem", fontWeight: 700 }}>Search Engine Listing</h2>
          <label style={lbl}>SEO Title <span style={hint}>{d.seoTitle.length} / 70</span>
            <input className="input" value={d.seoTitle} maxLength={70} placeholder="Enter the SEO title" onChange={(e) => set({ seoTitle: e.target.value })} />
          </label>
          <label style={lbl}>SEO Description <span style={hint}>{d.seoDescription.length} / 155</span>
            <textarea className="input" rows={3} value={d.seoDescription} maxLength={155} placeholder="Enter the SEO Description" onChange={(e) => set({ seoDescription: e.target.value })} />
          </label>
          <label style={lbl}>Handle
            <input className="input" value={d.handle} placeholder="/product/" onChange={(e) => set({ handle: e.target.value })} />
          </label>
        </section>

        {error ? <div className="card" role="alert" style={{ color: "var(--red-400)", fontSize: "0.82rem" }}>{error}</div> : null}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button type="button" className="btn-secondary" onClick={onCancel}>Cancel</button>
          <button type="button" className="btn-secondary" disabled={busy || uploading} onClick={() => void save(true)}>Save &amp; add another</button>
          {d.live ? (
            <button type="button" className="btn-primary" disabled={busy || uploading} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button>
          ) : (
            <>
              <button type="button" className="btn-secondary" disabled={busy || uploading} onClick={() => void save()}>Save as draft</button>
              <button type="button" className="btn-primary" disabled={busy || uploading} onClick={() => void save(false, true)}>{busy ? "Saving…" : "Save & make live"}</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
