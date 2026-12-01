"use client";

// Social Media app: the frame around every tab: title, brand switcher, Socials and New Post buttons, and the tab bar
// (Planner, Content, Comments, Statistics, Intelligence, Settings).

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { SocialProvider, useSocial } from "./context";
import { card, input } from "./ui";

const TABS: { href: string; label: string; beta?: boolean }[] = [
  { href: "/social-media", label: "Planner" },
  { href: "/social-media/content", label: "Content" },
  { href: "/social-media/comments", label: "Comments" },
  { href: "/social-media/statistics", label: "Statistics" },
  { href: "/social-media/strategy", label: "Strategy" },
  { href: "/social-media/intelligence", label: "Intelligence", beta: true },
  { href: "/social-media/settings", label: "Settings" },
];

function Frame({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { brand, brands, selectBrand, addBrand, openConnect, openComposer, error } = useSocial();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [addError, setAddError] = useState("");

  const submitBrand = async () => {
    setAddError("");
    const e = await addBrand(name);
    if (e) { setAddError(e); return; }
    setName(""); setAdding(false);
  };

  return (
    <div style={{ maxWidth: 1280, margin: "0 auto", display: "grid", gap: "1rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: "1rem", flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: "0.75rem", minWidth: 0 }}>
          <Link
            href="/apps"
            aria-label="Back to Apps"
            title="Back to Apps"
            style={{
              width: "34px",
              height: "34px",
              borderRadius: "50%",
              background: "var(--bg-elevated)",
              border: "1px solid var(--border)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "var(--text-primary)",
              fontSize: "1rem",
              flexShrink: 0,
            }}
          >
            ←
          </Link>
          <div>
            <h1 className="page-title" style={{ margin: 0 }}>Social Media</h1>
            <p className="page-subtitle" style={{ margin: "0.2rem 0 0" }}>Plan, schedule and review posts for every brand you manage.</p>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          {brands.length ? (
            <select aria-label="Brand" value={brand?.id ?? ""} onChange={(e) => { if (e.target.value === "__new") setAdding(true); else selectBrand(e.target.value); }} style={{ ...input, width: "auto", minWidth: 170 }}>
              {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              <option value="__new">＋ New brand…</option>
            </select>
          ) : null}
          <button type="button" className="btn-secondary" onClick={openConnect} disabled={!brand}>Socials</button>
          <button type="button" className="btn-primary" onClick={() => openComposer(null)} disabled={!brand}>New Post</button>
        </div>
      </div>

      {adding ? (
        <div style={{ ...card, padding: "0.8rem 1rem", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <input aria-label="Brand name" autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="Brand or client name" style={{ ...input, maxWidth: 320 }} onKeyDown={(e) => { if (e.key === "Enter") void submitBrand(); }} />
          <button type="button" className="btn-primary" onClick={() => void submitBrand()}>Add brand</button>
          <button type="button" className="btn-secondary" onClick={() => { setAdding(false); setAddError(""); }}>Cancel</button>
          {addError ? <span role="alert" style={{ color: "#EF4444", fontSize: "0.84rem" }}>{addError}</span> : null}
        </div>
      ) : null}

      <nav aria-label="Social Media" style={{ display: "flex", gap: 4, borderBottom: "1px solid var(--border)", overflowX: "auto" }}>
        {TABS.map((t) => {
          const active = t.href === "/social-media" ? path === t.href : path === t.href || path.startsWith(`${t.href}/`);
          return (
            <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined}
              style={{ padding: "9px 14px", fontSize: "0.88rem", fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap", borderBottom: `2px solid ${active ? "var(--accent)" : "transparent"}`, color: active ? "var(--accent)" : "var(--text-muted)" }}>
              {t.label}{t.beta ? <span style={{ marginLeft: 6, fontSize: "0.62rem", border: "1px solid var(--border)", borderRadius: 999, padding: "1px 6px" }}>BETA</span> : null}
            </Link>
          );
        })}
      </nav>

      {error ? <p role="alert" style={{ color: "#EF4444", margin: 0 }}>{error}</p> : null}
      {children}
    </div>
  );
}

export function SocialShell({ children }: { children: React.ReactNode }) {
  return <SocialProvider><Frame>{children}</Frame></SocialProvider>;
}
