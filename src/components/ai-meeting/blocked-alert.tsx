"use client";

// The red alert shown when the browser blocks the microphone, the video or the sound. Names the browser's own steps to allow it.

import { allowSteps, blockedTitle, blockedWhy, browserName, type BlockedKind } from "@/lib/ai-meeting/browser";

export function BlockedAlert({ kind, onRetry, onClose }: { kind: BlockedKind; onRetry?: () => void; onClose: () => void }) {
  const b = browserName();
  return (
    <div role="alert" style={{ border: "1px solid #F87171", background: "rgba(248,113,113,.12)", borderRadius: 10, padding: "10px 12px", display: "flex", flexDirection: "column", gap: 6, fontSize: "0.82rem", lineHeight: 1.45 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <b style={{ color: "#F87171", flex: 1 }}>{blockedTitle(kind)}{b === "your browser" ? "" : ` in ${b}`}</b>
        <button type="button" aria-label="Dismiss" className="btn-secondary" style={{ padding: "0 8px", minHeight: 24 }} onClick={onClose}>×</button>
      </div>
      <div>{blockedWhy(kind)}</div>
      <div>{allowSteps(kind, b)}</div>
      {onRetry ? <div><button type="button" className="btn-secondary" onClick={onRetry}>Try again</button></div> : null}
    </div>
  );
}
