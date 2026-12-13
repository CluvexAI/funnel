"use client";

// Tool Library > AI Video Creation: the Open-Higgsfield studio, built into Cluvex. It is shown in a same-origin frame at /ai-video/studio (Cluvex forwards
// to the studio and is its only gate). Nothing to start or connect: the first visit starts the studio; the admin adds provider keys once in its Providers page.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { studioLinks } from "@/lib/ai-video/studio";
import { studioTheme } from "@/lib/ai-video/theme";
import { QuickStudio, type QuickPreview } from "./quick-studio";

export type ShellState = "checking" | "starting" | "up" | "failed";
export interface ShellPreview { state: ShellState; admin?: boolean; reason?: string; log?: string; quick?: QuickPreview }

const card: React.CSSProperties = { background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 16, padding: "1.1rem 1.2rem" };
const muted: React.CSSProperties = { color: "var(--text-muted)", fontSize: "0.84rem", lineHeight: 1.6 };
const POLL_MS = 3000;

type StatusAnswer = { ok?: boolean; state?: string; canManageProviders?: boolean; reason?: string; log?: string };

/** `preview` shows the page in a given state without asking the server (tests). */
export function AiVideoShell({ preview }: { preview?: ShellPreview }) {
  const [state, setState] = useState<ShellState>(preview?.state ?? "checking");
  const [admin, setAdmin] = useState(preview?.admin ?? false);
  const [reason, setReason] = useState(preview?.reason ?? "");
  const [log, setLog] = useState(preview?.log ?? "");
  const [waited, setWaited] = useState(0);
  // Quick Studio (Kie AI) is what people use while the Pro studio starts; once the Pro studio is up they can switch. Someone who was already working in Quick Studio is not moved.
  const [tab, setTab] = useState<"quick" | "pro" | null>(null);
  const [usedQuick, setUsedQuick] = useState(false);
  // /ai-video?long=1 (the studio's "Longer video" link) opens Quick Studio on Long video. Read after the first render, so the first render matches the server.
  const [startLong, setStartLong] = useState(false);
  useEffect(() => { if (new URLSearchParams(window.location.search).get("long") === "1") { setStartLong(true); setUsedQuick(true); setTab("quick"); } }, []);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const links = studioLinks();

  const ask = useCallback(async (retry = false) => {
    const r = await fetch("/api/ai-video/status", { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ retry }) })
      .then((x) => x.json()).catch(() => null) as StatusAnswer | null;
    setAdmin(r?.canManageProviders === true);
    if (!r || r.ok === false) { setState("failed"); setReason("Could not check the studio just now. Try again."); setLog(""); return; }
    if (r.state === "up") { setState("up"); return; }
    if (r.state === "starting") { setState("starting"); return; }
    setState("failed"); setReason(r.reason ?? "The studio is not available right now."); setLog(r.log ?? "");
  }, []);

  useEffect(() => { if (!preview) void ask(); }, [preview, ask]);
  useEffect(() => { if (state === "starting" || state === "failed") setUsedQuick(true); }, [state]);
  const showTab: "quick" | "pro" = tab ?? (state === "up" && !usedQuick ? "pro" : "quick");

  // The studio wears Cluvex's accent: copied into the frame when it loads, and again whenever Cluvex's theme or accent changes.
  const paint = useCallback(() => {
    try {
      const doc = frame.current?.contentDocument;
      const theme = studioTheme(getComputedStyle(document.documentElement).getPropertyValue("--accent"));
      if (!doc || !theme) return;
      for (const [k, v] of Object.entries(theme)) doc.documentElement.style.setProperty(k, v);
    } catch { /* the frame is not ready, or not ours: leave the studio's own colours */ }
  }, []);
  useEffect(() => {
    if (state !== "up") return;
    const obs = new MutationObserver(paint);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class", "data-theme", "data-accent"] });
    return () => obs.disconnect();
  }, [state, paint]);

  // While it starts, ask again every few seconds.
  useEffect(() => {
    if (preview || (state !== "starting" && state !== "checking")) return;
    timer.current = setTimeout(() => { setWaited((w) => w + POLL_MS); void ask(); }, POLL_MS);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [state, waited, preview, ask]);

  return (
    <div style={{ maxWidth: 1400, margin: "0 auto", display: "grid", gap: "0.8rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: "1rem", flexWrap: "wrap" }}>
        <div>
          <Link href="/tool-library" style={{ fontSize: "0.8rem", color: "var(--text-muted)", textDecoration: "none" }}>← Back to Tool Library</Link>
          <h1 className="page-title" style={{ margin: "0.3rem 0 0" }}>AI Video Creation</h1>
        </div>
        {state === "up" && showTab === "pro" ? (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {admin ? <a className="btn-secondary" href={links.providers} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}>Providers ↗</a> : null}
            <a className="btn-secondary" href={links.studio} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}>Full screen ↗</a>
          </div>
        ) : null}
      </div>

      {state === "up" ? (
        <div role="tablist" aria-label="Studio" style={{ display: "flex", gap: 6 }}>
          <button type="button" role="tab" aria-selected={showTab === "quick"} className={showTab === "quick" ? "btn-primary" : "btn-secondary"} onClick={() => { setTab("quick"); setUsedQuick(true); }}>Quick Studio</button>
          <button type="button" role="tab" aria-selected={showTab === "pro"} className={showTab === "pro" ? "btn-primary" : "btn-secondary"} onClick={() => setTab("pro")}>Pro Studio</button>
        </div>
      ) : null}

      {state === "up" && showTab === "pro" ? (
        <iframe ref={frame} onLoad={paint} title="AI Video Studio" src={links.studio} allow="clipboard-write; fullscreen" style={{ width: "100%", height: "calc(100dvh - 11rem)", minHeight: 620, border: "1px solid var(--border)", borderRadius: 16, background: "var(--bg-panel)" }} />
      ) : state === "failed" ? (
        <div style={card} role="alert">
          <h2 style={{ margin: "0 0 0.4rem", fontSize: "1.02rem" }}>{admin ? "The Pro studio could not start" : "AI Video Creation is not available right now"}</h2>
          <p style={{ ...muted, margin: 0 }}>{admin ? reason : "Quick Studio below still works. Please try the Pro studio again in a few minutes, or ask your admin."}</p>
          {admin && log ? <pre style={{ ...muted, marginTop: 10, maxHeight: 220, overflow: "auto", whiteSpace: "pre-wrap", background: "var(--bg-hover, rgba(127,127,127,.12))", borderRadius: 10, padding: 10 }}>{log}</pre> : null}
          <div style={{ marginTop: 12 }}>
            <button type="button" className="btn-primary" onClick={() => { setState("starting"); setWaited(0); void ask(admin); }}>{admin ? "Retry" : "Try again"}</button>
          </div>
        </div>
      ) : state === "starting" ? (
        <div style={{ ...card, padding: "0.8rem 1.1rem" }} aria-live="polite">
          <b>Starting AI Video Studio…</b>
          <p style={{ ...muted, margin: "0.2rem 0 0" }}>{waited > 20_000 ? "The Pro studio's first start takes a few minutes (only once). Make images and clips with Quick Studio below meanwhile; the Pro studio is one click away when it is ready." : "One moment."}</p>
        </div>
      ) : state === "checking" ? (
        <div style={{ ...card, textAlign: "center", padding: "3rem 1rem" }} aria-live="polite">
          <b>Starting AI Video Studio…</b>
          <p style={muted}>One moment.</p>
        </div>
      ) : null}

      {/* One stable spot, so what was typed in Quick Studio survives the Pro studio coming up. */}
      {state !== "checking" && (state !== "up" || usedQuick || tab === "quick") ? (
        <div hidden={state === "up" && showTab !== "quick"}><QuickStudio preview={preview?.quick} startOn={startLong ? "long" : undefined} /></div>
      ) : null}
    </div>
  );
}
