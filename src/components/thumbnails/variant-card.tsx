"use client";

import { ANGLE_LABEL, type ThumbnailVariant } from "@/lib/thumbnails/types";
import { LAYOUTS } from "@/lib/thumbnails/presets";
import { QualityReportPanel } from "./quality-report";
import { ThumbView } from "./thumb-view";

const tone = (n: number) => (n >= 85 ? "#22C55E" : n >= 65 ? "#EAB308" : "#EF4444");

export function VariantCard({ v, picked, busy, onPick, onEdit, onFavourite, onRegenerate, onDuplicate, onColours, onRemove, onExport, onCheck }: {
  v: ThumbnailVariant; picked: boolean; busy: boolean;
  onPick: () => void; onEdit: () => void; onFavourite: () => void; onRegenerate: () => void; onDuplicate: () => void; onColours: () => void; onRemove: () => void; onExport: (f: "jpg" | "png") => void; onCheck: () => void;
}) {
  const tall = (v.spec.aspect ?? "16:9") !== "16:9";
  return (
    <div className="tg-card" style={{ padding: "0.6rem", display: "grid", gap: "0.5rem", alignContent: "start" }}>
      <div style={{ position: "relative", borderRadius: 10, overflow: "hidden", ...(tall ? { height: 320, background: "var(--bg-elevated)" } : {}) }} className={picked ? "tg-pick" : undefined}>
        <ThumbView spec={v.spec} idPrefix={`g-${v.id}`} fit={tall} />
        <label style={{ position: "absolute", left: 6, top: 6, background: "rgba(0,0,0,.6)", borderRadius: 6, padding: "2px 6px", color: "#fff", fontSize: "0.72rem", display: "flex", gap: 4, alignItems: "center" }}>
          <input type="checkbox" checked={picked} onChange={onPick} aria-label="Select this thumbnail" /> Select
        </label>
        <span title={v.score.checks.map((c) => c.tip).join("\n") || "No problems found"} style={{ position: "absolute", right: 6, top: 6, background: tone(v.score.total), color: "#111", fontWeight: 800, fontSize: "0.72rem", borderRadius: 999, padding: "2px 8px" }}>{v.score.total}</span>
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <span className="tg-chip">{ANGLE_LABEL[v.angle]}</span>
        <span className="tg-chip">{LAYOUTS[v.spec.layout].name}</span>
        {tall ? <span className="tg-chip">{v.spec.aspect}</span> : null}
        <span className="tg-chip" title={v.origin === "model" ? "The words were written by the AI model." : "The words were written by the built-in rules."}>{v.origin === "model" ? "AI words" : "Rule words"}</span>
      </div>
      <details style={{ fontSize: "0.78rem" }}>
        <summary style={{ cursor: "pointer", color: "var(--text-secondary)" }}>{v.quality ? `Quality report: ${v.quality.total}/100, ${v.quality.decision === "approve" ? "approved" : v.quality.decision === "improve" ? "improve" : "regenerate"}` : "Quality report"}</summary>
        <div style={{ paddingTop: 6 }}><QualityReportPanel v={v} busy={busy} onCheck={onCheck} /></div>
      </details>
      {v.score.checks.length ? <ul style={{ margin: 0, paddingLeft: "1.1rem", fontSize: "0.76rem", color: "var(--text-secondary)" }}>{v.score.checks.slice(0, 2).map((c) => <li key={c.id}>{c.tip}</li>)}</ul> : null}
      {v.note ? <p style={{ margin: 0, fontSize: "0.74rem", color: "var(--warning, #EAB308)" }}>{v.note}</p> : null}
      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
        <button type="button" className="btn btn-primary" onClick={onEdit}>✎ Edit / add image</button>
        <button type="button" className="btn btn-secondary" onClick={onColours}>🎨 Colours</button>
        <button type="button" className="btn btn-secondary" aria-pressed={v.favourite} aria-label={v.favourite ? "Remove from favourites" : "Add to favourites"} onClick={onFavourite}>{v.favourite ? "★" : "☆"}</button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => onExport("jpg")}>JPG</button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => onExport("png")}>PNG</button>
        <details style={{ position: "relative" }}>
          <summary className="btn btn-ghost" style={{ listStyle: "none", cursor: "pointer" }} aria-label="More actions">⋯</summary>
          <div style={{ position: "absolute", right: 0, zIndex: 5, background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 8, padding: 4, display: "grid", minWidth: 170 }}>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={onRegenerate}>⟳ New version</button>
            <button type="button" className="btn btn-ghost" onClick={onDuplicate}>⧉ Duplicate</button>
            <button type="button" className="btn btn-ghost" onClick={onRemove}>🗑 Remove</button>
          </div>
        </details>
      </div>
    </div>
  );
}
