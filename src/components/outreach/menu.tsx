"use client";

import { useEffect, useRef, useState } from "react";

/** A small drop-down menu (Snov-style toolbar buttons). Closes on a click outside, on Escape, and after an item is chosen. */
export function Menu({ label, primary, ghost, children, width = 230, title }: { label: React.ReactNode; primary?: boolean; ghost?: boolean; children: (close: () => void) => React.ReactNode; width?: number; title?: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={box} style={{ position: "relative", display: "inline-block" }}>
      <button className={primary ? "btn btn-primary" : ghost ? "btn btn-ghost" : "btn btn-secondary"} aria-haspopup="menu" aria-expanded={open} title={title} onClick={() => setOpen(!open)}>{label}</button>
      {open ? (
        <div role="menu" style={{ position: "absolute", zIndex: 30, top: "calc(100% + 4px)", left: 0, width, maxHeight: 320, overflowY: "auto", background: "var(--bg-panel, #fff)", border: "1px solid var(--border)", borderRadius: 10, boxShadow: "0 8px 24px rgba(0,0,0,.25)", padding: 4 }}>
          {children(() => setOpen(false))}
        </div>
      ) : null}
    </div>
  );
}

export function MenuItem({ children, onClick, danger, disabled }: { children: React.ReactNode; onClick: () => void; danger?: boolean; disabled?: boolean }) {
  return <button role="menuitem" className="btn btn-ghost" disabled={disabled} onClick={onClick} style={{ display: "block", width: "100%", textAlign: "left", fontSize: "0.84rem", color: danger ? "#EF4444" : undefined }}>{children}</button>;
}
