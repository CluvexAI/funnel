"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Modal } from "@/components/websites/modal";
import { downloadPng, downloadSvg, setAsBrandLogo } from "@/lib/logos/export-client";
import type { LogoRecord } from "@/lib/logos/types";
import { LmStyle } from "./lm";
import { LogoView } from "./logo-view";

interface List { logos: LogoRecord[]; count: number; limit: number | null; canCreate: boolean; blockedReason: string }
const when = (t: number) => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

async function call(url: string, method: string, body?: unknown): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    return { ok: res.ok && j.ok !== false, error: j.error };
  } catch { return { ok: false, error: "Could not reach the server." }; }
}

/** My Logos: every saved logo, with Create logo, rename, duplicate, download, set as brand logo and delete. */
export function LogosHome() {
  const [data, setData] = useState<List | null | undefined>(undefined);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  const [deleting, setDeleting] = useState<LogoRecord | null>(null);
  const [renaming, setRenaming] = useState<LogoRecord | null>(null);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/logos", { cache: "no-store" });
      const j = (await res.json().catch(() => ({}))) as Partial<List>;
      setData(res.ok && j.logos ? (j as List) : null);
    } catch { setData(null); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const flash = (m: string) => { setMsg(m); window.setTimeout(() => setMsg(""), 4000); };
  const act = async (url: string, method: string, ok: string, body?: unknown) => { const r = await call(url, method, body); flash(r.ok ? ok : r.error ?? "Something went wrong."); if (r.ok) await load(); return r.ok; };
  const shown = (data?.logos ?? []).filter((l) => !q.trim() || l.name.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <div className="lm">
      <LmStyle />
      <div className="page-header" style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
        <div>
          <Link href="/tool-library" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.82rem", color: "var(--text-secondary)", textDecoration: "none", marginBottom: 8 }}>← Back to Tool Library</Link>
          <h1 className="page-title">Logo Maker <span className="lm-beta">BETA</span></h1>
          <p className="page-subtitle">Make a logo from your brand details, icons, colours and slogan, then edit it until it is right.{data?.limit != null ? ` ${data.count} of ${data.limit} logos used.` : ""}</p>
        </div>
        {data && data.canCreate ? <Link className="btn btn-primary" href="/logo-maker/new?fresh=1">+ Create logo</Link> : <button type="button" className="btn btn-primary" disabled title={data?.blockedReason}>+ Create logo</button>}
      </div>
      {data && !data.canCreate ? <p role="alert" style={{ color: "var(--warning, #EAB308)", fontSize: "0.85rem" }}>{data.blockedReason} Ask support to raise it.</p> : null}
      {msg ? <p role="status" style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 8, padding: "0.5rem 0.8rem", fontSize: "0.82rem" }}>{msg}</p> : null}

      {data === undefined ? <p style={{ color: "var(--text-muted)" }}>Loading…</p> : null}
      {data === null ? <div className="card"><p style={{ margin: 0 }}>Logo Maker isn&apos;t available for this account. Ask support to switch it on.</p></div> : null}

      {data && data.logos.length === 0 ? (
        <div className="card" style={{ textAlign: "center", padding: "2.5rem 1rem" }}>
          <div aria-hidden style={{ fontSize: "2rem" }}>🎨</div>
          <h2 style={{ margin: "0.5rem 0 0.25rem", fontSize: "1.1rem" }}>No logos yet</h2>
          <p style={{ color: "var(--text-muted)", margin: "0 auto 1rem", maxWidth: 520 }}>In five steps: your brand details, icons, colours, a slogan, and then a set of logos to choose from and edit.</p>
          {data.canCreate ? <Link className="btn btn-primary" href="/logo-maker/new?fresh=1">+ Create logo</Link> : null}
        </div>
      ) : null}

      {data && data.logos.length > 0 ? (
        <>
          <input className="input" aria-label="Search logos" placeholder="Search logos" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 320, marginBottom: "1rem" }} />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(260px, 100%), 1fr))", gap: "1rem" }}>
            {shown.map((l) => (
              <div key={l.id} className="card" style={{ display: "grid", gap: "0.6rem", alignContent: "start", padding: "0.8rem" }}>
                <Link href={`/logo-maker/${l.id}`} aria-label={`Edit ${l.name}`} style={{ display: "block", borderRadius: 12, overflow: "hidden", border: "1px solid var(--border)", background: "#FFFFFF" }}>
                  <LogoView spec={l.spec} previewBg={l.spec.bg.kind === "none" ? "#FFFFFF" : undefined} label={`${l.name} logo`} />
                </Link>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
                  <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.name}</strong>
                  <span style={{ fontSize: "0.7rem", color: "var(--text-muted)", whiteSpace: "nowrap" }}>edited {when(l.updatedAt)}</span>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <Link className="btn btn-primary" href={`/logo-maker/${l.id}`}>Edit</Link>
                  <button type="button" className="btn btn-secondary" onClick={() => void downloadPng(l.spec, 1024)}>PNG</button>
                  <details style={{ position: "relative" }}>
                    <summary className="btn btn-ghost" style={{ listStyle: "none", cursor: "pointer" }} aria-label="More actions">⋯</summary>
                    <div style={{ position: "absolute", right: 0, zIndex: 5, background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 8, padding: 4, display: "grid", minWidth: 190 }}>
                      <button type="button" className="btn btn-ghost" onClick={() => { setRenaming(l); setNewName(l.name); }}>Rename</button>
                      <button type="button" className="btn btn-ghost" onClick={() => act(`/api/logos/${l.id}/duplicate`, "POST", "Logo duplicated.")}>Duplicate</button>
                      <button type="button" className="btn btn-ghost" onClick={() => downloadSvg(l.spec)}>Download SVG</button>
                      <button type="button" className="btn btn-ghost" onClick={() => setAsBrandLogo(l.spec).then(() => flash("Set as your brand logo (Settings → Branding)."), (e: Error) => flash(e.message))}>Set as my brand logo</button>
                      <button type="button" className="btn btn-ghost" onClick={() => setDeleting(l)}>Delete</button>
                    </div>
                  </details>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : null}

      {deleting ? (
        <Modal title="Delete logo?" onClose={() => { if (!busy) setDeleting(null); }} footer={<>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setDeleting(null)}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={busy} style={{ background: "var(--danger, #EF4444)", borderColor: "var(--danger, #EF4444)" }} onClick={async () => { setBusy(true); await act(`/api/logos/${deleting.id}`, "DELETE", "Logo deleted."); setBusy(false); setDeleting(null); }}>{busy ? "Deleting…" : "Delete logo"}</button>
        </>}>
          <p style={{ margin: 0 }}>You are about to delete <strong>{deleting.name}</strong> and its shortlist. This can&apos;t be undone. Logos you already downloaded are not affected.</p>
        </Modal>
      ) : null}

      {renaming ? (
        <Modal title="Rename logo" onClose={() => setRenaming(null)} footer={<>
          <button type="button" className="btn btn-secondary" onClick={() => setRenaming(null)}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={newName.trim().length < 2} onClick={async () => { if (await act(`/api/logos/${renaming.id}`, "PATCH", "Renamed.", { name: newName.trim() })) setRenaming(null); }}>Save</button>
        </>}>
          <label htmlFor="lg-rename" style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, marginBottom: 4 }}>Logo name</label>
          <input id="lg-rename" className="input" autoFocus style={{ width: "100%", boxSizing: "border-box" }} maxLength={40} value={newName} onChange={(e) => setNewName(e.target.value)} />
        </Modal>
      ) : null}
    </div>
  );
}
