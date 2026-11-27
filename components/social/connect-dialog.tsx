"use client";

// Social Media app: "Connect socials". The nine channels sign in with the platform itself (popup, or the Bluesky form): accounts connected this way can post, be managed and be analysed.
// Below, a collapsed "test account" option for trying the planner without connecting anything: posts on a test account stay in Cluvex and nothing is sent to any platform.

import { useCallback, useEffect, useState } from "react";
import { PLATFORMS, type PlatformKey } from "@/lib/social/shared";
import { api } from "./api";
import { ConnectPanel, type PlatformRow } from "./connect-flow";
import { useSocial } from "./context";
import { Modal, PlatformDot, card, input, muted } from "./ui";

export function ConnectDialog({ onClose }: { onClose: () => void }) {
  const { brand, reload } = useSocial();
  const [platforms, setPlatforms] = useState<PlatformRow[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [connected, setConnected] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<PlatformKey | null>(null);
  const [error, setError] = useState("");
  const [invite, setInvite] = useState("");
  const [copied, setCopied] = useState(false);

  const loadPlatforms = useCallback(() => {
    if (!brand) return;
    void api.platforms(brand.id).then((r) => { if (r.ok) setPlatforms(r.data.platforms as PlatformRow[]); else setLoadError(r.error); });
  }, [brand]);
  useEffect(() => { loadPlatforms(); }, [loadPlatforms]);

  const makeInvite = async () => {
    if (!brand) return;
    setError("");
    const r = await api.createInvite(brand.id);
    if (!r.ok) { setError(r.error); return; }
    setInvite(r.data.url);
  };

  const addTest = async (platform: PlatformKey) => {
    if (!brand) return;
    setBusy(platform); setError("");
    const r = await api.connect(brand.id, platform, name.trim());
    setBusy(null);
    if (!r.ok) { setError(r.error); return; }
    setConnected((a) => [...a, r.data.account.name]);
    setName("");
    await reload();
  };

  return (
    <Modal title="Connect socials" onClose={onClose} width={720}>
      {loadError ? <p role="alert" style={{ color: "#EF4444" }}>{loadError}</p> : null}
      <ConnectPanel
        platforms={loadError ? [] : platforms}
        saveKeys={async (platform, id, secret) => { const r = await api.savePlatformKeys(platform, id, secret); return r.ok ? { ok: true } : { ok: false, error: r.error }; }}
        onKeysSaved={loadPlatforms}
        confirm={async (grantId, picks) => {
          if (!brand) return { ok: false, error: "Choose a brand first." };
          const r = await api.confirmGrant(brand.id, grantId, picks);
          if (!r.ok) return { ok: false, error: r.error };
          await reload();
          return { ok: true, names: r.data.accounts.map((a) => a.name) };
        }}
        bluesky={async (handle, pw) => {
          if (!brand) return { ok: false, error: "Choose a brand first." };
          const r = await api.connectBluesky(brand.id, handle, pw);
          if (!r.ok) return { ok: false, error: r.error };
          await reload();
          return { ok: true, names: [r.data.account.name] };
        }}
        onConnected={(names) => setConnected((c) => [...c, ...names])}
      />
      {connected.length ? <p style={{ ...muted, color: "#22C55E" }} aria-live="polite">Connected: {connected.join(", ")}.</p> : null}
      {error ? <p role="alert" style={{ color: "#EF4444", fontSize: "0.84rem" }}>{error}</p> : null}

      <div style={{ ...card, marginTop: 14, padding: "0.8rem 1rem", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div>
          <b style={{ fontSize: "0.88rem" }}>Need your client to connect accounts for you?</b>
          <div style={muted}>Send a link: the client signs in to their own accounts without a Cluvex login.</div>
        </div>
        <button type="button" className="btn-secondary" disabled={!brand} onClick={() => void makeInvite()}>Send social connect invite</button>
      </div>
      {invite ? (
        <div style={{ ...card, marginTop: 10, padding: "0.7rem 1rem" }} aria-live="polite">
          <div style={muted}>Send this link to your client. It works once and expires in 7 days. It is shown only now.</div>
          <div style={{ display: "flex", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
            <input readOnly value={invite} aria-label="Invite link" onFocus={(e) => e.currentTarget.select()} style={{ ...input, flex: 1, minWidth: 240 }} />
            <button type="button" className="btn-secondary" onClick={() => { void navigator.clipboard?.writeText(invite).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => {}); }}>{copied ? "Copied" : "Copy"}</button>
          </div>
        </div>
      ) : null}

      <details style={{ marginTop: 14 }}>
        <summary style={{ cursor: "pointer", fontSize: "0.84rem", color: "var(--text-muted)" }}>Just trying it out? Add a test account instead</summary>
        <p style={{ ...muted, margin: "8px 0" }}>A test account lets you plan, schedule and review posts without connecting anything. Posts on it are kept in Cluvex and marked published: <b>nothing is posted to the platform</b>.</p>
        <input aria-label="Name for the test account" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="Name for the test account (optional)" style={{ ...input, marginBottom: 8 }} />
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: 8 }}>
          {PLATFORMS.map((p) => (
            <button key={p.key} type="button" className="btn-secondary" disabled={busy !== null || !brand} onClick={() => void addTest(p.key)} style={{ display: "flex", alignItems: "center", gap: 10, justifyContent: "flex-start", padding: "8px 10px" }}>
              <PlatformDot platform={p.key} size={22} /><span style={{ fontSize: "0.82rem" }}>{busy === p.key ? "Adding…" : `Test ${p.label}`}</span>
            </button>
          ))}
        </div>
      </details>
    </Modal>
  );
}
