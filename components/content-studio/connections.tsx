// Content Studio — Connections (plan §3, §5). FB Page / Instagram / GBP health, OAuth
// entry points (existing /api/auth/facebook and /api/auth/google flows), direct
// connect for sandbox/testing, and disconnect with token revocation. Tokens are stored
// encrypted and never shown.

"use client";

import { useState } from "react";
import { toast, confirmDialog } from "@/components/pipeline/ui";
import type { Platform, StudioSnapshot } from "./types";
import { connectSocial, disconnectSocial } from "./api";

const PLATFORM_INFO: Record<Platform, { label: string; color: string; hint: string; externalLabel: string }> = {
  facebook: {
    label: "Facebook Page",
    color: "#1877F2",
    hint: "Page token with pages_manage_posts, pages_read_engagement. Instagram must be linked to this Page.",
    externalLabel: "Page ID",
  },
  instagram: {
    label: "Instagram (Professional)",
    color: "#E1306C",
    hint: "IG User ID + instagram_content_publish scope. Must be a Business/Creator account linked to the FB Page.",
    externalLabel: "IG User ID",
  },
  gbp: {
    label: "Google Business Profile",
    color: "#34A853",
    hint: "OAuth with business.manage scope. Location ID of the business location.",
    externalLabel: "Location ID",
  },
};

export function ConnectionsView({
  portalId,
  snapshot,
  refresh,
}: {
  portalId: string;
  snapshot: StudioSnapshot;
  refresh: () => Promise<void>;
}) {
  const [adding, setAdding] = useState<Platform | null>(null);
  const [externalId, setExternalId] = useState("");
  const [name, setName] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!adding || !externalId.trim() || !token.trim()) {
      toast("External ID and access token are required.", "info");
      return;
    }
    setBusy(true);
    try {
      await connectSocial(portalId, {
        platform: adding,
        externalId: externalId.trim(),
        name: name.trim(),
        accessToken: token.trim(),
        scopes: PLATFORM_INFO[adding].hint,
      });
      toast(`${PLATFORM_INFO[adding].label} connected (token stored encrypted).`, "success");
      setAdding(null);
      setExternalId("");
      setName("");
      setToken("");
      await refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Connect failed.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function disconnect(connectionId: string) {
    if (!(await confirmDialog("Disconnect? The stored token is revoked and scheduled posts for this platform will fail."))) return;
    try {
      await disconnectSocial(portalId, connectionId);
      toast("Disconnected.", "success");
      await refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Disconnect failed.", "error");
    }
  }

  return (
    <div style={{ display: "grid", gap: "0.9rem" }}>
      <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
        <a className="btn-secondary" href="/api/auth/facebook/start" target="_blank" rel="noreferrer">
          Connect via Facebook OAuth
        </a>
        <a className="btn-secondary" href="/api/auth/google/start" target="_blank" rel="noreferrer">
          Connect via Google OAuth
        </a>
        <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
          OAuth handles client consent (plan §12). Grants land here per client; tokens stay encrypted server-side.
        </span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: "0.8rem" }}>
        {(Object.keys(PLATFORM_INFO) as Platform[]).map((platform) => {
          const info = PLATFORM_INFO[platform];
          const conns = snapshot.connections.filter((c) => c.platform === platform);
          return (
            <div key={platform} className="card" style={{ padding: "1rem", display: "grid", gap: "0.6rem" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
                <div
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 8,
                    background: info.color,
                    color: "#fff",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontWeight: 800,
                  }}
                >
                  {info.label.charAt(0)}
                </div>
                <div>
                  <div style={{ fontWeight: 700, fontSize: "0.9rem" }}>{info.label}</div>
                  <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{info.hint}</div>
                </div>
              </div>

              {conns.length === 0 && <div className="badge badge-neutral" style={{ justifySelf: "start" }}>Not connected</div>}
              {conns.map((c) => (
                <div key={c.id} style={{ border: "1px solid var(--border)", borderRadius: 8, padding: "0.55rem 0.75rem", display: "grid", gap: "0.35rem" }}>
                  <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap" }}>
                    <span className={`badge ${c.healthOk ? "badge-success" : "badge-danger"}`}>{c.healthOk ? "healthy" : "reconnect needed"}</span>
                    <span style={{ fontWeight: 600, fontSize: "0.82rem" }}>{c.name || c.externalId}</span>
                  </div>
                  <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                    {info.externalLabel}: {c.externalId}
                    {c.expiresAt ? ` · token expires ${new Date(c.expiresAt).toLocaleDateString()}` : ""}
                  </div>
                  {!c.healthOk && <div style={{ fontSize: "0.72rem", color: "#F87171" }}>⚠ {c.healthReason}</div>}
                  <div style={{ display: "flex", gap: "0.4rem" }}>
                    <button className="btn-ghost" style={{ padding: "0.25rem 0.65rem", fontSize: "0.72rem" }} onClick={() => disconnect(c.id)}>
                      Disconnect
                    </button>
                  </div>
                </div>
              ))}

              {adding === platform ? (
                <div style={{ display: "grid", gap: "0.45rem" }}>
                  <input className="input" placeholder={info.externalLabel} value={externalId} onChange={(e) => setExternalId(e.target.value)} />
                  <input className="input" placeholder="Display name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
                  <input className="input" type="password" placeholder="Access token (stored encrypted)" value={token} onChange={(e) => setToken(e.target.value)} />
                  <div style={{ display: "flex", gap: "0.4rem" }}>
                    <button className="btn-primary" onClick={submit} disabled={busy}>
                      {busy ? "Connecting…" : "Connect"}
                    </button>
                    <button className="btn-ghost" onClick={() => setAdding(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button className="btn-secondary" style={{ justifySelf: "start" }} onClick={() => setAdding(platform)}>
                  + Connect {info.label}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
