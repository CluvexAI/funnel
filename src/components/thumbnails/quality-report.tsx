"use client";

import { CATEGORY_LABEL, CTR_NOTE, GRADE_LABEL, QUALITY_CATEGORIES, type ThumbnailVariant } from "@/lib/thumbnails/types";

const gradeColour = { excellent: "#22C55E", good: "#84CC16", average: "#EAB308", poor: "#EF4444" } as const;
const DECISION = { approve: "Approved", improve: "Improve before publishing", regenerate: "Regenerate" } as const;

/** The Quality Assurance Engine's report for one variant: the 100-point score, the six categories, what is wrong and what to do about it. */
export function QualityReportPanel({ v, busy, onCheck }: { v: ThumbnailVariant; busy: boolean; onCheck: () => void }) {
  const q = v.quality;
  if (!q) {
    return (
      <div style={{ display: "grid", gap: 6, fontSize: "0.78rem", color: "var(--text-secondary)" }}>
        <span>The full quality check has not been run on this design{v.score.total ? ` (quick score ${v.score.total}/100)` : ""}.</span>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onCheck}>{busy ? "Checking…" : "Check quality"}</button>
      </div>
    );
  }
  const shown = q.defects.slice(0, 4);
  return (
    <div style={{ display: "grid", gap: 8, fontSize: "0.78rem" }}>
      <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
        <strong style={{ fontSize: "1.1rem", color: gradeColour[q.grade] }}>{q.total}/100</strong>
        <span>{GRADE_LABEL[q.grade]}</span>
        <span className="tg-chip">{DECISION[q.decision]}</span>
      </div>
      <div style={{ display: "grid", gap: 4 }}>
        {QUALITY_CATEGORIES.map((c) => {
          const { score, max } = q.categories[c];
          return (
            <div key={c} style={{ display: "grid", gridTemplateColumns: "9.5rem 1fr 3rem", gap: 6, alignItems: "center" }}>
              <span>{CATEGORY_LABEL[c]}</span>
              <span style={{ height: 6, background: "var(--bg-elevated)", borderRadius: 999, overflow: "hidden" }}><span style={{ display: "block", height: "100%", width: `${(score / max) * 100}%`, background: gradeColour[score / max >= 0.9 ? "excellent" : score / max >= 0.8 ? "good" : score / max >= 0.7 ? "average" : "poor"] }} /></span>
              <span style={{ textAlign: "right" }}>{score}/{max}</span>
            </div>
          );
        })}
      </div>
      {q.autoFixes.length ? <p style={{ margin: 0, color: "var(--text-secondary)" }}>Fixed automatically: {q.autoFixes.join(" ")}</p> : null}
      {shown.length ? (
        <div>
          <strong>To improve</strong>
          <ul style={{ margin: "0.2rem 0 0", paddingLeft: "1.1rem", color: "var(--text-secondary)" }}>
            {shown.map((d) => <li key={d.id}><span style={{ color: d.severity === "critical" ? "var(--danger, #EF4444)" : undefined }}>{d.label}</span>: {d.tip}</li>)}
          </ul>
        </div>
      ) : <p style={{ margin: 0, color: "var(--text-secondary)" }}>No problems found.</p>}
      {q.history.length ? <p style={{ margin: 0, color: "var(--text-muted)" }}>Earlier checks: {q.history.join(" → ")} → {q.total}</p> : null}
      <p style={{ margin: 0, color: "var(--text-muted)" }}>
        {q.measured ? "Measured on the finished picture." : "The picture could not be rendered, so sharpness, size and phone-size checks were skipped."}{" "}
        Words reviewed by {q.reviewedBy === "model" ? "an AI model" : "the built-in rules"}. {CTR_NOTE}
      </p>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={onCheck}>{busy ? "Checking…" : "Check again"}</button>
    </div>
  );
}
