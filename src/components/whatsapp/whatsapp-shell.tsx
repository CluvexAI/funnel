"use client";

// Tool Library > WhatsApp Automation: wacrm (shared inbox, contacts, pipelines, broadcasts, automations). The first visit starts it (on this
// computer) and signs THIS account in to its own empty workspace; the page then shows it in a frame. Nothing to start or log in to by hand.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

export type WaState = "checking" | "starting" | "signing-in" | "welcome" | "up" | "failed";
export interface WaPreview { state: WaState; href?: string; admin?: boolean; reason?: string; log?: string }

/** A fresh account: connect your WhatsApp number first, then everything else. Each opens that page in the frame. */
export const WA_STEPS = [
  { key: "connect", label: "1. Connect WhatsApp", path: "/settings?tab=whatsapp" },
  { key: "inbox", label: "Inbox", path: "/inbox" },
  { key: "contacts", label: "Contacts", path: "/contacts" },
  { key: "broadcasts", label: "Broadcasts", path: "/broadcasts" },
  { key: "automations", label: "Automations", path: "/automations" },
] as const;

const card: React.CSSProperties = { background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 16, padding: "1.1rem 1.2rem" };
const muted: React.CSSProperties = { color: "var(--text-muted)", fontSize: "0.84rem", lineHeight: 1.6 };
const POLL_MS = 3000;

type StatusAnswer = { ok?: boolean; state?: string; admin?: boolean; reason?: string; log?: string; error?: string };
type SessionAnswer = { ok?: boolean; needsAccount?: boolean; href?: string; created?: boolean; connected?: boolean; error?: string };

/** `preview` shows the page in a given state without asking the server (tests). */
export function WhatsappShell({ preview }: { preview?: WaPreview }) {
  const [state, setState] = useState<WaState>(preview?.state ?? "checking");
  const [src, setSrc] = useState(preview?.href ?? "");
  const [origin, setOrigin] = useState("");
  const [admin, setAdmin] = useState(preview?.admin ?? false);
  const [reason, setReason] = useState(preview?.reason ?? "");
  const [log, setLog] = useState(preview?.log ?? "");
  const [waited, setWaited] = useState(0);
  const [fresh, setFresh] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState("");
  // Every start begins by connecting THIS account's own WhatsApp; the rest opens once it is connected.
  const [connected, setConnected] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const landed = useRef(false); // signed in: now take a not-yet-connected account straight to its WhatsApp connection screen

  // Sign THIS account in. A new person has no account yet: they are asked to create their own (nothing is made until they do).
  const openSession = useCallback(async (create: boolean, nm = "") => {
    setState("signing-in");
    const s = await fetch("/api/whatsapp-automation/session", { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ create, name: nm }) }).then((x) => x.json()).catch(() => null) as SessionAnswer | null;
    if (!s || s.ok === false) { setState("failed"); setReason(s?.error ?? "Could not sign you in to WhatsApp Automation."); setLog(""); return; }
    if (s.needsAccount) { setState("welcome"); return; }
    if (!s.href) { setState("failed"); setReason("Could not sign you in to WhatsApp Automation."); setLog(""); return; }
    setOrigin(new URL(s.href).origin); setSrc(s.href); setFresh(s.created === true); setConnected(s.connected === true); setState("up");
  }, []);

  const ask = useCallback(async (retry = false) => {
    const r = await fetch("/api/whatsapp-automation/status", { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ retry }) })
      .then((x) => x.json()).catch(() => null) as StatusAnswer | null;
    setAdmin(r?.admin === true);
    if (!r || r.ok === false) { setState("failed"); setReason("Could not check WhatsApp Automation just now. Try again."); setLog(""); return; }
    if (r.state === "up") { await openSession(false); return; }
    if (r.state === "starting") { setState("starting"); return; }
    setState("failed"); setReason(r.reason ?? "WhatsApp Automation is not available right now."); setLog(r.log ?? "");
  }, [openSession]);

  useEffect(() => { if (!preview) void ask(); }, [preview, ask]);

  useEffect(() => {
    if (preview || (state !== "starting" && state !== "checking")) return;
    timer.current = setTimeout(() => { setWaited((w) => w + POLL_MS); void ask(); }, POLL_MS);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [state, waited, preview, ask]);

  // While not connected, look every few seconds; the moment it is, open the inbox.
  useEffect(() => {
    if (preview || state !== "up" || connected || !origin) return;
    const t = setInterval(async () => {
      const r = await fetch("/api/whatsapp-automation/connection", { cache: "no-store" }).then((x) => x.json()).catch(() => null) as { connected?: boolean } | null;
      if (r?.connected) { setConnected(true); setLoaded(false); setSrc(`${origin}/inbox`); }
    }, 5000);
    return () => clearInterval(t);
  }, [preview, state, connected, origin]);

  // After the first sign-in the frame stays signed in through its own cookies: later steps open plain pages (never the used one-time link).
  const go = (path: string) => { setLoaded(false); setSrc(`${origin}${path}`); };

  return (
    <div style={{ maxWidth: 1400, margin: "0 auto", display: "flex", flexDirection: "column", gap: "0.8rem", height: "calc(100dvh - 56px - 4rem)", minHeight: 480 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: "1rem", flexWrap: "wrap" }}>
        <div>
          <Link href="/tool-library" style={{ fontSize: "0.8rem", color: "var(--text-muted)", textDecoration: "none" }}>← Back to Tool Library</Link>
          <h1 className="page-title" style={{ margin: "0.3rem 0 0" }}>WhatsApp Automation</h1>
        </div>
        {state === "up" ? <a className="btn-secondary" href={`${origin}/inbox`} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}>Full screen ↗</a> : null}
      </div>

      {state === "up" ? (
        <nav aria-label="Setup" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", ...muted }}>
          <span>{!connected ? "Connect your own WhatsApp account to start. It belongs to this account only." : fresh ? "Your account is ready and empty." : "Your account:"}</span>
          {WA_STEPS.map((st) => (
            <button key={st.key} type="button" className="btn-secondary" disabled={!connected && st.key !== "connect"} onClick={() => go(st.path)}>{st.label}</button>
          ))}
        </nav>
      ) : null}

      {state === "up" ? (
        <div style={{ position: "relative", flex: 1, minHeight: 0, display: "flex" }}>
          {!loaded ? <div style={{ ...card, position: "absolute", inset: 0, display: "grid", placeItems: "center", textAlign: "center", zIndex: 1 }} aria-live="polite"><div><b>Opening your WhatsApp workspace…</b><p style={muted}>The first open can take a minute while it loads. It appears here as soon as it is ready.</p></div></div> : null}
          <iframe key={src} onLoad={() => { setLoaded(true); if (!connected && !landed.current) { landed.current = true; setLoaded(false); setSrc(`${origin}/settings?tab=whatsapp`); } }} title="WhatsApp Automation" src={src} allow="clipboard-write; fullscreen" style={{ width: "100%", height: "100%", border: "1px solid var(--border)", borderRadius: 16, background: "var(--bg-panel)" }} />
        </div>
      ) : state === "welcome" ? (
        <form style={{ ...card, maxWidth: 520 }} onSubmit={(e) => { e.preventDefault(); void openSession(true, name); }}>
          <h2 style={{ margin: "0 0 0.4rem", fontSize: "1.1rem" }}>Create your WhatsApp account</h2>
          <p style={{ ...muted, margin: "0 0 0.9rem" }}>Step 1 of 2. This makes a new, empty WhatsApp workspace that belongs only to you. Step 2 is connecting your own WhatsApp number to it. Nobody else can see your chats, contacts or automations.</p>
          <label style={{ ...muted, display: "grid", gap: 6 }}>
            Your name or business name
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="e.g. Acme Marketing" style={{ padding: "0.6rem 0.8rem", borderRadius: 10, border: "1px solid var(--border)", background: "transparent", color: "inherit", fontSize: "0.95rem" }} />
          </label>
          <div style={{ marginTop: 14 }}><button type="submit" className="btn-primary">Create my WhatsApp account</button></div>
        </form>
      ) : state === "failed" ? (
        <div style={card} role="alert">
          <h2 style={{ margin: "0 0 0.4rem", fontSize: "1.02rem" }}>{admin ? "WhatsApp Automation could not start" : "WhatsApp Automation is not available right now"}</h2>
          <p style={{ ...muted, margin: 0 }}>{admin ? reason : "Please try again in a few minutes, or ask your admin."}</p>
          {admin && log ? <pre style={{ ...muted, marginTop: 10, maxHeight: 220, overflow: "auto", whiteSpace: "pre-wrap", background: "var(--bg-hover, rgba(127,127,127,.12))", borderRadius: 10, padding: 10 }}>{log}</pre> : null}
          <div style={{ marginTop: 12 }}>
            <button type="button" className="btn-primary" onClick={() => { setState("starting"); setWaited(0); void ask(admin); }}>{admin ? "Retry" : "Try again"}</button>
          </div>
        </div>
      ) : (
        <div style={{ ...card, textAlign: "center", padding: "3rem 1rem" }} aria-live="polite">
          <b>{state === "signing-in" ? "Opening your WhatsApp account…" : "Starting WhatsApp Automation…"}</b>
          <p style={muted}>{waited > 20_000 ? "The first start takes a minute or two. This page opens it as soon as it is ready." : "One moment."}</p>
        </div>
      )}
    </div>
  );
}
