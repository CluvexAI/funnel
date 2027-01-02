"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

/** The card's date line: "Jan 1, 2027, 3:45 PM". */
export const modifiedAt = (t: number): string => new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

export interface CardAction { label: string; href?: string; onClick?: () => void; danger?: boolean }

const ICON = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;

const GLYPH = {
  website: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z",
  funnel: "M3 4h18l-7 8v6l-4 2v-8L3 4z",
} as const;
const OPEN = "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5";
const EDIT = "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z";
const TRASH = "M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5";

const RED = "#F43F5E";
const round: React.CSSProperties = { display: "grid", placeItems: "center", width: 32, height: 32, padding: 0, borderRadius: 999, border: 0, cursor: "pointer", color: "#fff", background: "rgba(0,0,0,0.28)", textDecoration: "none" };
const glyph = (d: string, size = 15) => <svg width={size} height={size} viewBox="0 0 24 24" {...ICON} aria-hidden><path d={d} /></svg>;

function Menu({ label, actions }: { label: string; actions: CardAction[] }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const item: React.CSSProperties = { display: "block", width: "100%", textAlign: "left", padding: "0.45rem 0.7rem", border: 0, borderRadius: 6, background: "transparent", font: "inherit", fontSize: "0.85rem", cursor: "pointer", textDecoration: "none", color: "var(--text-primary)" };
  return (
    <div ref={box} style={{ position: "relative" }}>
      <button type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} style={round} onClick={() => setOpen((v) => !v)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg>
      </button>
      {open ? (
        <div role="menu" style={{ position: "absolute", right: 0, top: "calc(100% + 4px)", zIndex: 20, minWidth: 180, padding: 4, background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 10, boxShadow: "0 8px 24px rgba(0,0,0,0.25)" }}>
          {actions.map((a) => {
            const st = { ...item, color: a.danger ? "var(--danger, #EF4444)" : item.color };
            return a.href
              ? <Link key={a.label} role="menuitem" href={a.href} style={st} onClick={() => setOpen(false)}>{a.label}</Link>
              : <button key={a.label} type="button" role="menuitem" style={st} onClick={() => { setOpen(false); a.onClick?.(); }}>{a.label}</button>;
          })}
        </div>
      ) : null}
    </div>
  );
}

/** A website or a funnel on the home screen: a red header with its actions, then name, status, link and when it was last changed. */
export function SiteCard({ kind, name, href, url, active, statusLabel, updatedAt, actions, note }: {
  kind: "website" | "funnel"; name: string; href: string;
  /** The address to show and copy. Empty = not live yet. */
  url: string; active: boolean; statusLabel: string; updatedAt: number; actions: CardAction[]; note?: string;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); window.setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked: the link is still selectable */ }
  };
  const shown = url.replace(/^https?:\/\//, "");
  const remove = actions.find((a) => a.danger);
  const status = active ? "var(--emerald-400, #34D399)" : "var(--text-muted)";
  return (
    <article className="card" style={{ padding: 0, display: "flex", flexDirection: "column", textAlign: "center" }}>
      <div style={{ height: 96, display: "flex", justifyContent: "flex-end", alignItems: "flex-start", gap: 8, padding: 10, borderRadius: "inherit", borderBottomLeftRadius: 0, borderBottomRightRadius: 0, background: `linear-gradient(135deg, ${RED}, #7F1D2E)` }}>
        {url ? <a href={url} target="_blank" rel="noreferrer" aria-label="Open the live page" title="Open the live page" style={round}>{glyph(OPEN)}</a> : null}
        <Link href={href} aria-label={`Edit ${name}`} title="Edit" style={round}>{glyph(EDIT)}</Link>
        {remove?.onClick ? <button type="button" aria-label={`Delete ${name}`} title="Delete" style={round} onClick={remove.onClick}>{glyph(TRASH)}</button> : null}
        <Menu label={`More actions for ${name}`} actions={actions} />
      </div>
      <span aria-hidden style={{ alignSelf: "center", display: "grid", placeItems: "center", width: 56, height: 56, marginTop: -28, borderRadius: 999, background: "var(--bg-panel)", border: `2px solid ${RED}`, color: RED }}>{glyph(GLYPH[kind], 24)}</span>
      <div style={{ padding: "0.6rem 0.9rem 0.9rem", display: "grid", gap: "0.55rem", justifyItems: "center", minWidth: 0 }}>
        <Link href={href} style={{ maxWidth: "100%", fontWeight: 800, fontSize: "1.05rem", color: "var(--text-primary)", textDecoration: "none", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</Link>
        <span className="badge" style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: "0.68rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: status, background: active ? "color-mix(in srgb, var(--emerald-400, #34D399) 14%, transparent)" : "var(--bg-elevated)", border: `1px solid ${active ? "color-mix(in srgb, var(--emerald-400, #34D399) 40%, transparent)" : "var(--border)"}`, borderRadius: 999, padding: "0.2rem 0.65rem" }}>
          <span aria-hidden style={{ width: 6, height: 6, borderRadius: 999, background: "currentColor" }} />{statusLabel}
        </span>
        {url ? (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0, maxWidth: "100%", padding: "0.2rem 0.5rem", borderRadius: 6, background: "var(--bg-elevated)", border: "1px solid var(--border)" }}>
            <code style={{ fontSize: "0.72rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{shown}</code>
            <button type="button" className="btn btn-ghost" aria-label="Copy link" title={copied ? "Copied" : "Copy link"} onClick={() => void copy()} style={{ padding: 2, lineHeight: 1, color: copied ? "var(--emerald-400, #34D399)" : undefined }}>
              <svg width="14" height="14" viewBox="0 0 24 24" {...ICON} aria-hidden>{copied ? <path d="M5 12l5 5 9-10" /> : <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></>}</svg>
            </button>
          </span>
        ) : <span style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>Not published yet</span>}
        {note ? <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{note}</div> : null}
        <div style={{ justifySelf: "stretch", borderTop: "1px solid var(--border)", paddingTop: "0.5rem", fontSize: "0.74rem", color: "var(--text-muted)" }}>Last modified on {modifiedAt(updatedAt)}</div>
      </div>
    </article>
  );
}
