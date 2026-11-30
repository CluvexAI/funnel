"use client";

// Social Media app: small shared pieces (modal, platform badge, status pill) on the console's CSS variables.
import { useEffect } from "react";
import { platformInfo, type PlatformKey, type PostStatus } from "@/lib/social/shared";

export const card: React.CSSProperties = { background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 16 };
export const muted: React.CSSProperties = { color: "var(--text-muted)", fontSize: "0.84rem", lineHeight: 1.6 };
export const input: React.CSSProperties = { width: "100%", background: "var(--bg-hover, rgba(127,127,127,.1))", border: "1px solid var(--border)", borderRadius: 10, padding: "9px 11px", color: "var(--text-primary)", fontSize: "0.88rem" };
export const label: React.CSSProperties = { fontSize: "0.7rem", letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--text-muted)", fontWeight: 600, marginBottom: 6, display: "block" };

export function Modal({ title, onClose, children, width = 640 }: { title: string; onClose: () => void; children: React.ReactNode; width?: number }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(0,0,0,.6)", display: "grid", placeItems: "center", padding: 16, overflowY: "auto" }}>
      <div style={{ ...card, width: "100%", maxWidth: width, padding: "1.2rem 1.3rem", maxHeight: "calc(100dvh - 32px)", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.9rem" }}>
          <h2 style={{ margin: 0, fontSize: "1.1rem" }}>{title}</h2>
          <button type="button" className="btn-secondary" aria-label="Close" onClick={onClose} style={{ padding: "2px 10px" }}>✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function PlatformDot({ platform, size = 26 }: { platform: PlatformKey; size?: number }) {
  const p = platformInfo(platform);
  return (
    <span title={p?.label} aria-label={p?.label} style={{ display: "inline-grid", placeItems: "center", width: size, height: size, borderRadius: "50%", background: p?.color ?? "#64748B", color: "#fff", fontSize: size * 0.45, fontWeight: 700, flex: "none" }}>
      {(p?.label ?? "?").charAt(0)}
    </span>
  );
}

const STATUS_COLOR: Record<PostStatus, string> = {
  draft: "#94A3B8", pending_approval: "#EAB308", scheduled: "#38BDF8", publishing: "#A78BFA", published: "#22C55E", failed: "#EF4444", cancelled: "#64748B",
};
export const STATUS_LABEL: Record<PostStatus, string> = {
  draft: "Draft", pending_approval: "Needs approval", scheduled: "Scheduled", publishing: "Publishing", published: "Published", failed: "Failed", cancelled: "Cancelled",
};

export function StatusPill({ status }: { status: PostStatus }) {
  const c = STATUS_COLOR[status];
  return <span style={{ fontSize: "0.72rem", fontWeight: 600, padding: "2px 10px", borderRadius: 999, color: c, background: `color-mix(in srgb, ${c} 16%, transparent)`, whiteSpace: "nowrap" }}>{STATUS_LABEL[status]}</span>;
}
