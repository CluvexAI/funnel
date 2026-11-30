"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Modal } from "@/components/websites/modal";
import type { ThumbnailProject } from "@/lib/thumbnails/types";
import { api, saveFromUrl, type ListData } from "./api";
import { ThumbView, TgStyle } from "./thumb-view";

const when = (t: number) => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

/** My thumbnails: every project, with Create thumbnails, rename and delete. */
export function ThumbnailsHome() {
  const [data, setData] = useState<ListData | null | undefined>(undefined);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  const [deleting, setDeleting] = useState<ThumbnailProject | null>(null);
  const [renaming, setRenaming] = useState<ThumbnailProject | null>(null);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await api<ListData>("/api/thumbnails");
    setData(r.ok ? r.data : null);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const flash = (m: string) => { setMsg(m); window.setTimeout(() => setMsg(""), 4000); };
  const [downloading, setDownloading] = useState("");

  /** Downloads the project's cover thumbnail (the favourite, or the first one) as a 1280 x 720 file. */
  async function download(p: ThumbnailProject, format: "jpg" | "png") {
    const cover = p.variants.find((v) => v.favourite) ?? p.variants[0];
    if (!cover) return;
    setDownloading(`${p.id}-${format}`);
    const r = await api<{ url: string; ext: string }>(`/api/thumbnails/${p.id}/variants/${cover.id}/export`, "POST", { format });
    setDownloading("");
    if (!r.ok) return flash(r.error);
    saveFromUrl(r.data.url, `${p.name.replace(/[^\w-]+/g, "-").slice(0, 40) || "thumbnail"}.${r.data.ext}`);
    flash(`Downloaded a 1280 × 720 ${r.data.ext.toUpperCase()}.`);
  }
  const shown = (data?.projects ?? []).filter((p) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <div>
      <TgStyle />
      <div className="page-header" style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
        <div>
          <Link href="/tool-library" style={{ display: "inline-flex", fontSize: "0.82rem", color: "var(--text-secondary)", textDecoration: "none", marginBottom: 8 }}>← Back to Tool Library</Link>
          <h1 className="page-title">Thumbnail Generator</h1>
          <p className="page-subtitle">Give a video title and get several different YouTube thumbnails to choose from. Edit any of them, download, or set one on your channel.{data?.limit != null ? ` ${data.count} of ${data.limit} projects used.` : ""}</p>
        </div>
        {data && data.canCreate ? <Link className="btn btn-primary" href="/thumbnail-generator/new">+ Create thumbnails</Link> : <button type="button" className="btn btn-primary" disabled title={data?.blockedReason}>+ Create thumbnails</button>}
      </div>
      {data && !data.canCreate ? <p role="alert" style={{ color: "var(--warning, #EAB308)", fontSize: "0.85rem" }}>{data.blockedReason} Ask support to raise it.</p> : null}
      {msg ? <p role="status" style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 8, padding: "0.5rem 0.8rem", fontSize: "0.82rem" }}>{msg}</p> : null}

      {data === undefined ? <p style={{ color: "var(--text-muted)" }}>Loading…</p> : null}
      {data === null ? <div className="card"><p style={{ margin: 0 }}>Thumbnail Generator isn&apos;t available for this account. Ask support to switch it on.</p></div> : null}

      {data && data.projects.length === 0 ? (
        <div className="card" style={{ textAlign: "center", padding: "2.5rem 1rem" }}>
          <div aria-hidden style={{ fontSize: "2rem" }}>🖼️</div>
          <h2 style={{ margin: "0.5rem 0 0.25rem", fontSize: "1.1rem" }}>No thumbnails yet</h2>
          <p style={{ color: "var(--text-muted)", margin: "0 auto 1rem", maxWidth: 520 }}>Three short steps: the video, the look, then six different thumbnails to compare at real YouTube sizes.</p>
          {data.canCreate ? <Link className="btn btn-primary" href="/thumbnail-generator/new">+ Create thumbnails</Link> : null}
        </div>
      ) : null}

      {data && data.projects.length > 0 ? (
        <>
          <input className="input" aria-label="Search projects" placeholder="Search projects" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 320, marginBottom: "1rem" }} />
          <div className="tg-grid">
            {shown.map((p) => {
              const cover = p.variants.find((v) => v.favourite) ?? p.variants[0];
              return (
                <div key={p.id} className="tg-card" style={{ display: "grid", gap: "0.6rem", alignContent: "start", padding: "0.8rem" }}>
                  <Link href={`/thumbnail-generator/${p.id}`} aria-label={`Open ${p.name}`} style={{ display: "block", borderRadius: 10, overflow: "hidden", border: "1px solid var(--border)", background: "var(--bg-elevated)", aspectRatio: "16 / 9" }}>
                    {cover ? <ThumbView spec={cover.spec} idPrefix={`h-${p.id}`} label={p.name} fit={(cover.spec.aspect ?? "16:9") !== "16:9"} /> : <div style={{ display: "grid", placeItems: "center", height: "100%", color: "var(--text-muted)", fontSize: "0.8rem" }}>{p.status === "failed" ? "Could not be made" : "No thumbnails yet"}</div>}
                  </Link>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
                    <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</strong>
                    <span style={{ fontSize: "0.7rem", color: "var(--text-muted)", whiteSpace: "nowrap" }}>{p.variants.length} · {when(p.updatedAt)}</span>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <Link className="btn btn-primary" href={`/thumbnail-generator/${p.id}`}>Open</Link>
                    {cover ? (["jpg", "png"] as const).map((f) => <button key={f} type="button" className="btn btn-secondary" disabled={downloading !== ""} aria-label={`Download ${p.name} as ${f.toUpperCase()}`} onClick={() => void download(p, f)}>{downloading === `${p.id}-${f}` ? "…" : `↓ ${f.toUpperCase()}`}</button>) : null}
                    <button type="button" className="btn btn-secondary" onClick={() => { setRenaming(p); setNewName(p.name); }}>Rename</button>
                    <button type="button" className="btn btn-ghost" onClick={() => setDeleting(p)}>Delete</button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : null}

      {deleting ? (
        <Modal title="Delete project?" onClose={() => { if (!busy) setDeleting(null); }} footer={<>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setDeleting(null)}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={busy} style={{ background: "var(--danger, #EF4444)", borderColor: "var(--danger, #EF4444)" }} onClick={async () => { setBusy(true); const r = await api(`/api/thumbnails/${deleting.id}`, "DELETE"); setBusy(false); setDeleting(null); flash(r.ok ? "Project deleted." : r.error); await load(); }}>{busy ? "Deleting…" : "Delete project"}</button>
        </>}>
          <p style={{ margin: 0 }}>You are about to delete <strong>{deleting.name}</strong> and all its thumbnails. This can&apos;t be undone. Files you already downloaded, or set on YouTube, are not affected.</p>
        </Modal>
      ) : null}

      {renaming ? (
        <Modal title="Rename project" onClose={() => setRenaming(null)} footer={<>
          <button type="button" className="btn btn-secondary" onClick={() => setRenaming(null)}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={newName.trim().length < 2} onClick={async () => { const r = await api(`/api/thumbnails/${renaming.id}`, "PATCH", { name: newName.trim() }); flash(r.ok ? "Renamed." : r.error); if (r.ok) { setRenaming(null); await load(); } }}>Save</button>
        </>}>
          <label htmlFor="tg-rename" className="tg-lbl">Project name</label>
          <input id="tg-rename" className="input" autoFocus style={{ width: "100%", boxSizing: "border-box" }} maxLength={60} value={newName} onChange={(e) => setNewName(e.target.value)} />
        </Modal>
      ) : null}
    </div>
  );
}
