"use client";

import { useState } from "react";
import Link from "next/link";
import { fmtMoney } from "@/components/pipeline/ui";
import { usePipelineLeads, usePipelines, useLanes } from "@/components/pipeline/store";
import { useNow } from "@/components/reselling/store";

const KIND_BADGE: Record<string, string> = { won: "badge-success", lost: "badge-danger", parked: "badge-neutral", scheduled: "badge-accent", open: "badge-neutral" };
const DAY = 86_400_000;

export default function SalesPipelinePage() {
  // Cache Components forbids reading the clock during render; useNow() supplies it after mount.
  const now = useNow();
  const pipelines = usePipelines();
  const allLeads = usePipelineLeads();
  const [chosen, setChosen] = useState("");
  const pipelineId = chosen && pipelines.some((p) => p.id === chosen) ? chosen : pipelines[0]?.id ?? "";
  const lanes = useLanes(pipelineId);
  const leads = allLeads.filter((l) => l.pipelineId === pipelineId);

  const won = leads.filter((l) => lanes.find((x) => x.id === l.laneId)?.stageKind === "won");
  const lost = leads.filter((l) => lanes.find((x) => x.id === l.laneId)?.stageKind === "lost");
  const open = leads.length - won.length - lost.length;
  const closed = won.length + lost.length;
  const winRate = closed ? Math.round((won.length / closed) * 100) : null;
  const wonValue = won.reduce((s, l) => s + (l.wonAmount ?? 0), 0);

  const stats = [
    { label: "Leads", value: String(leads.length) },
    { label: "Open", value: String(open) },
    { label: "Won", value: String(won.length) },
    { label: "Win rate", value: winRate == null ? "—" : `${winRate}%` },
    { label: "Won value", value: fmtMoney(wonValue) },
  ];

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "1rem", flexWrap: "wrap", marginBottom: "1.5rem" }} className="animate-fade-up">
        <div>
          <h1 className="page-title">Sales Pipeline</h1>
          <p className="page-subtitle">Where every lead stands, and who is ready to close.</p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
          {pipelines.length > 1 ? (
            <select className="input" style={{ width: "auto", fontSize: "0.8rem" }} value={pipelineId} onChange={(e) => setChosen(e.target.value)} aria-label="Pipeline">
              {pipelines.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          ) : null}
          <Link href="/pipeline" className="btn-secondary" style={{ fontSize: "0.8rem", textDecoration: "none" }}>Open board</Link>
          <Link href="/lead-finder" className="btn-primary" style={{ fontSize: "0.8rem", textDecoration: "none" }}>+ Find leads</Link>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: "0.75rem", marginBottom: "1.5rem" }}>
        {stats.map((s) => (
          <div key={s.label} className="metric-card"><div className="metric-value" style={{ fontSize: "1.4rem" }}>{s.value}</div><div className="metric-label">{s.label}</div></div>
        ))}
      </div>

      {leads.length === 0 ? (
        <div className="card" style={{ textAlign: "center", padding: "2.5rem" }}>
          <h2 style={{ fontSize: "1rem", fontWeight: 700 }}>No leads in this pipeline yet</h2>
          <p style={{ fontSize: "0.82rem", color: "var(--text-muted)", margin: "0.4rem 0 1rem" }}>Find local businesses with Lead Finder, or capture leads from your pages.</p>
          <Link href="/lead-finder" className="btn-primary" style={{ fontSize: "0.82rem", textDecoration: "none" }}>Open Lead Finder</Link>
        </div>
      ) : (
        <div style={{ display: "flex", gap: "0.9rem", overflowX: "auto", paddingBottom: "0.5rem", alignItems: "flex-start" }}>
          {lanes.map((lane) => {
            const inLane = leads.filter((l) => l.laneId === lane.id).sort((a, b) => a.position - b.position);
            return (
              <section key={lane.id} className="card" style={{ minWidth: 250, maxWidth: 280, flex: "0 0 auto", padding: "0.85rem" }} aria-label={`${lane.name} stage`}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.6rem" }}>
                  <span style={{ width: 8, height: 8, borderRadius: 99, background: lane.color }} />
                  <b style={{ fontSize: "0.82rem", flex: 1 }}>{lane.name}</b>
                  <span className={`badge ${KIND_BADGE[lane.stageKind] ?? "badge-neutral"}`} style={{ fontSize: "0.62rem" }}>{inLane.length}</span>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                  {inLane.length === 0 ? <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Empty</div> : inLane.map((l) => (
                    <div key={l.id} style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.5rem 0.65rem" }}>
                      <div style={{ fontWeight: 600, fontSize: "0.8rem" }}>{l.name}</div>
                      <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>
                        {[l.phone, l.email].filter(Boolean).join(" · ") || "No contact details"}
                      </div>
                      <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginTop: 2 }}>
                        {l.sourceMeta?.pageTitle ?? "Manual"}{now ? ` · ${Math.max(0, Math.floor((now - l.createdAt) / DAY))}d old` : ""}
                        {l.wonAmount ? ` · ${fmtMoney(l.wonAmount)}` : ""}
                      </div>
                      {lane.stageKind !== "won" && lane.stageKind !== "lost" ? (
                        <div style={{ display: "flex", gap: "0.35rem", marginTop: 6 }}>
                          <Link href={`/ai-audit?name=${encodeURIComponent(l.name)}&phone=${encodeURIComponent(l.phone)}&leadId=${l.id}`} className="btn-ghost" style={{ fontSize: "0.66rem", padding: "0.2rem 0.45rem", textDecoration: "none" }}>Audit</Link>
                          <Link href={`/record-sale?lead=${l.id}`} className="btn-secondary" style={{ fontSize: "0.66rem", padding: "0.2rem 0.45rem", textDecoration: "none" }}>Record sale</Link>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
