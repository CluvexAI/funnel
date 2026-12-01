"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { purgeBrowserData } from "@/lib/browser-reset";
import { useMe } from "./use-me";

/** A white-label client's own login page (/login/<provider>/<client>), or null when the signed-in account is not a client. Asked before signing out. */
export async function clientLoginPath(): Promise<string | null> {
  try {
    const r = await fetch("/api/wl/me", { cache: "no-store" });
    if (!r.ok) return null;
    const p = ((await r.json()) as { me?: { loginPath?: unknown } }).me?.loginPath;
    return typeof p === "string" && /^\/login\/[a-z0-9-]+\/[a-z0-9-]+$/.test(p) ? p : null;
  } catch { return null; }
}

/**
 * Ends the session on the server, forgets this browser's cached data, and goes back to the sign-in for that kind of account.
 * A white-label client goes back to its OWN login page, and leaves none of its work in this browser.
 */
export async function signOut(kind?: string): Promise<void> {
  const own = kind === "reseller" ? await clientLoginPath() : null;
  try { await fetch("/api/auth/logout", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }); } catch { /* the cookie is cleared server-side; navigate anyway */ }
  try { window.localStorage.removeItem("cluvex:reselling-v1"); } catch { /* ignore */ }
  if (own) purgeBrowserData();
  window.location.assign(own ?? (kind === "admin" ? "/admin/login" : "/"));
}

export const initialOf = (name?: string | null) => (name?.trim()[0] ?? "?").toUpperCase();

/** The avatar in the top bar: opens a small menu with who is signed in, the Account page and Sign out. */
export function AccountMenu() {
  const me = useMe();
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

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button type="button" className="avatar" aria-haspopup="menu" aria-expanded={open} aria-label="Account menu" onClick={() => setOpen((o) => !o)} style={{ cursor: "pointer", border: 0 }}>
        {initialOf(me?.name)}
      </button>
      {open ? (
        <div role="menu" style={{ position: "absolute", right: 0, top: "calc(100% + 0.5rem)", minWidth: 230, zIndex: 80, background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.4rem", boxShadow: "0 12px 32px color-mix(in srgb, var(--black) 45%, transparent)" }}>
          <div style={{ padding: "0.55rem 0.65rem", borderBottom: "1px solid var(--border)", marginBottom: "0.3rem" }}>
            <div style={{ fontWeight: 600, fontSize: "0.85rem", color: "var(--text-primary)" }}>{me?.name ?? "Signed in"}</div>
            <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis" }}>{me?.email}</div>
          </div>
          <Link role="menuitem" href="/account" onClick={() => setOpen(false)} className="nav-item" style={{ fontSize: "0.82rem" }}>Account</Link>
          <button role="menuitem" type="button" className="nav-item" style={{ fontSize: "0.82rem", width: "100%", textAlign: "left", background: "none", border: 0, cursor: "pointer", color: "var(--red-400)" }} onClick={() => void signOut(me?.kind)}>
            Sign out
          </button>
        </div>
      ) : null}
    </div>
  );
}
