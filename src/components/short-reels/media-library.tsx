"use client";

// Short Video Reels > Media: every video that was uploaded or downloaded (from a link or YouTube), kept on this server so it can be used again without downloading it twice. Each user has at least 100 GB of Media;
// a download is listed from the moment it starts (with its progress), and one that failed stays listed with the reason. The screen also says how much room the server's disk really has.

import { useState } from "react";
import { api, type MediaItemPublic, type MediaStats } from "./api";
import { card, err, fmtBytes, fmtDuration, muted, pill, SOURCE_LABEL } from "./ui";
import { confirmDialog } from "@/components/ui/dialogs";

const SOURCE_COLOR = { upload: "#38BDF8", link: "#A78BFA", youtube: "#EF4444" } as const;

export function MediaLibrary({ items, stats, loadError, selectedId, onUse, onChanged }: { items: MediaItemPublic[]; stats: MediaStats | null; loadError: string; selectedId: string | null; onUse: (id: string) => void; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<{ id: string; message: string } | null>(null);

  const remove = async (m: MediaItemPublic) => {
    if (!(await confirmDialog(`Delete "${m.name}" (${fmtBytes(m.sizeBytes)}) from Media and from the server's disk? This cannot be undone.`))) return;
    setBusy(m.id); setError(null);
    const r = await api.deleteMedia(m.id);
    setBusy("");
    if (!r.ok) { setError({ id: m.id, message: r.error }); return; }
    await onChanged();
  };

  const removeNow = async (m: MediaItemPublic) => { setBusy(m.id); await api.deleteMedia(m.id); setBusy(""); await onChanged(); };

  const usedPct = stats && stats.quotaBytes ? Math.min(100, Math.max(stats.usedBytes > 0 ? 1 : 0, (stats.usedBytes / stats.quotaBytes) * 100)) : 0;

  return (
    <section style={{ ...card, padding: "1.1rem 1.2rem", display: "grid", gap: 12 }} aria-label="Media" id="media">
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Media</h2>
          <p style={{ ...muted, margin: "2px 0 0" }}>Every video you upload or download is kept here, so you can use it again without downloading it twice. You can keep at least 100 GB here.</p>
        </div>
        {stats ? (
          <div style={{ minWidth: 240, display: "grid", gap: 4 }} data-testid="media-stats">
            <div style={{ fontSize: "0.82rem", fontWeight: 700 }}>{stats.count} video{stats.count === 1 ? "" : "s"} · {fmtBytes(stats.usedBytes)} of {fmtBytes(stats.quotaBytes)} used</div>
            <div style={{ height: 6, borderRadius: 99, background: "var(--bg-hover, rgba(127,127,127,.2))", overflow: "hidden" }} role="progressbar" aria-label="Media used of your quota" aria-valuenow={Math.round(usedPct)} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${usedPct}%`, height: "100%", background: "var(--accent)" }} /></div>
            <div style={{ ...muted, fontSize: "0.74rem" }}>{stats.diskBytes ? `Server disk: ${fmtBytes(stats.freeBytes)} free of ${fmtBytes(stats.diskBytes)}` : "Disk space unknown"}</div>
          </div>
        ) : null}
      </div>

      {loadError ? <p role="alert" style={err}>{loadError} <button type="button" className="btn-secondary" style={{ padding: "2px 10px", fontSize: "0.76rem" }} onClick={() => void onChanged()}>Try again</button></p> : null}

      {items.length === 0 && !loadError ? <p style={{ ...muted, margin: 0 }}>No videos yet. Upload a video or paste a link in Setup, and it will appear here.</p> : null}

      <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))" }}>
        {items.map((m) => {
          const on = selectedId === m.id;
          if (m.status !== "ready") {
            const p = m.progress, pct = p && p.total > 0 ? Math.min(100, Math.round((p.received / p.total) * 100)) : 0;
            return (
              <article key={m.id} aria-label={m.name} style={{ ...card, padding: "0.65rem", display: "grid", gap: 8, alignContent: "start", borderColor: m.status === "failed" ? "#EF4444" : "var(--border)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
                  <b style={{ fontSize: "0.86rem", overflowWrap: "anywhere" }}>{m.name}</b>
                  <span style={pill(m.status === "failed" ? "#EF4444" : "#EAB308")}>{m.status === "failed" ? "Failed" : "Downloading"}</span>
                </div>
                {m.status === "downloading" ? (
                  <>
                    <div style={{ height: 6, borderRadius: 99, background: "var(--bg-hover, rgba(127,127,127,.2))", overflow: "hidden" }} role="progressbar" aria-label={`Download of ${m.name}`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${pct}%`, height: "100%", background: "var(--accent)" }} /></div>
                    <div style={{ ...muted, fontSize: "0.74rem" }}>{p?.phase || "Downloading…"}{p && p.received > 0 ? ` ${fmtBytes(p.received)}${p.total > 0 ? ` of ${fmtBytes(p.total)}` : ""}` : ""}</div>
                  </>
                ) : <p role="alert" style={err}>{m.error || "The download failed."}</p>}
                <div><button type="button" className="btn-secondary" style={{ padding: "3px 12px", fontSize: "0.76rem", color: "#EF4444" }} disabled={busy === m.id} aria-label={`${m.status === "failed" ? "Remove" : "Cancel"} ${m.name}`} onClick={() => void removeNow(m)}>{m.status === "failed" ? "Remove" : "Cancel download"}</button></div>
              </article>
            );
          }
          return (
            <article key={m.id} aria-label={m.name} style={{ ...card, padding: "0.65rem", display: "grid", gap: 8, alignContent: "start", borderColor: on ? "var(--accent)" : "var(--border)" }}>
              <video src={`${m.url}#t=1`} controls preload="metadata" playsInline aria-label={`Preview of ${m.name}`} style={{ width: "100%", aspectRatio: "16 / 9", background: "#000", borderRadius: 10 }} />
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
                <b style={{ fontSize: "0.86rem", overflowWrap: "anywhere" }}>{m.name}</b>
                <span style={pill(SOURCE_COLOR[m.source])}>{SOURCE_LABEL[m.source]}</span>
              </div>
              <div style={{ ...muted, fontSize: "0.74rem" }}>{fmtDuration(m.durationSec)} · {m.width}×{m.height} · {fmtBytes(m.sizeBytes)} · {new Date(m.createdAt).toLocaleDateString()}</div>
              {m.link ? <a href={m.link} target="_blank" rel="noopener noreferrer" style={{ ...muted, fontSize: "0.72rem", overflowWrap: "anywhere", color: "var(--accent)" }}>{m.link}</a> : null}
              {m.usedBy.length ? <div style={{ ...muted, fontSize: "0.72rem" }}>Used by: {m.usedBy.map((u) => u.name).join(", ")}</div> : null}
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button type="button" className="btn-primary" style={{ padding: "3px 12px", fontSize: "0.76rem" }} onClick={() => onUse(m.id)}>{on ? "Selected" : "Use for a new project"}</button>
                <a className="btn-secondary" style={{ padding: "3px 12px", fontSize: "0.76rem", textDecoration: "none" }} href={m.url} download={m.name} aria-label={`Save ${m.name} to this computer`}>Save to computer</a>
                <button type="button" className="btn-secondary" style={{ padding: "3px 12px", fontSize: "0.76rem", color: "#EF4444" }} disabled={busy === m.id} title={m.usedBy.length ? "Delete the project that uses it first" : "Delete from Media and from the disk"} aria-label={`Delete ${m.name}`} onClick={() => void remove(m)}>{busy === m.id ? "Deleting…" : "Delete"}</button>
              </div>
              {error?.id === m.id ? <p role="alert" style={err}>{error.message}</p> : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}
