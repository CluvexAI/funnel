// AI Ads Portal — account menu in the page header: business name + email, Dashboard, Account Settings, Sign Out.

"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { signOutAds, type AdsAccount } from "./account-gate";

export function AdsAccountMenu({ account, onSettings }: { account: AdsAccount; onSettings: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const label = account.firstName || account.email;
  const item: React.CSSProperties = { display: "block", width: "100%", textAlign: "left", background: "none", border: "none", cursor: "pointer", padding: "0.55rem 0.9rem", fontSize: "0.88rem", color: "var(--text-primary)", textDecoration: "none", borderRadius: 8 };

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button
        type="button"
        id="ads-account-menu"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem", padding: "0.35rem 0.8rem 0.35rem 0.4rem", borderRadius: 999, border: "1px solid color-mix(in srgb, var(--accent) 35%, transparent)", background: "color-mix(in srgb, var(--accent) 10%, transparent)", color: "var(--accent-light)", cursor: "pointer", fontSize: "0.82rem", fontWeight: 600, maxWidth: 200 }}
      >
        <span aria-hidden="true" style={{ width: 26, height: 26, borderRadius: "50%", display: "inline-flex", alignItems: "center", justifyContent: "center", background: "color-mix(in srgb, var(--accent) 25%, transparent)", fontSize: "0.75rem" }}>
          {label.charAt(0).toUpperCase()}
        </span>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
      </button>
      {open ? (
        <div role="menu" style={{ position: "absolute", right: 0, top: "calc(100% + 8px)", zIndex: 60, minWidth: 250, background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 12, boxShadow: "0 16px 40px rgba(0,0,0,0.5)", padding: "0.5rem" }}>
          <div style={{ padding: "0.55rem 0.9rem 0.7rem", borderBottom: "1px solid var(--border)", marginBottom: "0.35rem" }}>
            <div style={{ fontSize: "0.9rem", fontWeight: 600, color: "var(--text-primary)" }}>{account.business?.name || account.firstName}</div>
            <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: 2 }}>{account.email}</div>
          </div>
          <Link href="/" role="menuitem" style={item} onClick={() => setOpen(false)}>Dashboard</Link>
          <button type="button" role="menuitem" id="ads-menu-settings" style={item} onClick={() => { setOpen(false); onSettings(); }}>Account Settings</button>
          <button type="button" role="menuitem" id="ads-sign-out" style={item} onClick={() => { setOpen(false); signOutAds(account); }}>Sign Out</button>
        </div>
      ) : null}
    </div>
  );
}
