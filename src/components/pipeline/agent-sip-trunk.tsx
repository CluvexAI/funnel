"use client";

// AI Voice Agent → API Keys → SIP Trunk: add, edit and remove SIP trunks (bring your own carrier).
// Passwords are write-only: stored on the server, never shown again.

import { useCallback, useEffect, useState } from "react";
import {
  MAX_GATEWAYS, SIP_PROTOCOLS, blankTrunk, defaultGateway, gatewayLabel,
  type SipGateway, type SipProtocol, type SipTrunkView,
} from "@/lib/voice-keys/sip";
import { confirmDialog } from "@/components/ui/dialogs";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
async function call(url: string, init?: RequestInit) {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const d: Json = await res.json().catch(() => ({}));
  return { ok: res.ok && d.ok !== false, d };
}

// ─── look: dark cards; primary actions and checkboxes follow the app theme colour ─────────────
const ACCENT = "var(--accent)";
const card: React.CSSProperties = { background: "var(--c-0f0f13)", border: "1px solid var(--c-25252d)", borderRadius: 12, padding: "1.1rem 1.2rem" };
const subCard: React.CSSProperties = { background: "var(--c-0f0f13)", border: "1px solid var(--border-accent, var(--c-2a3550))", borderRadius: 12, padding: "1rem 1.1rem", display: "grid", gap: "0.8rem" };
const input: React.CSSProperties = { width: "100%", background: "var(--c-27272d)", color: "var(--zinc-100)", border: "1px solid transparent", borderRadius: 8, padding: "0.7rem 0.85rem", fontSize: "0.82rem", fontFamily: "inherit", outline: "none" };
const label: React.CSSProperties = { display: "block", fontSize: "0.84rem", fontWeight: 800, color: "var(--zinc-100)", marginBottom: 6 };
const help: React.CSSProperties = { fontSize: "0.68rem", color: "var(--c-7c7c88)", marginTop: 5 };
// Used together with className="btn-primary": the theme supplies the colour, gradient, glow and readable text.
const primarySize: React.CSSProperties = { borderRadius: 8, padding: "0.6rem 1.1rem", fontWeight: 800, fontSize: "0.82rem", fontFamily: "inherit" };
const outlineBtn: React.CSSProperties = { background: "transparent", color: "var(--zinc-100)", border: "1px solid var(--c-3a3a44)", borderRadius: 8, padding: "0.55rem 0.95rem", fontWeight: 700, fontSize: "0.8rem", cursor: "pointer", fontFamily: "inherit", display: "inline-flex", alignItems: "center", gap: 8 };
const check: React.CSSProperties = { display: "flex", alignItems: "center", gap: 9, fontSize: "0.82rem", fontWeight: 700, color: "var(--zinc-100)", cursor: "pointer" };
const req = <span style={{ color: "var(--red-400)" }}> *</span>;

interface GatewayDraft { host: string; port: string; netmask: string; protocol: SipProtocol; allowInbound: boolean; allowOutbound: boolean; optionsPing: boolean }
interface Draft {
  id?: string; name: string; gateways: GatewayDraft[]; username: string; password: string; hasPassword: boolean; passwordHint: string;
  useRegistration: boolean; leadingPlus: boolean; clusterSip: boolean; techPrefix: string; diversionHeader: string;
}

const toGatewayDraft = (g: SipGateway): GatewayDraft => ({ ...g, port: String(g.port), netmask: String(g.netmask) });
function newDraft(): Draft {
  const b = blankTrunk();
  return { name: b.name, gateways: [toGatewayDraft(defaultGateway())], username: "", password: "", hasPassword: false, passwordHint: "", useRegistration: false, leadingPlus: false, clusterSip: false, techPrefix: "", diversionHeader: "" };
}
const draftOf = (t: SipTrunkView): Draft => ({
  id: t.id, name: t.name, gateways: t.gateways.map(toGatewayDraft), username: t.username, password: "", hasPassword: t.hasPassword, passwordHint: t.passwordHint,
  useRegistration: t.useRegistration, leadingPlus: t.leadingPlus, clusterSip: t.clusterSip, techPrefix: t.techPrefix, diversionHeader: t.diversionHeader,
});

export function SipTrunkPanel({ onBack, onChanged }: { onBack: () => void; onChanged: () => void }) {
  const [trunks, setTrunks] = useState<SipTrunkView[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await call("/api/voice-keys/sip-trunks");
    setTrunks(r.ok ? r.d.trunks : []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  // Any edit clears the last error — it was about the previous attempt.
  const set = (patch: Partial<Draft>) => { setError(""); setDraft((d) => (d ? { ...d, ...patch } : d)); };
  const setGateway = (i: number, patch: Partial<GatewayDraft>) => { setError(""); setDraft((d) => (d ? { ...d, gateways: d.gateways.map((g, j) => (j === i ? { ...g, ...patch } : g)) } : d)); };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setBusy(true); setError("");
    const { id, hasPassword: _h, passwordHint: _p, ...body } = draft;
    void _h; void _p;
    const payload = { ...body, gateways: draft.gateways.map((g) => ({ ...g, port: g.port.trim() === "" ? NaN : Number(g.port), netmask: g.netmask.trim() === "" ? 32 : Number(g.netmask) })) };
    const r = id
      ? await call(`/api/voice-keys/sip-trunks/${id}`, { method: "PUT", body: JSON.stringify(payload) })
      : await call("/api/voice-keys/sip-trunks", { method: "POST", body: JSON.stringify(payload) });
    setBusy(false);
    if (!r.ok) { setError(r.d.error ?? "Couldn't save the SIP trunk."); return; }
    setDraft(null);
    await load();
    onChanged();
  };

  const remove = async (t: SipTrunkView) => {
    if (!(await confirmDialog(`Delete the SIP trunk “${t.name}”? Numbers and agents using it will stop working.`))) return;
    const r = await call(`/api/voice-keys/sip-trunks/${t.id}`, { method: "DELETE" });
    if (r.ok) { await load(); onChanged(); } else setError(r.d.error ?? "Couldn't delete.");
  };

  return (
    <div id="voice-sip-trunk" style={{ display: "grid", gap: "0.9rem" }}>
      <div>
        <button type="button" onClick={onBack} style={{ background: "none", border: 0, color: "var(--c-7c7c88)", fontSize: "0.7rem", cursor: "pointer", padding: 0, marginBottom: 6, fontFamily: "inherit" }}>← API Keys</button>
        <h2 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 800 }}>SIP Trunk</h2>
        <p style={{ margin: "0.25rem 0 0", fontSize: "0.78rem", color: "var(--c-9a9aa6)" }}>Bring your own SIP trunk or carrier for phone connectivity.</p>
      </div>

      {error && !draft ? <div role="alert" style={{ color: "var(--red-400)", fontSize: "0.76rem" }}>{error}</div> : null}

      {trunks === null ? <p style={{ fontSize: "0.74rem", color: "var(--c-7c7c88)" }}>Loading…</p> : null}

      {/* saved trunks */}
      {!draft && trunks && trunks.length > 0 ? (
        <div style={{ display: "grid", gap: "0.6rem" }}>
          {trunks.map((t) => (
            <div key={t.id} style={{ ...card, display: "grid", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <strong style={{ fontSize: "0.92rem", flex: 1, minWidth: 140 }}>{t.name}</strong>
                <button type="button" style={outlineBtn} onClick={() => { setError(""); setDraft(draftOf(t)); }} aria-label={`Edit ${t.name}`}>Edit</button>
                <button type="button" style={{ ...outlineBtn, color: "var(--red-400)" }} onClick={() => void remove(t)} aria-label={`Delete ${t.name}`}>Delete</button>
              </div>
              <div style={{ display: "grid", gap: 3, fontSize: "0.74rem", color: "var(--c-b4b4be)" }}>
                {t.gateways.map((g, i) => (
                  <div key={i}>
                    <code style={{ color: "var(--zinc-100)" }}>{gatewayLabel(g)}</code>
                    <span style={{ color: "var(--c-7c7c88)" }}> · {[g.allowInbound && "inbound", g.allowOutbound && "outbound", g.optionsPing && "options ping"].filter(Boolean).join(" · ")}</span>
                  </div>
                ))}
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", fontSize: "0.64rem" }}>
                {t.username ? <span className="badge badge-neutral">user: {t.username}</span> : null}
                {t.hasPassword ? <span className="badge badge-neutral">password {t.passwordHint}</span> : null}
                {t.useRegistration ? <span className="badge badge-neutral">registration</span> : null}
                {t.leadingPlus ? <span className="badge badge-neutral">leading +</span> : null}
                {t.clusterSip ? <span className="badge badge-neutral">cluster SIP</span> : null}
                {t.techPrefix ? <span className="badge badge-neutral">prefix {t.techPrefix}</span> : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {/* add card */}
      {!draft && trunks ? (
        <div style={{ ...card, display: "grid", gap: "0.8rem" }}>
          <div>
            <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 800 }}>Add New SIP Trunk</h3>
            <p style={{ margin: "0.25rem 0 0", fontSize: "0.74rem", color: "var(--c-9a9aa6)" }}>Configure a new SIP trunk connection</p>
          </div>
          <button type="button" id="sip-configure" className="btn-primary" style={{ ...primarySize, width: "100%", padding: "0.75rem 1rem" }} onClick={() => { setError(""); setDraft(newDraft()); }}>
            <span aria-hidden="true" style={{ fontSize: "1.1rem", lineHeight: 1 }}>+</span> Configure New SIP Trunk
          </button>
        </div>
      ) : null}

      {/* form */}
      {draft ? (
        <form onSubmit={save} style={{ display: "grid", gap: "0.9rem" }} aria-label={draft.id ? "Edit SIP trunk" : "Add new SIP trunk"}>
          <div style={{ ...card, display: "grid", gap: "1rem" }}>
            <div>
              <h3 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 800 }}>{draft.id ? "Edit SIP Trunk" : "Add New SIP Trunk"}</h3>
              <p style={{ margin: "0.25rem 0 0", fontSize: "0.74rem", color: "var(--c-9a9aa6)" }}>{draft.id ? "Change this SIP trunk connection" : "Configure a new SIP trunk connection"}</p>
            </div>

            <div>
              <label htmlFor="sip-name" style={label}>Name{req}</label>
              <input id="sip-name" style={input} value={draft.name} maxLength={80} placeholder="My SIP Trunk" onChange={(e) => set({ name: e.target.value })} />
              <div style={help}>A descriptive name for this SIP trunk</div>
            </div>

            <div>
              <h3 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 800 }}>Gateway Configuration</h3>
              <p style={{ margin: "0.5rem 0 0.4rem", fontSize: "0.74rem", color: "var(--c-9a9aa6)", lineHeight: 1.5 }}>Configure at least one SIP gateway where your trunk provider accepts connections.</p>
              <a href="https://datatracker.ietf.org/doc/html/rfc3261" target="_blank" rel="noopener noreferrer" style={{ fontSize: "0.72rem", color: "var(--c-5b9cf6)", textDecoration: "none" }}>Read the docs ↗</a>
            </div>

            {draft.gateways.map((g, i) => (
              <div key={i} style={subCard} role="group" aria-label={`Gateway #${i + 1}`}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <h4 style={{ margin: 0, fontSize: "0.98rem", fontWeight: 800, flex: 1 }}>Gateway #{i + 1}</h4>
                  <button
                    type="button"
                    aria-label={`Remove gateway #${i + 1}`}
                    title={draft.gateways.length === 1 ? "A trunk needs at least one gateway" : "Remove this gateway"}
                    disabled={draft.gateways.length === 1}
                    onClick={() => set({ gateways: draft.gateways.filter((_, j) => j !== i) })}
                    style={{ width: 34, height: 34, borderRadius: 8, border: 0, background: "var(--c-e53e3e)", color: "var(--white)", cursor: draft.gateways.length === 1 ? "not-allowed" : "pointer", opacity: draft.gateways.length === 1 ? 0.45 : 1, display: "grid", placeItems: "center" }}
                  >
                    <svg viewBox="0 0 20 20" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M7 2h6l1 1h3v2H3V3h3l1-1Zm-2 5h10l-.7 10.2a1.5 1.5 0 0 1-1.5 1.4H7.2a1.5 1.5 0 0 1-1.5-1.4L5 7Zm3 2v7h1.5V9H8Zm3 0v7h1.5V9H11Z" /></svg>
                  </button>
                </div>
                <div>
                  <label htmlFor={`sip-host-${i}`} style={label}>IP Address / Domain{req}</label>
                  <input id={`sip-host-${i}`} style={input} value={g.host} placeholder="e.g., 192.168.1.1 or sip.example.com" autoComplete="off" spellCheck={false} onChange={(e) => setGateway(i, { host: e.target.value })} />
                  <div style={help}>IPv4 address or domain name</div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div>
                    <label htmlFor={`sip-port-${i}`} style={label}>Port</label>
                    <input id={`sip-port-${i}`} style={input} type="number" min={1} max={65535} inputMode="numeric" value={g.port} onChange={(e) => setGateway(i, { port: e.target.value })} />
                  </div>
                  <div>
                    <label htmlFor={`sip-mask-${i}`} style={label}>Netmask</label>
                    <input id={`sip-mask-${i}`} style={input} type="number" min={0} max={32} inputMode="numeric" value={g.netmask} onChange={(e) => setGateway(i, { netmask: e.target.value })} />
                  </div>
                </div>
                <div>
                  <label htmlFor={`sip-proto-${i}`} style={label}>Outbound Protocol</label>
                  <select id={`sip-proto-${i}`} style={{ ...input, appearance: "auto", background: "var(--c-0f0f13)", border: "1px solid var(--c-3a3a44)" }} value={g.protocol} onChange={(e) => setGateway(i, { protocol: e.target.value as SipProtocol })}>
                    {SIP_PROTOCOLS.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
                <div style={{ display: "grid", gap: 9 }}>
                  <label style={check}><input type="checkbox" style={{ accentColor: ACCENT, width: 16, height: 16 }} checked={g.allowInbound} onChange={(e) => setGateway(i, { allowInbound: e.target.checked })} /> Allow inbound calls</label>
                  <label style={check}><input type="checkbox" style={{ accentColor: ACCENT, width: 16, height: 16 }} checked={g.allowOutbound} onChange={(e) => setGateway(i, { allowOutbound: e.target.checked })} /> Allow outbound calls</label>
                  <label style={check}><input type="checkbox" style={{ accentColor: ACCENT, width: 16, height: 16 }} checked={g.optionsPing} onChange={(e) => setGateway(i, { optionsPing: e.target.checked })} /> Enable options ping</label>
                </div>
              </div>
            ))}

            <div>
              <button type="button" style={outlineBtn} disabled={draft.gateways.length >= MAX_GATEWAYS} onClick={() => set({ gateways: [...draft.gateways, toGatewayDraft(defaultGateway())] })}>
                <span aria-hidden="true">+</span> Add Another Gateway
              </button>
            </div>

            <div style={subCard}>
              <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 800 }}>Authentication (Optional)</h3>
              <div>
                <label htmlFor="sip-user" style={label}>Username</label>
                <input id="sip-user" style={input} value={draft.username} maxLength={100} placeholder="Authentication username" autoComplete="off" onChange={(e) => set({ username: e.target.value })} />
              </div>
              <div>
                <label htmlFor="sip-pass" style={label}>Password</label>
                <input id="sip-pass" style={input} type="password" value={draft.password} maxLength={200} autoComplete="new-password" placeholder={draft.hasPassword ? `${draft.passwordHint} (saved — leave blank to keep)` : "Authentication password"} onChange={(e) => set({ password: e.target.value })} />
                <div style={help}>Stored on the server and never shown again.</div>
              </div>
              <label style={check}><input type="checkbox" style={{ accentColor: ACCENT, width: 16, height: 16 }} checked={draft.useRegistration} onChange={(e) => set({ useRegistration: e.target.checked })} /> Use SIP Registration</label>
            </div>

            <div style={subCard}>
              <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 800 }}>Advanced Settings (Optional)</h3>
              <label style={check}><input type="checkbox" style={{ accentColor: ACCENT, width: 16, height: 16 }} checked={draft.leadingPlus} onChange={(e) => set({ leadingPlus: e.target.checked })} /> Enable leading plus for outbound calls</label>
              <label style={check}><input type="checkbox" style={{ accentColor: ACCENT, width: 16, height: 16 }} checked={draft.clusterSip} onChange={(e) => set({ clusterSip: e.target.checked })} /> Use Cluster SIP</label>
              <div>
                <label htmlFor="sip-prefix" style={label}>Tech Prefix</label>
                <input id="sip-prefix" style={input} value={draft.techPrefix} maxLength={20} placeholder="Tech prefix for outbound calls" onChange={(e) => set({ techPrefix: e.target.value })} />
              </div>
              <div>
                <label htmlFor="sip-div" style={label}>SIP Diversion Header</label>
                <input id="sip-div" style={input} value={draft.diversionHeader} maxLength={200} placeholder="SIP diversion header" onChange={(e) => set({ diversionHeader: e.target.value })} />
              </div>
            </div>

            {error ? <div role="alert" style={{ color: "var(--red-400)", fontSize: "0.78rem", lineHeight: 1.45 }}>⚠ {error}</div> : null}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" style={outlineBtn} onClick={() => { setDraft(null); setError(""); }}>Cancel</button>
              <button type="submit" id="sip-save" className="btn-primary" style={{ ...primarySize, opacity: busy ? 0.7 : 1 }} disabled={busy}>{busy ? "Saving…" : "Save SIP Trunk"}</button>
            </div>
          </div>
        </form>
      ) : null}
    </div>
  );
}
