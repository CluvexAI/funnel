"use client";

// Shared step list for the analysis and the build. The server's stages are the truth; this only adds a
// minimum on-screen time per step (so a fast stage is still seen being worked on, then ticked) and never
// shows a step as done before the server says so.

import { useEffect, useRef, useState } from "react";

export interface ProgressStage {
  id: string;
  label: string;
  status: "pending" | "running" | "done" | "skipped" | "failed";
  detail?: string;
}

/** How many leading steps may be shown as finished: one more every `dwellMs`, never ahead of the server. */
export function useDwell(stages: ProgressStage[], dwellMs = 500): { shown: number; settled: boolean } {
  let real = 0;
  while (real < stages.length && ["done", "skipped", "failed"].includes(stages[real].status)) real++;
  const [shown, setShown] = useState(0);
  const last = useRef(Date.now());
  useEffect(() => {
    if (shown >= real) return;
    const wait = Math.max(0, dwellMs - (Date.now() - last.current));
    const t = setTimeout(() => {
      last.current = Date.now();
      setShown((n) => n + 1);
    }, wait);
    return () => clearTimeout(t);
  }, [shown, real, dwellMs]);
  return { shown: Math.min(shown, real), settled: stages.length > 0 && shown >= stages.length };
}

export function StageProgress({ stages, shown, label }: { stages: ProgressStage[]; shown: number; label: string }) {
  const pct = stages.length ? Math.round((shown / stages.length) * 100) : 0;
  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.65rem", fontWeight: 800, letterSpacing: "0.06em", color: "var(--text-muted)", margin: "1rem 0 0.35rem" }}>
        <span>{label}</span>
        <span style={{ color: "var(--accent, #a78bfa)" }} data-testid="stage-pct">{pct}%</span>
      </div>
      <div style={{ height: 8, borderRadius: 99, background: "rgba(255,255,255,.08)", overflow: "hidden" }}>
        <div style={{ width: `${pct}%`, height: "100%", borderRadius: 99, background: "linear-gradient(90deg, var(--accent, #a78bfa), #ec4899)", transition: "width .35s ease" }} />
      </div>
      <ul style={{ listStyle: "none", margin: "1rem 0 0", padding: 0, display: "grid", gap: "0.55rem" }}>
        {stages.map((st, i) => {
          const done = i < shown;
          const active = i === shown;
          const skipped = done && (st.status === "skipped" || st.status === "failed");
          return (
            <li key={st.id} data-step-id={st.id} data-step-done={done} style={{ display: "flex", alignItems: "center", gap: "0.6rem", fontSize: "0.82rem", color: done || active ? "var(--text-primary)" : "var(--text-muted)" }}>
              <span aria-hidden style={{ flex: "none", width: 18, height: 18, borderRadius: 99, display: "grid", placeItems: "center", fontSize: 11, fontWeight: 800, background: done ? (skipped ? "#64748b" : "var(--accent, #a78bfa)") : "transparent", border: done ? "none" : "1px solid var(--border, #2a2a3d)", color: "#0b0b14" }}>
                {done ? (skipped ? "–" : "✓") : active ? "•" : ""}
              </span>
              <span>{st.label}</span>
              {done && st.detail ? <small style={{ marginLeft: "auto", color: "var(--text-muted)", maxWidth: 240, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={st.detail}>{st.detail}</small> : null}
            </li>
          );
        })}
      </ul>
    </>
  );
}
