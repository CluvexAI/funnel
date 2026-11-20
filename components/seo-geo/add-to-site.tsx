"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

interface SiteRow { id: string; name: string; status: "draft" | "published" }
interface Preview { outline: { kind: string; text: string }[]; skipped: string[]; slug: string; name: string; baseRev: number; siteName: string; published: boolean }

async function call<T>(url: string, method = "GET", body?: unknown): Promise<{ ok: boolean; error?: string; data: T }> {
  try {
    const r = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
    const j = (await r.json().catch(() => ({}))) as T & { error?: string };
    return { ok: r.ok, error: j.error, data: j };
  } catch { return { ok: false, error: "Could not reach the server.", data: {} as T }; }
}

/** Adds a saved Content Creation draft to a Website Builder site as a new page of its draft. Preview first; never published. */
export function AddToSite({ contentId, unsaved }: { contentId: string; unsaved: boolean }) {
  const [sites, setSites] = useState<SiteRow[] | null>(null);
  const [siteId, setSiteId] = useState("");
  const [prev, setPrev] = useState<Preview | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [added, setAdded] = useState<{ siteId: string; slug: string; skipped: string[] } | null>(null);
  useEffect(() => { setPrev(null); setAdded(null); setErr(""); }, [contentId]);

  const load = async () => { const r = await call<{ sites?: SiteRow[] }>("/api/seo-geo/pages/sites"); setSites(r.ok && r.data.sites ? r.data.sites : []); };
  const preview = async () => {
    setErr(""); setBusy("preview"); setAdded(null);
    const r = await call<Preview>(`/api/seo-geo/content/${contentId}/to-page`, "POST", { action: "preview", siteId });
    setBusy("");
    if (!r.ok || !r.data.outline) { setErr(r.error ?? "Could not prepare the page."); return; }
    setPrev(r.data);
  };
  const apply = async () => {
    if (!prev) return;
    setErr(""); setBusy("apply");
    const r = await call<{ siteId: string; slug: string; skipped: string[] }>(`/api/seo-geo/content/${contentId}/to-page`, "POST", { action: "apply", siteId, baseRev: prev.baseRev });
    setBusy("");
    if (!r.ok) { setErr(r.error ?? "Could not add the page."); if (r.error?.includes("changed")) setPrev(null); return; }
    setAdded(r.data); setPrev(null);
  };

  return (
    <div className="card" style={{ display: "grid", gap: 10, marginBottom: "1rem" }}>
      <strong>Add as a new page to my Website Builder site</strong>
      <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--text-secondary)" }}>Adds this draft as a new page in the site&apos;s <strong>draft</strong>. Nothing is published and no existing page is changed. Parts that still have a gap are left out and listed.</p>
      {unsaved ? <p style={{ margin: 0, fontSize: "0.8rem", color: "#B45309" }}>You have unsaved edits. Save the draft first: the page is built from the saved version.</p> : null}
      {!sites ? <div><button type="button" className="btn btn-secondary" onClick={() => void load()}>Choose my site</button></div> : sites.length === 0 ? <p style={{ margin: 0, fontSize: "0.84rem" }}>You have no Website Builder sites yet. <Link href="/website-builder">Create one</Link>.</p> : (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <label htmlFor="ats-site" style={{ fontSize: "0.78rem", fontWeight: 700 }}>Site</label>
          <select id="ats-site" className="input" value={siteId} onChange={(e) => { setSiteId(e.target.value); setPrev(null); setAdded(null); }}><option value="">Choose a site…</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}{s.status === "published" ? "" : " (draft)"}</option>)}</select>
          <button type="button" className="btn btn-primary" disabled={!siteId || unsaved || busy === "preview"} onClick={() => void preview()}>{busy === "preview" ? "Preparing…" : "Show me the page"}</button>
        </div>
      )}
      {err ? <p role="alert" style={{ margin: 0, color: "var(--danger, #EF4444)", fontSize: "0.82rem" }}>{err}</p> : null}
      {added ? <p role="status" style={{ margin: 0, fontSize: "0.84rem" }}><strong>✓ Page added to your draft at /{added.slug}.</strong>{added.skipped.length ? ` Left out: ${added.skipped.join("; ")}.` : ""} Review it in the editor, add it to your menu and publish when you are happy. <Link href={`/website-builder/${added.siteId}/editor`}>Open in Website Builder</Link></p> : null}
      {prev ? (
        <div style={{ display: "grid", gap: 8, fontSize: "0.82rem" }}>
          <div><strong>{prev.name}</strong> <span style={{ color: "var(--text-muted)" }}>will be added to {prev.siteName} at /{prev.slug}{prev.published ? " (the site is published; visitors see nothing until you publish again)" : ""}</span></div>
          <ul style={{ margin: 0, paddingLeft: "1.2rem" }}>{prev.outline.map((o, i) => <li key={i}><strong>{o.kind}:</strong> <span style={{ overflowWrap: "anywhere" }}>{o.text.slice(0, 160)}</span></li>)}</ul>
          {prev.skipped.length ? <p style={{ margin: 0, color: "#B45309" }}>Left out because they need facts first: {prev.skipped.join("; ")}.</p> : null}
          <div><button type="button" className="btn btn-primary" disabled={busy === "apply"} onClick={() => void apply()}>{busy === "apply" ? "Adding…" : "Add this page to my draft"}</button></div>
        </div>
      ) : null}
    </div>
  );
}
