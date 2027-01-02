"use client";

// The website editor's top bar: Exit, Design / Page / Files / Domain, the page being edited, device and zoom, then the page tools,
// Save and Share.

import { useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { EditorIcon } from "./editor-icons";
import type { DeviceKey } from "./model";
import type { ZoomKey } from "./ui-state";

export interface SiteHeaderProps {
  backHref: string;
  title: string;
  pages: Array<{ id: string; name: string }>;
  pageId: string;
  onPage: (id: string) => void;
  address: string;
  previewUrl: string;
  liveUrl: string | null;
  saveState: "saved" | "unsaved";
  device: DeviceKey;
  onDevice: (d: DeviceKey) => void;
  zoom: ZoomKey;
  zoomPercent: number;
  onZoom: (z: ZoomKey) => void;
  onSeo: () => void;
  /** Search and AI readiness out of 100, when it has been measured. */
  seoScore: number | null;
  onFiles: () => void;
  onDomain?: () => void;
  /** Which tab is showing under the bar. */
  view: "design" | "page" | "files" | "domain";
  onDesign: () => void;
  onPopups: () => void;
  onSections: () => void;
  onTracking: () => void;
  onPreview: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onSave: () => void;
  onPublish: () => void;
  publishing: boolean;
  panelOpen: boolean;
  onPanel: () => void;
}

export function SiteHeader(p: SiteHeaderProps) {
  const [menu, setMenu] = useState<"more" | "share" | null>(null);
  const [copied, setCopied] = useState(false);
  const copy = (text: string) => { void navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); };
  const act = (fn: () => void) => () => { setMenu(null); fn(); };
  const icon = (name: string, label: string, onClick: (() => void) | undefined, extra: CSSProperties = {}) => (
    <button type="button" title={label} aria-label={label} disabled={!onClick} onClick={onClick} style={{ ...iconBtn, opacity: onClick ? 1 : 0.35, cursor: onClick ? "pointer" : "default", ...extra }}>
      <EditorIcon name={name} size={16} />
    </button>
  );

  return (
    <header style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 12px", borderBottom: "1px solid var(--border)", background: "var(--bg-panel)", color: "var(--text-primary)" }}>
      <Link href={p.backHref} style={{ fontSize: "0.8rem", color: "var(--text-secondary)", textDecoration: "none", whiteSpace: "nowrap" }}>‹ Exit</Link>
      <div role="group" aria-label="Website sections" style={{ display: "flex", gap: 2, padding: 3, borderRadius: 9, background: "var(--bg-elevated)" }}>
        <button type="button" aria-pressed={p.view === "design"} onClick={p.onDesign} style={tab(p.view === "design")}>Design</button>
        <button type="button" aria-pressed={p.view === "page"} onClick={p.onSeo} title={p.seoScore === null ? "Page title, description and business details" : `SEO health ${p.seoScore} out of 100`} style={tab(p.view === "page")}>
          Page{p.seoScore !== null && <span style={{ marginLeft: 5, fontSize: "0.66rem", color: p.seoScore >= 75 ? "#4ade80" : p.seoScore >= 40 ? "#fbbf24" : "#f87171" }}>{p.seoScore}</span>}
        </button>
        <button type="button" aria-pressed={p.view === "files"} onClick={p.onFiles} style={tab(p.view === "files")}>Files</button>
        {p.onDomain && <button type="button" aria-pressed={p.view === "domain"} onClick={p.onDomain} style={tab(p.view === "domain")}>Domain</button>}
      </div>

      <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, minWidth: 0 }}>
        <strong style={{ fontSize: "0.85rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.title}</strong>
        <span style={{ color: "var(--text-muted)" }}>/</span>
        <select aria-label="Switch page" value={p.pageId} onChange={(e) => p.onPage(e.target.value)} style={{ border: "none", background: "transparent", color: "var(--text-secondary)", fontSize: "0.8rem", maxWidth: 150 }}>
          {p.pages.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        {icon("copy", copied ? "Copied" : "Copy page address", () => copy(p.address))}
        <a href={p.previewUrl} target="_blank" rel="noreferrer" title="Open preview" aria-label="Open preview" style={iconBtn}><EditorIcon name="open" size={15} /></a>
        <span style={{ fontSize: "0.66rem", color: "var(--text-muted)", whiteSpace: "nowrap" }}>{p.saveState === "saved" ? "Saved" : "Saving…"}</span>
      </div>

      <div role="group" aria-label="Device" style={{ display: "flex", gap: 2, padding: 3, borderRadius: 9, background: "var(--bg-elevated)" }}>
        {(["desktop", "tablet", "mobile"] as DeviceKey[]).map((d) => (
          <span key={d}>{icon(d, d[0].toUpperCase() + d.slice(1), () => p.onDevice(d), p.device === d ? { background: "var(--bg-panel)", color: "var(--text-primary)", boxShadow: "0 1px 3px rgba(0,0,0,0.12)" } : {})}</span>
        ))}
      </div>
      <select aria-label="Zoom" value={p.zoom} onChange={(e) => p.onZoom(e.target.value as ZoomKey)} style={{ border: "none", background: "transparent", color: "var(--text-secondary)", fontSize: "0.76rem" }}>
        <option value="fit">{p.zoom === "fit" ? `${p.zoomPercent}%` : "Fit"}</option>
        {["50", "75", "100", "125"].map((z) => <option key={z} value={z}>{z}%</option>)}
      </select>
      <div style={{ position: "relative" }}>
        <button type="button" aria-label="More" aria-expanded={menu === "more"} onClick={() => setMenu(menu === "more" ? null : "more")} style={{ ...iconBtn, fontWeight: 900 }}>•••</button>
        {menu === "more" && (
          <Menu>
            <button type="button" style={item} onClick={act(p.onPopups)}>Popups</button>
            <button type="button" style={item} onClick={act(p.onSeo)}>Search and AI visibility</button>
            <button type="button" style={item} onClick={act(p.onTracking)}>Tracking code</button>
          </Menu>
        )}
      </div>

      {icon("layout", "Add a section", p.onSections)}
      {icon("code", "Tracking code", p.onTracking)}
      {icon("eye", "Preview", p.onPreview)}
      {icon("undo", "Undo (Ctrl+Z)", p.onUndo)}
      {icon("redo", "Redo (Ctrl+Y)", p.onRedo)}
      <button type="button" onClick={p.onSave} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 14px", borderRadius: 8, border: "none", background: "var(--accent)", color: "#fff", fontWeight: 700, fontSize: "0.78rem", cursor: "pointer" }}>
        <EditorIcon name="save" size={14} /> Save
      </button>
      <div style={{ position: "relative" }}>
        <button type="button" aria-expanded={menu === "share"} onClick={() => setMenu(menu === "share" ? null : "share")} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 12px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-panel)", color: "var(--text-primary)", fontWeight: 700, fontSize: "0.78rem", cursor: "pointer" }}>
          <EditorIcon name="share" size={14} /> {p.publishing ? "Publishing…" : "Share"}
        </button>
        {menu === "share" && (
          <Menu>
            <button type="button" style={item} disabled={p.publishing} onClick={act(p.onPublish)}>{p.liveUrl ? "Publish changes" : "Publish"}</button>
            {p.liveUrl && <a style={item} href={p.liveUrl} target="_blank" rel="noreferrer">View live ↗</a>}
            {p.liveUrl && <button type="button" style={item} onClick={() => copy(p.liveUrl!)}>{copied ? "Copied" : "Copy live link"}</button>}
          </Menu>
        )}
      </div>
      {icon("panel", "Toggle inspector (Ctrl+])", p.onPanel, p.panelOpen ? { background: "var(--accent-glow)", color: "var(--accent)" } : {})}
    </header>
  );
}

function Menu({ children }: { children: ReactNode }) {
  return <div style={{ position: "absolute", right: 0, top: "calc(100% + 6px)", minWidth: 200, zIndex: 80, padding: 4, borderRadius: 10, border: "1px solid var(--border)", background: "var(--bg-panel)", boxShadow: "0 16px 40px rgba(15,23,42,0.18)", display: "flex", flexDirection: "column" }}>{children}</div>;
}

const tab = (on: boolean): CSSProperties => ({ padding: "5px 12px", borderRadius: 7, border: "none", background: on ? "var(--wb-ink, var(--accent))" : "transparent", color: on ? "#fff" : "var(--text-secondary)", fontSize: "0.78rem", fontWeight: 700, cursor: "pointer" });
const iconBtn: CSSProperties = { display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 5, borderRadius: 7, border: "none", background: "transparent", color: "var(--text-secondary)", cursor: "pointer" };
const item: CSSProperties = { padding: "8px 10px", borderRadius: 7, border: "none", background: "transparent", color: "var(--text-primary)", fontSize: "0.78rem", textAlign: "left", cursor: "pointer", textDecoration: "none" };
