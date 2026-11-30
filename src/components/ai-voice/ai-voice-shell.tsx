"use client";

// Tool Library > AI Voice Assistant: the Dograh voice-agent platform. The first visit starts it (on this computer); the page polls
// until it answers, then shows it in a frame. Nothing to start or connect by hand.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

export type VoiceState = "checking" | "starting" | "signing-in" | "up" | "failed";

/** Setting up a fresh account: its own sign-up (automatic), then a voice agent, then a phone number. Each opens that page in the frame. */
export const SETUP_STEPS = [
  { key: "agent", label: "Set up your voice agent", path: "/workflow" },
  { key: "telephony", label: "Connect telephony", path: "/telephony-configurations" },
] as const;
export interface VoicePreview { state: VoiceState; url?: string; admin?: boolean; reason?: string; log?: string }

const card: React.CSSProperties = { background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 16, padding: "1.1rem 1.2rem" };
const muted: React.CSSProperties = { color: "var(--text-muted)", fontSize: "0.84rem", lineHeight: 1.6 };
const POLL_MS = 3000;

type StatusAnswer = { ok?: boolean; state?: string; url?: string; admin?: boolean; reason?: string; log?: string };

/** `preview` shows the page in a given state without asking the server (tests). */
export function AiVoiceShell({ preview }: { preview?: VoicePreview }) {
  const [state, setState] = useState<VoiceState>(preview?.state ?? "checking");
  const [url, setUrl] = useState(preview?.url ?? "");
  const [admin, setAdmin] = useState(preview?.admin ?? false);
  const [reason, setReason] = useState(preview?.reason ?? "");
  const [log, setLog] = useState(preview?.log ?? "");
  const [waited, setWaited] = useState(0);
  const [page, setPage] = useState<string>("/after-sign-in");
  const [fresh, setFresh] = useState(false);
  const [loaded, setLoaded] = useState(false);
  // Test calls use the microphone. The browser asks once per site; ask up front, in a modal, so it never pops up mid-call.
  const [mic, setMic] = useState<"unknown" | "ask" | "done">("unknown");
  const [micNote, setMicNote] = useState("");
  useEffect(() => {
    if (state !== "up" || mic !== "unknown") return;
    const q = navigator.permissions?.query?.({ name: "microphone" as PermissionName });
    if (!q) { setMic("done"); return; }
    q.then((r) => setMic(r.state === "prompt" ? "ask" : "done")).catch(() => setMic("done"));
  }, [state, mic]);
  const allowMic = useCallback(async () => {
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: true });
      st.getTracks().forEach((t) => t.stop());
      setMic("done");
    } catch { setMicNote("The microphone is blocked. Click the lock icon in the address bar, allow Microphone for this site, then reload."); }
  }, []);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const ask = useCallback(async (retry = false) => {
    const r = await fetch("/api/ai-voice/status", { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ retry }) })
      .then((x) => x.json()).catch(() => null) as StatusAnswer | null;
    setAdmin(r?.admin === true);
    if (!r || r.ok === false) { setState("failed"); setReason("Could not check the voice assistant just now. Try again."); setLog(""); return; }
    if (r.state === "up" && r.url) {
      // Sign THIS account in to the assistant (its own fresh account on the first visit); the frame then opens as it and no other.
      setUrl(r.url); setState("signing-in");
      const s = await fetch("/api/ai-voice/session", { method: "POST", cache: "no-store" }).then((x) => x.json()).catch(() => null) as { ok?: boolean; created?: boolean; error?: string } | null;
      if (!s || s.ok === false) { setState("failed"); setReason(s?.error ?? "Could not sign you in to the voice assistant."); setLog(""); return; }
      setFresh(s.created === true); setState("up"); return;
    }
    if (r.state === "starting") { setState("starting"); return; }
    setState("failed"); setReason(r.reason ?? "The voice assistant is not available right now."); setLog(r.log ?? "");
  }, []);

  useEffect(() => { if (!preview) void ask(); }, [preview, ask]);

  useEffect(() => {
    if (preview || (state !== "starting" && state !== "checking")) return;
    timer.current = setTimeout(() => { setWaited((w) => w + POLL_MS); void ask(); }, POLL_MS);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [state, waited, preview, ask]);

  return (
    <div style={{ maxWidth: 1400, margin: "0 auto", display: "flex", flexDirection: "column", gap: "0.8rem", height: "calc(100dvh - 56px - 4rem)", minHeight: 480 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: "1rem", flexWrap: "wrap" }}>
        <div>
          <Link href="/tool-library" style={{ fontSize: "0.8rem", color: "var(--text-muted)", textDecoration: "none" }}>← Back to Tool Library</Link>
          <h1 className="page-title" style={{ margin: "0.3rem 0 0" }}>AI Voice Assistant</h1>
        </div>
        {state === "up" ? <a className="btn-secondary" href={`${url}${page}`} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}>Full screen ↗</a> : null}
      </div>

      {state === "up" && mic === "ask" ? (
        <div role="dialog" aria-modal="true" aria-label="Allow microphone" style={{ position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,.6)", display: "grid", placeItems: "center", padding: "1rem" }}>
          <div style={{ ...card, maxWidth: 420, width: "100%" }}>
            <h2 style={{ margin: "0 0 0.4rem", fontSize: "1.05rem" }}>Allow your microphone</h2>
            <p style={{ ...muted, margin: 0 }}>Test calls to your voice agent use your microphone. Press Allow, then choose “Allow while visiting the site” in your browser’s box so it doesn’t ask again.</p>
            {micNote ? <p style={{ ...muted, color: "var(--red-500, #ef4444)" }}>{micNote}</p> : null}
            <div style={{ display: "flex", gap: 8, marginTop: 14, justifyContent: "flex-end" }}>
              <button type="button" className="btn-secondary" onClick={() => setMic("done")}>Not now</button>
              <button type="button" className="btn-primary" onClick={() => void allowMic()}>Allow microphone</button>
            </div>
          </div>
        </div>
      ) : null}

      {state === "up" ? (
        <nav aria-label="Setup" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", ...muted }}>
          <span>{fresh ? "Your account is ready and empty." : "Your account:"}</span>
          {SETUP_STEPS.map((st, i) => (
            <button key={st.key} type="button" className="btn-secondary" onClick={() => { setLoaded(false); setPage(st.path); }}>{i + 1}. {st.label}</button>
          ))}
        </nav>
      ) : null}

      {state === "up" && mic !== "unknown" ? (
        <div style={{ position: "relative", flex: 1, minHeight: 0, display: "flex" }}>
        {!loaded ? <div style={{ ...card, position: "absolute", inset: 0, display: "grid", placeItems: "center", textAlign: "center", zIndex: 1 }} aria-live="polite"><div><b>Opening your voice assistant…</b><p style={muted}>The first open can take a minute or two while it loads. It appears here as soon as it is ready.</p></div></div> : null}
        <iframe key={page} onLoad={() => setLoaded(true)} title="AI Voice Assistant" src={`${url}${page}`} allow="microphone; camera; clipboard-write; fullscreen; autoplay" style={{ width: "100%", height: "100%", border: "1px solid var(--border)", borderRadius: 16, background: "var(--bg-panel)" }} />
        </div>
      ) : state === "failed" ? (
        <div style={card} role="alert">
          <h2 style={{ margin: "0 0 0.4rem", fontSize: "1.02rem" }}>{admin ? "The voice assistant could not start" : "AI Voice Assistant is not available right now"}</h2>
          <p style={{ ...muted, margin: 0 }}>{admin ? reason : "Please try again in a few minutes, or ask your admin."}</p>
          {admin && log ? <pre style={{ ...muted, marginTop: 10, maxHeight: 220, overflow: "auto", whiteSpace: "pre-wrap", background: "var(--bg-hover, rgba(127,127,127,.12))", borderRadius: 10, padding: 10 }}>{log}</pre> : null}
          <div style={{ marginTop: 12 }}>
            <button type="button" className="btn-primary" onClick={() => { setState("starting"); setWaited(0); void ask(admin); }}>{admin ? "Retry" : "Try again"}</button>
          </div>
        </div>
      ) : (
        <div style={{ ...card, textAlign: "center", padding: "3rem 1rem" }} aria-live="polite">
          <b>{state === "signing-in" ? "Opening your AI Voice Assistant account…" : "Starting AI Voice Assistant…"}</b>
          <p style={muted}>{waited > 20_000 ? "The first start takes a minute or two. This page opens it as soon as it is ready." : "One moment."}</p>
        </div>
      )}
    </div>
  );
}
