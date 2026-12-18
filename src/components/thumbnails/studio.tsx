"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Modal } from "@/components/websites/modal";
import { scoreSpec } from "@/lib/thumbnails/score";
import type { ThumbnailProject, ThumbnailSpec } from "@/lib/thumbnails/types";
import { api, downloadZip, saveFromUrl, type ChannelChoice, type ListData, type ProjectData, type VideoChoice } from "./api";
import { ColourDialog } from "./colour-dialog";
import { EditorDrawer } from "./editor-drawer";
import { FeedPreview, type FeedMode } from "./feed-preview";
import { TgStyle } from "./thumb-view";
import { VariantCard } from "./variant-card";

type View = "grid" | FeedMode;
const SAVE_DELAY = 700;

/** The variant studio: a grid of thumbnails at real sizes, the YouTube feed mock, the editor, exports and "Set on YouTube". */
export function ThumbnailStudio({ id }: { id: string }) {
  const [project, setProject] = useState<ThumbnailProject | null | undefined>(undefined);
  const [view, setView] = useState<View>("grid");
  const [picked, setPicked] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [info, setInfo] = useState<ListData | null>(null);
  const [publishing, setPublishing] = useState<string | null>(null);
  const [colouring, setColouring] = useState<string | null>(null);
  const rev = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<{ vid: string; spec: ThumbnailSpec } | null>(null);

  const adopt = useCallback((p: ThumbnailProject) => { rev.current = p.rev; setProject(p); }, []);
  const load = useCallback(async () => {
    const r = await api<{ project: ThumbnailProject }>(`/api/thumbnails/${id}`);
    if (r.ok) adopt(r.data.project); else setProject(null);
  }, [id, adopt]);
  useEffect(() => { void load(); void api<ListData>("/api/thumbnails").then((r) => { if (r.ok) setInfo(r.data); }); }, [load]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const flash = (m: string, bad = false) => { if (bad) { setErr(m); setMsg(""); } else { setMsg(m); setErr(""); } window.setTimeout(() => { setMsg(""); setErr(""); }, 5000); };

  async function flushSave() {
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    setSaving("saving");
    const r = await api<{ project: ThumbnailProject }>(`/api/thumbnails/${id}`, "PATCH", { variant: { id: p.vid, spec: p.spec }, baseRev: rev.current });
    if (!r.ok) { setSaving("error"); flash(r.status === 409 ? "This project was changed in another tab. Reload to see the latest." : r.error, true); return; }
    rev.current = r.data.project.rev;
    setProject((cur) => (cur ? { ...cur, rev: r.data.project.rev, variants: cur.variants.map((v) => { const s = r.data.project.variants.find((x) => x.id === v.id); return s && v.id === p.vid ? { ...v, score: s.score, quality: undefined, exportUrl: undefined } : v; }) } : cur));
    setSaving("saved");
  }

  async function checkQuality(vid: string) {
    setBusy(vid);
    const r = await api<{ project: ThumbnailProject }>(`/api/thumbnails/${id}/variants/${vid}/quality`, "POST");
    setBusy("");
    if (!r.ok) { flash(r.error, true); return; }
    rev.current = r.data.project.rev;
    setProject(r.data.project);
  }

  function edit(vid: string, spec: ThumbnailSpec) {
    setProject((cur) => (cur ? { ...cur, variants: cur.variants.map((v) => (v.id === vid ? { ...v, spec, score: scoreSpec(spec, { title: cur.brief.title }), quality: undefined, exportUrl: undefined } : v)) } : cur));
    pending.current = { vid, spec };
    setSaving("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flushSave(), SAVE_DELAY);
  }
  /** The Save button: saves a pending edit now (the editor also saves by itself a moment after every change). */
  async function saveNow() { if (timer.current) clearTimeout(timer.current); if (pending.current) await flushSave(); else setSaving("saved"); }
  async function closeEditor() { if (timer.current) clearTimeout(timer.current); await flushSave(); setEditing(null); setSaving("idle"); }

  async function patch(body: unknown, ok = "") {
    const r = await api<{ project: ThumbnailProject }>(`/api/thumbnails/${id}`, "PATCH", body);
    if (r.ok) { adopt(r.data.project); if (ok) flash(ok); } else flash(r.error, true);
  }

  async function exportOne(vid: string, format: "jpg" | "png") {
    // The server renders the saved design, so a pending edit is saved first.
    if (timer.current) clearTimeout(timer.current);
    await flushSave();
    setBusy(vid);
    const r = await api<{ url: string; ext: string }>(`/api/thumbnails/${id}/variants/${vid}/export`, "POST", { format });
    setBusy("");
    if (!r.ok) return flash(r.error, true);
    saveFromUrl(r.data.url, `thumbnail.${r.data.ext}`);
    flash(`Downloaded a 1280 × 720 ${r.data.ext.toUpperCase()}.`);
  }

  async function regenerate(vid: string) {
    setBusy(vid);
    const r = await api<ProjectData>(`/api/thumbnails/${id}/variants/${vid}/regenerate`, "POST", {});
    setBusy("");
    if (r.ok) { adopt(r.data.project); flash("Made a new version."); } else flash(r.error, true);
  }

  async function more(count: number) {
    setBusy("more");
    const r = await api<ProjectData>(`/api/thumbnails/${id}/generate`, "POST", { count });
    setBusy("");
    if (r.ok) { adopt(r.data.project); flash(r.data.fallbacks ? `Made ${count} more. ${r.data.fallbacks} used designed art because the AI image was not available.` : `Made ${count} more.`); } else flash(r.error, true);
  }

  async function zip(pack: boolean) {
    setBusy("zip");
    const r = await downloadZip(id, picked, pack);
    setBusy("");
    flash(r.ok ? (pack ? "A/B pack downloaded. Open HOW-TO-AB-TEST.txt for the steps." : "Downloaded.") : r.error, !r.ok);
  }

  if (project === undefined) return <p style={{ color: "var(--text-muted)" }}>Loading…</p>;
  if (project === null) return <div className="card"><p style={{ margin: 0 }}>Project not found. <Link href="/thumbnail-generator" style={{ color: "var(--accent)" }}>Back to My thumbnails</Link></p></div>;

  const variants = project.variants.slice().sort((a, b) => Number(b.favourite) - Number(a.favourite) || b.score.total - a.score.total);
  const editingVariant = editing ? project.variants.find((v) => v.id === editing) : undefined;
  const colouringVariant = colouring ? project.variants.find((v) => v.id === colouring) : undefined;
  const toggle = (vid: string) => setPicked((p) => (p.includes(vid) ? p.filter((x) => x !== vid) : [...p, vid]));
  const moreUnits = info ? (info.model ? 1 : 0) + (project.brief.background === "ai" && info.aiImages ? 6 : 0) : 0;

  return (
    <div>
      <TgStyle />
      <div className="page-header" style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
        <div>
          <Link href="/thumbnail-generator" style={{ display: "inline-flex", fontSize: "0.82rem", color: "var(--text-secondary)", textDecoration: "none", marginBottom: 8 }}>← My thumbnails</Link>
          <h1 className="page-title">{project.name}</h1>
          <p className="page-subtitle">{project.brief.title}{project.published ? ` · Live on YouTube (video ${project.published.videoId})` : ""}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
          <button type="button" className="btn btn-secondary" disabled={!!busy} onClick={() => void more(6)}>{busy === "more" ? "Making…" : `+ 6 more${info && info.price && moreUnits ? ` (${moreUnits * info.price} credits)` : ""}`}</button>
        </div>
      </div>

      {msg ? <p role="status" style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 8, padding: "0.5rem 0.8rem", fontSize: "0.82rem" }}>{msg}</p> : null}
      {err ? <p role="alert" style={{ color: "var(--danger, #EF4444)", fontSize: "0.85rem" }}>{err}</p> : null}
      {project.status === "failed" && !variants.length ? <p role="alert" style={{ color: "var(--danger, #EF4444)" }}>{project.error ?? "The thumbnails could not be made."} Try &quot;+ 6 more&quot;.</p> : null}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", margin: "0.5rem 0 1rem" }}>
        <div role="group" aria-label="View" style={{ display: "flex", gap: 4 }}>
          {([["grid", "Grid"], ["desktop", "YouTube desktop"], ["mobile", "YouTube phone"]] as const).map(([k, n]) => <button key={k} type="button" aria-pressed={view === k} className={view === k ? "btn btn-primary" : "btn btn-secondary"} onClick={() => setView(k)}>{n}</button>)}
        </div>
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: "0.8rem", color: "var(--text-secondary)" }}>{picked.length} selected</span>
        <button type="button" className="btn btn-secondary" disabled={!picked.length || !!busy} onClick={() => void zip(false)}>Download .zip</button>
        <button type="button" className="btn btn-secondary" disabled={!picked.length || picked.length > 3 || !!busy} title="Pick up to three thumbnails" onClick={() => void zip(true)}>A/B pack</button>
        <button type="button" className="btn btn-primary" disabled={picked.length !== 1} title="Pick one thumbnail" onClick={() => setPublishing(picked[0])}>Set on YouTube</button>
      </div>

      {view === "grid" ? (
        <div className="tg-grid">
          {variants.map((v) => (
            <VariantCard key={v.id} v={v} picked={picked.includes(v.id)} busy={busy === v.id}
              onPick={() => toggle(v.id)} onEdit={() => setEditing(v.id)} onFavourite={() => void patch({ favourite: { id: v.id, value: !v.favourite } })}
              onRegenerate={() => void regenerate(v.id)} onColours={() => setColouring(v.id)} onDuplicate={() => void patch({ duplicate: v.id }, "Duplicated.")}
              onRemove={() => { setPicked((p) => p.filter((x) => x !== v.id)); void patch({ remove: v.id }, "Removed."); }} onExport={(f) => void exportOne(v.id, f)} onCheck={() => void checkQuality(v.id)} />
          ))}
        </div>
      ) : <FeedPreview variants={variants} title={project.brief.title} mode={view} />}

      {project.variants.length === 0 && project.status !== "failed" ? <div className="card"><p style={{ margin: 0 }}>No thumbnails in this project yet. Use &quot;+ 6 more&quot; to make some.</p></div> : null}

      {editingVariant ? <EditorDrawer spec={editingVariant.spec} brief={project.brief} title={project.brief.title} saving={saving} exporting={busy === editingVariant.id} ai={{ available: !!info?.aiImages, price: info?.price ?? 0, make: async (prompt) => { const r = await api<{ url: string }>(`/api/thumbnails/${id}/variants/${editingVariant.id}/background`, "POST", { prompt }); return r.ok ? { ok: true, url: r.data.url } : { ok: false, error: r.error }; } }} onChange={(s) => edit(editingVariant.id, s)} onClose={() => void closeEditor()} onDownload={(f) => void exportOne(editingVariant.id, f)} onSave={() => void saveNow()} /> : null}
      {colouringVariant ? <ColourDialog variant={colouringVariant} onClose={() => setColouring(null)} onAdd={async (themes) => {
        const r = await api<{ project: ThumbnailProject }>(`/api/thumbnails/${id}`, "PATCH", { colours: { id: colouringVariant.id, themes } });
        if (!r.ok) return r.error;
        adopt(r.data.project); setColouring(null); flash(`Added ${themes.length} colour variation${themes.length === 1 ? "" : "s"}.`);
        return null;
      }} /> : null}
      {publishing ? <PublishDialog projectId={id} variantId={publishing} onClose={() => setPublishing(null)} onDone={(videoId) => { setPublishing(null); flash("Done: the thumbnail is live on that video."); setProject((p) => (p ? { ...p, published: { videoId, variantId: publishing, at: Date.now() } } : p)); }} /> : null}
    </div>
  );
}

/** Pick one of the channel's recent videos and set the thumbnail on it. Shows YouTube's own reason when it refuses (an unverified channel is the usual one). */
function PublishDialog({ projectId, variantId, onClose, onDone }: { projectId: string; variantId: string; onClose: () => void; onDone: (videoId: string) => void }) {
  const [channels, setChannels] = useState<ChannelChoice[] | null>(null);
  const [account, setAccount] = useState("");
  const [videos, setVideos] = useState<VideoChoice[]>([]);
  const [videoId, setVideoId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => { void api<{ channels: ChannelChoice[] }>("/api/thumbnails/youtube/videos").then((r) => { if (r.ok) { setChannels(r.data.channels); if (r.data.channels[0]) setAccount(r.data.channels[0].id); } else setError(r.error); }); }, []);
  useEffect(() => {
    if (!account) return;
    let live = true;
    setVideos([]); setVideoId(""); setError("");
    void api<{ videos: VideoChoice[] }>(`/api/thumbnails/youtube/videos?accountId=${encodeURIComponent(account)}`).then((r) => { if (!live) return; if (r.ok) setVideos(r.data.videos); else setError(r.error); });
    return () => { live = false; };
  }, [account]);

  async function go() {
    setBusy(true); setError("");
    const r = await api(`/api/thumbnails/${projectId}/publish`, "POST", { variantId, videoId, accountId: account });
    setBusy(false);
    if (r.ok) onDone(videoId); else setError(r.error);
  }

  return (
    <Modal title="Set on YouTube" onClose={() => { if (!busy) onClose(); }} footer={<>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
      <button type="button" className="btn btn-primary" disabled={busy || !videoId} onClick={() => void go()}>{busy ? "Sending…" : "Set as thumbnail"}</button>
    </>}>
      {channels === null ? <p>Loading…</p> : channels.length === 0 ? (
        <p style={{ margin: 0 }}>No YouTube channel is connected. Connect one in <Link href="/social-media" style={{ color: "var(--accent)" }}>Social Media</Link>, then come back. You can still download the thumbnail and upload it in YouTube Studio.</p>
      ) : (
        <div style={{ display: "grid", gap: "0.7rem" }}>
          <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--text-secondary)" }}>This replaces the current thumbnail of the video you pick. Only your own videos can be changed, and your channel must be verified.</p>
          <div><label className="tg-lbl" htmlFor="tg-ch">Channel</label><select id="tg-ch" className="input" value={account} onChange={(e) => setAccount(e.target.value)}>{channels.map((c) => <option key={c.id} value={c.id}>{c.name}{c.needsReconnect ? " (reconnect needed)" : ""}</option>)}</select></div>
          <div role="radiogroup" aria-label="Video" style={{ display: "grid", gap: 6, maxHeight: 280, overflowY: "auto" }}>
            {videos.map((v) => (
              <label key={v.id} style={{ display: "flex", gap: 8, alignItems: "center", padding: 6, border: "1px solid var(--border)", borderRadius: 8, cursor: "pointer", background: videoId === v.id ? "var(--bg-elevated)" : undefined }}>
                <input type="radio" name="tg-video" checked={videoId === v.id} onChange={() => setVideoId(v.id)} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {v.thumb ? <img src={v.thumb} alt="" width={96} height={54} style={{ borderRadius: 4, objectFit: "cover" }} /> : null}
                <span style={{ fontSize: "0.84rem" }}>{v.title}</span>
              </label>
            ))}
            {account && videos.length === 0 && !error ? <p style={{ margin: 0, color: "var(--text-muted)" }}>Loading videos…</p> : null}
          </div>
        </div>
      )}
      {error ? <p role="alert" style={{ color: "var(--danger, #EF4444)", fontSize: "0.85rem", marginBottom: 0 }}>{error}</p> : null}
    </Modal>
  );
}
