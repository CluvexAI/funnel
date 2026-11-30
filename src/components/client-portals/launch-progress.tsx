"use client";

// Client Portals — the launch sequence shown after "Create Client Portal":
//   Screen A  PORTAL AUDIT "Analysing <business>…"   the 360° analysis, one step at a time (real job stages)
//   Screen B  "Building your portal"                  the real build job's stages, with credits
// Rendered into document.body above every modal (the wizard Modal is z-index 9000) so it is always visible.
// Screen A finishes with the findings and auto-continues after a few seconds (Continue now / Pause).

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { AnalysisJobView, CreateJobView } from "./api";
import { StageProgress, useDwell, type ProgressStage } from "./stage-progress";

export type LaunchState =
  | { phase: "analyzing"; analysis: AnalysisJobView | null }
  | { phase: "building"; analysis: AnalysisJobView | null; build: CreateJobView | null }
  | { phase: "error"; message: string };

const AUTO_CONTINUE_S = 5;
const BUILD_FALLBACK: ProgressStage[] = [
  { id: "analyze", label: "Reading your request", status: "pending" },
  { id: "research", label: "Researching your business online", status: "pending" },
  { id: "catalogue", label: "Stocking your products & services", status: "pending" },
  { id: "verify", label: "Finalizing & publishing", status: "pending" },
];

export function LaunchProgress({
  state,
  business,
  categoryLabel,
  onContinue,
  onBuildSettled,
  onRetry,
  onClose,
}: {
  state: LaunchState;
  business: string;
  categoryLabel: string;
  /** Screen A → B (auto after the countdown, or the Continue button). */
  onContinue: () => void;
  /** Screen B: the job finished and every step has been shown ticked. */
  onBuildSettled: () => void;
  onRetry: () => void;
  onClose: () => void;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted || typeof document === "undefined") return null;
  return createPortal(
    <div id="launch-progress" role="status" aria-live="polite" style={{ position: "fixed", inset: 0, zIndex: 9500, display: "grid", placeItems: "center", background: "rgba(5,5,12,0.82)", backdropFilter: "blur(6px)", padding: "1rem", overflowY: "auto" }}>
      <div style={{ width: "min(580px, 100%)", background: "var(--bg-panel, #0f0f1a)", border: "1px solid var(--border, #2a2a3d)", borderRadius: 18, padding: "1.6rem 1.5rem", boxShadow: "0 24px 80px rgba(0,0,0,.6)" }}>
        {state.phase === "analyzing" ? <Audit analysis={state.analysis} business={business} onContinue={onContinue} /> : null}
        {state.phase === "building" ? <Build state={state} business={business} categoryLabel={categoryLabel} onSettled={onBuildSettled} /> : null}
        {state.phase === "error" ? (
          <div data-testid="launch-error">
            <div style={eyebrow}>COULD NOT FINISH</div>
            <h2 style={title}>Something went wrong</h2>
            <p style={{ fontSize: "0.85rem", color: "var(--text-secondary)", margin: "0.5rem 0 1rem" }}>{state.message}</p>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
              <button type="button" className="btn-primary" onClick={onRetry}>Retry</button>
            </div>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

function Audit({ analysis, business, onContinue }: { analysis: AnalysisJobView | null; business: string; onContinue: () => void }) {
  const stages: ProgressStage[] = analysis?.stages ?? [];
  const { shown, settled } = useDwell(stages, 550);
  const finished = analysis?.status === "done" && settled;
  const [paused, setPaused] = useState(false);
  const [left, setLeft] = useState(AUTO_CONTINUE_S);
  const fired = useRef(false);

  useEffect(() => {
    if (!finished || paused) return;
    if (left <= 0) {
      if (!fired.current) {
        fired.current = true;
        onContinue();
      }
      return;
    }
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [finished, paused, left, onContinue]);

  const b = analysis?.badges;
  const showBadges = b && shown >= 1;
  return (
    <div data-testid="launch-audit">
      <div style={eyebrow}>PORTAL AUDIT</div>
      <h2 style={title}>Analysing {business}…</h2>
      <p style={sub}>Checking what this business really offers, so the portal only lists that.</p>
      {showBadges ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, margin: "0.8rem 0 0" }}>
          {b.gmbCategory ? <span style={chip}>Google: {b.gmbCategory}</span> : null}
          {b.rating != null ? <span style={chip}>★ {b.rating}{b.reviews != null ? ` (${b.reviews})` : ""}</span> : null}
          <span style={chip}>{b.hasPhone ? "Has phone" : "No phone listed"}</span>
          <span style={chip}>{b.hasWebsite ? "Has website" : "No website"}</span>
        </div>
      ) : null}
      {stages.length ? (
        <StageProgress stages={stages} shown={shown} label="BUILDING YOUR REPORT" />
      ) : (
        <p style={{ ...sub, marginTop: "1rem" }}>Starting…</p>
      )}
      {finished && analysis ? (
        <div style={{ marginTop: "1rem", display: "grid", gap: 8, fontSize: "0.76rem", color: "var(--text-secondary)" }}>
          {analysis.offerings.length ? <div><strong style={strong}>Offers:</strong> {analysis.offerings.join(" · ")}</div> : null}
          {analysis.notOffered.length ? <div><strong style={strong}>Won&apos;t include:</strong> {analysis.notOffered.join(" · ")}</div> : null}
          {analysis.gaps.length ? (
            <div>
              <strong style={strong}>Opportunities:</strong>
              <ul style={{ margin: "4px 0 0 1rem", padding: 0 }}>{analysis.gaps.map((g) => <li key={g}>{g}</li>)}</ul>
            </div>
          ) : null}
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center", marginTop: 6 }}>
            {!paused && left > 0 ? <small style={{ color: "var(--text-muted)" }}>Building in {left}s…</small> : null}
            <button type="button" className="btn-secondary" onClick={() => setPaused((p) => !p)}>{paused ? "Resume" : "Pause"}</button>
            <button type="button" className="btn-primary" onClick={() => { if (!fired.current) { fired.current = true; onContinue(); } }}>Continue now</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Build({ state, business, categoryLabel, onSettled }: { state: Extract<LaunchState, { phase: "building" }>; business: string; categoryLabel: string; onSettled: () => void }) {
  const build = state.build;
  const stages: ProgressStage[] = build?.stages?.length ? build.stages : BUILD_FALLBACK;
  const { shown, settled } = useDwell(stages, 450);
  const finished = build?.status === "done" && settled;
  const fired = useRef(false);
  useEffect(() => {
    if (finished && !fired.current) {
      fired.current = true;
      onSettled();
    }
  }, [finished, onSettled]);
  return (
    <div data-testid="launch-build">
      <div style={eyebrow}>BUILDING</div>
      <h2 style={title}>Building your portal</h2>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, margin: "0.6rem 0 0" }}>
        <span style={chip}>{[categoryLabel, business].filter(Boolean).join(" · ")}</span>
        {build && build.dueCredits > 0 ? <span style={chip}>{build.dueCredits} credits used</span> : null}
      </div>
      <StageProgress stages={stages} shown={shown} label="BUILDING" />
    </div>
  );
}

const eyebrow: React.CSSProperties = { fontSize: "0.62rem", fontWeight: 800, letterSpacing: "0.08em", color: "var(--accent, #a78bfa)" };
const title: React.CSSProperties = { fontSize: "1.35rem", fontWeight: 800, margin: "0.3rem 0 0", color: "var(--text-primary)" };
const sub: React.CSSProperties = { fontSize: "0.8rem", color: "var(--text-muted)", margin: "0.3rem 0 0" };
const strong: React.CSSProperties = { color: "var(--text-primary)" };
const chip: React.CSSProperties = { fontSize: "0.68rem", fontWeight: 700, padding: "0.2rem 0.55rem", borderRadius: 99, border: "1px solid var(--border, #2a2a3d)", background: "rgba(255,255,255,.04)", color: "var(--text-secondary)" };
