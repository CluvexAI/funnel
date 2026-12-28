// AI Audit: how far each audit that is running has got, next to the live browser that shows the Google profile being audited.

import Link from "next/link";
import { useSmoothPercent } from "./use-smooth-percent";

export interface RunningAudit { id: string; business: { name: string }; status?: string; percent?: number; stage?: string }

function Row({ r }: { r: RunningAudit }) {
  const pct = Math.max(2, useSmoothPercent(r.percent));
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "0.75rem", fontSize: "0.82rem" }}>
        <span style={{ minWidth: 0 }}><b>{r.business.name}</b> <span style={{ color: "var(--text-secondary)" }}>· {r.stage || "Starting"}</span></span>
        <span style={{ display: "flex", gap: "0.75rem", alignItems: "baseline", flex: "none" }}>
          <b style={{ fontVariantNumeric: "tabular-nums" }}>{pct}%</b>
          <Link href={`/ai-audit/${r.id}`} style={{ fontSize: "0.74rem", color: "var(--accent)" }}>Open</Link>
        </span>
      </div>
      <div style={{ background: "var(--bg-hover)", borderRadius: 99, height: 8, marginTop: "0.35rem" }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Audit of ${r.business.name}`}>
        <div style={{ width: `${pct}%`, height: 8, borderRadius: 99, background: "var(--accent)", transition: "width 1s linear" }} />
      </div>
    </div>
  );
}

export function AuditProgress({ rows }: { rows: RunningAudit[] | null }) {
  const running = (rows ?? []).filter((r) => r.status === "analysing");
  if (running.length === 0) return null;
  return (
    <div className="card animate-fade-up" style={{ marginBottom: "1rem", display: "grid", gap: "0.85rem" }} role="status" aria-live="polite">
      <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: 0 }}>{running.length === 1 ? "Audit in progress" : `${running.length} audits in progress`}</h3>
      {running.map((r) => <Row key={r.id} r={r} />)}
    </div>
  );
}
