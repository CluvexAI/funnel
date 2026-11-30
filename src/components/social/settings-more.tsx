"use client";

// Social Media app > Settings: invite links (Manage links), audience profiles, and the button that opens the setup wizard again.

import { useCallback, useEffect, useState } from "react";
import type { Icp } from "@/lib/social-ai/rules";
import { api } from "./api";
import { useSocial } from "./context";
import { card, input, muted } from "./ui";

type Invite = { id: string; createdAt: number; expiresAt: number; usedAt: number | null; revokedAt: number | null; active: boolean };
const fmt = (t: number) => new Date(t).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });

export function SettingsMore() {
  const { brand, openWizard } = useSocial();
  const [invites, setInvites] = useState<Invite[]>([]);
  const [icps, setIcps] = useState<Icp[]>([]);
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!brand) return;
    const [i, p] = await Promise.all([api.invites(brand.id), api.icps(brand.id)]);
    if (i.ok) setInvites(i.data.invites);
    if (p.ok) setIcps(p.data.icps);
  }, [brand]);
  useEffect(() => { void load(); }, [load]);

  const make = async () => {
    if (!brand) return;
    setError("");
    const r = await api.createInvite(brand.id);
    if (!r.ok) { setError(r.error); return; }
    setUrl(r.data.url);
    await load();
  };

  const state = (i: Invite) => (i.usedAt ? "Used" : i.revokedAt ? "Revoked" : i.active ? "Active" : "Expired");

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <section style={{ ...card, padding: "1rem 1.1rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 8 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: "1.05rem" }}>Manage invite links</h2>
            <p style={{ ...muted, margin: "2px 0 0" }}>A link lets your client connect their own accounts to {brand?.name ?? "this brand"} without a Cluvex login. Each works once and expires after 7 days.</p>
          </div>
          <button type="button" className="btn-primary" onClick={() => void make()}>Social connect invite</button>
        </div>
        {error ? <p role="alert" style={{ color: "#EF4444", margin: "0 0 8px" }}>{error}</p> : null}
        {url ? (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }} aria-live="polite">
            <input readOnly value={url} aria-label="New invite link" onFocus={(e) => e.currentTarget.select()} style={{ ...input, flex: 1, minWidth: 240 }} />
            <button type="button" className="btn-secondary" onClick={() => { void navigator.clipboard?.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => {}); }}>{copied ? "Copied" : "Copy"}</button>
            <span style={{ ...muted, width: "100%" }}>Copy it now: for safety the link is not shown again.</span>
          </div>
        ) : null}
        <div style={{ display: "grid", gap: 6 }}>
          {invites.length === 0 ? <p style={muted}>No invite links yet.</p> : null}
          {invites.map((i) => (
            <div key={i.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, border: "1px solid var(--border)", borderRadius: 10, padding: "8px 12px" }}>
              <span style={{ fontSize: "0.86rem" }}>Made {fmt(i.createdAt)} · expires {fmt(i.expiresAt)} · <b style={{ color: i.active ? "#22C55E" : "var(--text-muted)" }}>{state(i)}</b></span>
              {i.active ? <button type="button" className="btn-secondary" style={{ padding: "2px 9px", fontSize: "0.74rem" }} onClick={() => brand && void api.revokeInvite(brand.id, i.id).then(load)}>Revoke</button> : null}
            </div>
          ))}
        </div>
      </section>

      <section style={{ ...card, padding: "1rem 1.1rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 8 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: "1.05rem" }}>Audience profiles</h2>
            <p style={{ ...muted, margin: "2px 0 0" }}>The ideal customers of {brand?.name ?? "this brand"}. Add or change them under Strategy.</p>
          </div>
          <button type="button" className="btn-secondary" onClick={openWizard}>Open setup wizard</button>
        </div>
        {icps.length === 0 ? <p style={muted}>No profiles yet.</p> : (
          <div style={{ display: "grid", gap: 6 }}>
            {icps.map((p) => (
              <div key={p.id} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "8px 12px" }}>
                <b style={{ fontSize: "0.88rem" }}>{p.name}</b> <span style={{ ...muted, fontSize: "0.72rem" }}>{p.source === "ai" ? "· suggested" : "· written by you"}</span>
                <div style={muted}>{[p.jobTitle, p.industry, p.location, p.companySize].filter(Boolean).join(" · ")}</div>
                {p.painPoints ? <div style={{ ...muted, fontSize: "0.78rem" }}>{p.painPoints}</div> : null}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
