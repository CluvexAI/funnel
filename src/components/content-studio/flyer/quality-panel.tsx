// The quality report: score, grade, the seven categories, rejections, suggestions, and what was fixed automatically.

"use client";

import { CATEGORY_LABEL, CATEGORY_MAX, CTR_NOTE, QUALITY_CATEGORIES, type FlyerQuality } from "@/lib/content-studio/flyer/types";

const DECISION: Record<FlyerQuality["decision"], string> = { approve: "Approved", approve_with_suggestions: "Approved, with suggestions", improve: "Needs improving", regenerate: "Make it again", rejected: "Rejected: fix the problems below" };
const TONE: Record<FlyerQuality["grade"], string> = { excellent: "#16a34a", good: "#65a30d", average: "#d97706", poor: "#dc2626" };

export function QualityPanel({ q, checking, onCheck }: { q?: FlyerQuality; checking: boolean; onCheck: () => void }) {
  if (!q) return (
    <div className="card" style={{ padding: 12 }}>
      <div style={{ fontSize: 13, marginBottom: 8 }}>This design has not been checked yet.</div>
      <button className="btn-secondary" onClick={onCheck} disabled={checking}>{checking ? "Checking…" : "Check quality"}</button>
    </div>
  );
  return (
    <div className="card" style={{ padding: 12, display: "grid", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ fontSize: 30, fontWeight: 700, color: TONE[q.grade] }}>{Math.round(q.total)}<span style={{ fontSize: 13, opacity: 0.6 }}>/100</span></div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600, textTransform: "capitalize" }}>{q.grade}</div>
          <div style={{ fontSize: 12, opacity: 0.8 }}>{DECISION[q.decision]}</div>
        </div>
        <button className="btn-ghost" onClick={onCheck} disabled={checking}>{checking ? "Checking…" : "Check again"}</button>
      </div>
      {q.history.length > 1 && <div style={{ fontSize: 12, opacity: 0.7 }}>Earlier scores: {q.history.map((n) => Math.round(n)).join(" → ")}</div>}
      {q.rejections.length > 0 && (
        <div style={{ border: "1px solid #dc2626", borderRadius: 8, padding: 8, fontSize: 12 }}>
          {q.rejections.map((r) => <div key={r.id + r.detail}><b>{r.label}.</b> {r.detail}</div>)}
        </div>
      )}
      <div style={{ display: "grid", gap: 6 }}>
        {QUALITY_CATEGORIES.map((c) => {
          const s = q.categories[c];
          return (
            <div key={c} style={{ fontSize: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}><span>{CATEGORY_LABEL[c]}</span><span>{Math.round(s.score * 10) / 10}/{CATEGORY_MAX[c]}</span></div>
              <div style={{ height: 6, borderRadius: 3, background: "var(--bg-panel, #eee)", overflow: "hidden" }}><div style={{ height: "100%", width: `${Math.min(100, (s.score / s.max) * 100)}%`, background: "var(--accent, #6366f1)" }} /></div>
            </div>
          );
        })}
      </div>
      {q.suggestions.length > 0 && <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12 }}>{q.suggestions.slice(0, 5).map((s) => <li key={s}>{s}</li>)}</ul>}
      {q.autoFixes.length > 0 && <div style={{ fontSize: 12, opacity: 0.8 }}>Fixed automatically: {q.autoFixes.join("; ")}.</div>}
      <div style={{ fontSize: 11, opacity: 0.65 }}>{q.reviewedBy === "model" ? "Marketing reviewed by an AI model." : "Marketing estimated by built-in rules."} {q.measured ? "" : "Pixel checks were not available. "}{CTR_NOTE}</div>
    </div>
  );
}
