"use client";

import { useEffect, useState } from "react";

interface Me { brand: { name: string; whatsapp: string; phone: string; email: string; website: string }; frozen: boolean }
const digits = (v: string) => v.replace(/[^\d]/g, "");

/** The notice a client sees when the reseller's account for them has ended or is paused. Their work is kept. */
export function AccountPaused() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  useEffect(() => {
    let off = false;
    fetch("/api/wl/me", { cache: "no-store" })
      .then((r) => { if (r.status === 403 || r.status === 401) { window.location.replace("/"); return null; } return r.json(); })
      .then((j: { me?: Me } | null) => { if (off || !j) return; if (j.me && !j.me.frozen) window.location.replace("/apps"); else setMe(j.me ?? null); })
      .catch(() => { if (!off) setMe(null); });
    return () => { off = true; };
  }, []);
  const b = me?.brand;
  const wa = b ? digits(b.whatsapp) : "";
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: "2rem 1rem", background: "#0A0A0F", color: "#F4F4F8", fontFamily: "system-ui, sans-serif" }}>
      <div style={{ maxWidth: 440, textAlign: "center", background: "#111114", border: "1px solid #26262E", borderRadius: 14, padding: "2rem" }}>
        <h1 style={{ margin: 0, fontSize: "1.4rem" }}>Account paused</h1>
        <p style={{ color: "#A1A1AA" }}>Your access{b ? ` with ${b.name}` : ""} is paused. Your work is safe and comes back when your account is live again.</p>
        {b ? (
          <p style={{ color: "#D4D4D8" }}>Contact {b.name}: {[wa ? <a key="w" href={`https://wa.me/${wa}`} style={link}>WhatsApp</a> : null, b.phone ? <a key="p" href={`tel:${b.phone.replace(/[^\d+]/g, "")}`} style={link}>Call</a> : null, b.email ? <a key="e" href={`mailto:${b.email}`} style={link}>Email</a> : null].filter(Boolean).reduce<React.ReactNode[]>((acc, x, i) => (i ? [...acc, " · ", x] : [x]), [])}</p>
        ) : null}
        <button type="button" onClick={() => { void fetch("/api/auth/logout", { method: "POST" }).finally(() => window.location.replace("/")); }} style={{ marginTop: 8, background: "none", border: "1px solid #26262E", color: "#A1A1AA", borderRadius: 8, padding: "0.5rem 1rem", cursor: "pointer" }}>Sign out</button>
      </div>
    </main>
  );
}
const link: React.CSSProperties = { color: "#EC4899" };
