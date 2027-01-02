"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";

/** A dialog with a fixed header and footer and one scrolling body. Esc and a click outside close it. Drawn on <body> so the app's sidebar and top bar cannot cover it. */
export function Modal({ title, onClose, footer, children, wide }: { title: string; onClose: () => void; footer: React.ReactNode; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={title} style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(0,0,0,0.6)", display: "grid", placeItems: "center", padding: "1rem" }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{ width: `min(${wide ? 1120 : 720}px,100%)`, maxHeight: "92vh", display: "flex", flexDirection: "column", background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 14, overflow: "hidden" }}>
        <div style={{ padding: "1rem 1.25rem", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ margin: 0, fontSize: "1.05rem" }}>{title}</h2>
          <button type="button" aria-label="Close" className="btn btn-ghost" onClick={onClose}>✕</button>
        </div>
        <div style={{ padding: "1rem 1.25rem", overflowY: "auto", flex: 1, minHeight: 0 }}>{children}</div>
        <div style={{ padding: "0.8rem 1.25rem", borderTop: "1px solid var(--border)", display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center", flexWrap: "wrap" }}>{footer}</div>
      </div>
    </div>,
    document.body,
  );
}
