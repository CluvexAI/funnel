"use client";

// Client Portals — the AI agent's business analysis, shown live on the Company Details step while the client fills in the form.
// It only displays what the server reports (the real analysis job's stages); it never invents progress.

import type { AnalysisJobView } from "./api";

export type LiveAnalysis = { sig: string; business: string; state: "running" | "done" | "error"; view: AnalysisJobView | null; error?: string };

const mark = (s: string) => (s === "done" ? "✓" : s === "skipped" ? "–" : s === "running" ? "⏳" : "·");

export function AnalysisLive({ live, onRerun, stale }: { live: LiveAnalysis; onRerun: () => void; stale: boolean }) {
  const stages = live.view?.stages ?? [];
  const done = stages.filter((s) => s.status === "done" || s.status === "skipped").length;
  const pct = live.state === "done" ? 100 : stages.length ? Math.round((done / stages.length) * 100) : 4;
  return (
    <div data-testid="analysis-live" role="status" aria-live="polite" style={{ border: "1px solid var(--border)", borderRadius: 12, background: "var(--bg-card, var(--bg-panel))", padding: "0.8rem 0.9rem", margin: "0.2rem 0 0.9rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.6rem" }}>
        <div style={{ fontSize: "0.66rem", fontWeight: 800, letterSpacing: "0.06em", color: "var(--text-muted)" }}>
          BUSINESS ANALYST 360 · ANALYSING {live.business.toUpperCase()}
        </div>
        <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--accent)" }}>{live.state === "error" ? "stopped" : live.state === "done" ? "done" : `${pct}%`}</span>
      </div>
      <div style={{ height: 6, borderRadius: 99, background: "rgba(255,255,255,.08)", overflow: "hidden", margin: "0.5rem 0 0.6rem" }}>
        <div style={{ width: `${pct}%`, height: "100%", background: "linear-gradient(90deg, var(--accent), #ec4899)", transition: "width .35s ease" }} />
      </div>
      {live.state === "error" ? (
        <p style={{ fontSize: "0.76rem", color: "var(--text-secondary)", margin: 0 }}>{live.error ?? "The analysis could not run."} You can still create the portal.</p>
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "0.3rem" }}>
          {stages.map((s) => (
            <li key={s.id} style={{ fontSize: "0.76rem", color: s.status === "pending" ? "var(--text-muted)" : "var(--text-primary)" }}>
              <span aria-hidden style={{ display: "inline-block", width: "1.2em" }}>{mark(s.status)}</span>
              {s.label}
              {s.detail ? <span style={{ color: "var(--text-muted)" }}> — {s.detail}</span> : null}
            </li>
          ))}
        </ul>
      )}
      {live.state === "done" && live.view?.verdict ? (
        <p data-testid="analyst-verdict" style={{ fontSize: "0.78rem", fontWeight: 700, margin: "0.6rem 0 0", color: live.view.verdict.level === "go" ? "var(--success, #22c55e)" : live.view.verdict.level === "warn" ? "var(--warning, #f59e0b)" : "var(--danger, #ef4444)" }}>
          Verdict: {live.view.verdict.label}
          <span style={{ fontWeight: 400, color: "var(--text-secondary)" }}> — {live.view.verdict.reasons.join(" ")}</span>
        </p>
      ) : null}
      {live.state === "done" && live.view?.summary ? <p style={{ fontSize: "0.76rem", color: "var(--text-secondary)", margin: "0.6rem 0 0" }}>{live.view.summary}</p> : null}
      {live.state !== "running" && stale ? (
        <button type="button" className="btn-secondary" style={{ fontSize: "0.72rem", marginTop: "0.6rem" }} onClick={onRerun}>Details changed: analyse again</button>
      ) : null}
    </div>
  );
}
