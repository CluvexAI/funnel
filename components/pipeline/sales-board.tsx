"use client";

// The Sales Pipeline board: New Leads → Report Sent → Meeting Booked → Not Interested → Won / Lost. It fills itself (an audit report makes a
// lead; sending the report moves it), and the reseller drags cards across stages or removes them. Stage moves go through useMoveAction, so
// a stage that needs a reason, a date or an amount asks for it, exactly like the CRM board. Removing uses the same deleteLead as the CRM.

import Link from "next/link";
import { useMemo, useState } from "react";
import { useMoveAction } from "./move-dialog";
import { deleteLead, leadsOf, useCrm } from "./store";
import { confirmDialog, fmtMoney, toast } from "./ui";
import type { CrmLead, Lane, Pipeline } from "./types";

const DAY = 86_400_000;
const LANE_ICON: Record<string, string> = { "new leads": "🔍", "report sent": "📤", "meeting booked": "🤝", "not interested": "❌", won: "🏆", lost: "👎" };
const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;
const matches = (l: CrmLead, q: string): boolean => {
  const t = q.trim().toLowerCase();
  if (!t) return true;
  const digits = t.replace(/\D/g, "");
  return l.name.toLowerCase().includes(t) || l.email.toLowerCase().includes(t) || l.phone.toLowerCase().includes(t) || (digits.length >= 3 && l.phone.replace(/\D/g, "").includes(digits));
};

export function SalesBoard({ pipeline, now, banner }: { pipeline: Pipeline; now: number | null; banner?: React.ReactNode }) {
  const db = useCrm();
  const { move, dialog } = useMoveAction();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dragId, setDragId] = useState<string | null>(null);
  const [overLane, setOverLane] = useState<string | null>(null);
  const [bulkTo, setBulkTo] = useState("");

  const lanes = useMemo(() => db.lanes.filter((l) => l.pipelineId === pipeline.id).sort((a, b) => a.sortOrder - b.sortOrder), [db.lanes, pipeline.id]);
  const all = useMemo(() => leadsOf(db, pipeline.id), [db, pipeline.id]);
  const shown = useMemo(() => all.filter((l) => matches(l, query)), [all, query]);
  const byLane = useMemo(() => {
    const m = new Map<string, CrmLead[]>(lanes.map((l) => [l.id, []]));
    for (const l of shown) m.get(l.laneId)?.push(l);
    for (const arr of m.values()) arr.sort((a, b) => a.position - b.position);
    return m;
  }, [shown, lanes]);

  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleLane = (lane: Lane) => {
    const ids = (byLane.get(lane.id) ?? []).map((l) => l.id);
    const allOn = ids.length > 0 && ids.every((id) => selected.has(id));
    setSelected((s) => { const n = new Set(s); for (const id of ids) { if (allOn) n.delete(id); else n.add(id); } return n; });
  };

  const drop = (laneId: string) => {
    const id = dragId;
    setDragId(null);
    setOverLane(null);
    if (id) move({ leadIds: [id], toLaneId: laneId });
  };

  const removeOne = async (l: CrmLead) => {
    if (!(await confirmDialog(`Remove ${l.name} from your pipeline? Their notes and history go with them.`, { title: "Remove lead", confirmLabel: "Remove" }))) return;
    deleteLead(l.id);
    setSelected((s) => { const n = new Set(s); n.delete(l.id); return n; });
    toast(`${l.name} removed.`, "success");
  };
  const removeSelected = async () => {
    const ids = [...selected];
    if (!(await confirmDialog(`Remove ${ids.length} lead${ids.length === 1 ? "" : "s"} from your pipeline? This can't be undone.`, { title: "Remove leads", confirmLabel: "Remove" }))) return;
    for (const id of ids) deleteLead(id);
    setSelected(new Set());
    toast(`${ids.length} lead${ids.length === 1 ? "" : "s"} removed.`, "success");
  };
  const moveSelected = () => {
    if (!bulkTo) return;
    move({ leadIds: [...selected], toLaneId: bulkTo });
    setSelected(new Set());
    setBulkTo("");
  };

  return (
    <>
      <div style={{ display: "flex", gap: "0.6rem", alignItems: "center", flexWrap: "wrap", marginBottom: "0.9rem" }}>
        <label style={{ position: "relative", display: "block", width: "100%", maxWidth: 360 }}>
          <span aria-hidden="true" style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)", fontSize: "0.85rem", pointerEvents: "none" }}>🔍</span>
          <input className="input" style={{ width: "100%", paddingLeft: "2.2rem", borderRadius: 14 }} type="search" placeholder="Search by name, email or phone..." aria-label="Search leads" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        {query ? <span style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>{shown.length} of {all.length}</span> : null}
        {selected.size > 0 ? (
          <div style={{ display: "flex", gap: "0.45rem", alignItems: "center", flexWrap: "wrap", marginLeft: "auto" }} role="toolbar" aria-label="Selected leads">
            <b style={{ fontSize: "0.78rem" }}>{selected.size} selected</b>
            <select className="input" style={{ width: "auto", fontSize: "0.76rem" }} value={bulkTo} onChange={(e) => setBulkTo(e.target.value)} aria-label="Move selected to">
              <option value="">Move to…</option>
              {lanes.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <button className="btn-secondary" style={{ fontSize: "0.76rem" }} disabled={!bulkTo} onClick={moveSelected}>Move</button>
            <button className="btn-secondary" style={{ fontSize: "0.76rem", color: "var(--red-400)" }} onClick={() => void removeSelected()}>Remove</button>
            <button className="btn-ghost" style={{ fontSize: "0.76rem" }} onClick={() => setSelected(new Set())}>Clear</button>
          </div>
        ) : null}
      </div>

      {banner}

      <div style={{ display: "flex", gap: "0.9rem", overflowX: "auto", paddingBottom: "0.75rem", alignItems: "flex-start" }}>
        {lanes.map((lane) => {
          const inLane = byLane.get(lane.id) ?? [];
          const laneAll = inLane.length > 0 && inLane.every((l) => selected.has(l.id));
          const over = overLane === lane.id && dragId !== null;
          return (
            <section
              key={lane.id}
              aria-label={`${lane.name} stage`}
              data-lane-name={lane.name}
              onDragOver={(e) => { e.preventDefault(); if (overLane !== lane.id) setOverLane(lane.id); }}
              onDragLeave={() => setOverLane((o) => (o === lane.id ? null : o))}
              onDrop={(e) => { e.preventDefault(); drop(lane.id); }}
              style={{ flex: "0 0 290px", minWidth: 290, background: tint(lane.color, 7), border: `1px solid ${over ? lane.color : tint(lane.color, 38)}`, borderRadius: 18, boxShadow: over ? `0 0 0 1px ${lane.color}` : "none", display: "flex", flexDirection: "column", minHeight: 330, maxHeight: "calc(100vh - 300px)" }}
            >
              <header style={{ padding: "0.8rem 0.85rem 0.6rem", borderBottom: `1px solid ${tint(lane.color, 22)}` }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <input type="checkbox" aria-label={`Select all in ${lane.name}`} checked={laneAll} disabled={inLane.length === 0} onChange={() => toggleLane(lane)} />
                  <span aria-hidden="true" style={{ fontSize: "0.95rem" }}>{LANE_ICON[lane.name.trim().toLowerCase()] ?? "•"}</span>
                  <b style={{ fontSize: "0.88rem", flex: 1 }}>{lane.name}</b>
                  <span style={{ fontSize: "0.7rem", fontWeight: 700, minWidth: 26, textAlign: "center", padding: "0.12rem 0.5rem", borderRadius: 99, background: tint(lane.color, 22), color: lane.color }}>{inLane.length}</span>
                </div>
                {lane.hint ? <p style={{ margin: "0.45rem 0 0", fontSize: "0.7rem", color: lane.color, lineHeight: 1.45 }}><span aria-hidden="true">💡 </span>{lane.hint}</p> : null}
              </header>
              <div style={{ padding: "0.6rem", display: "flex", flexDirection: "column", gap: "0.5rem", overflowY: "auto", minHeight: 90 }}>
                {inLane.length === 0 ? (
                  <div style={{ padding: "2.2rem 0.5rem", textAlign: "center", fontSize: "0.78rem", color: "var(--text-muted)" }}>Drop here</div>
                ) : inLane.map((l) => (
                  <article
                    key={l.id}
                    draggable
                    onDragStart={(e) => { setDragId(l.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", l.id); }}
                    onDragEnd={() => { setDragId(null); setOverLane(null); }}
                    style={{ border: `1px solid ${selected.has(l.id) ? "var(--accent)" : "var(--border)"}`, borderRadius: "var(--radius-md)", padding: "0.55rem 0.65rem", background: "var(--bg-elevated)", cursor: "grab", opacity: dragId === l.id ? 0.5 : 1 }}
                  >
                    <div style={{ display: "flex", gap: "0.45rem", alignItems: "flex-start" }}>
                      <input type="checkbox" aria-label={`Select ${l.name}`} checked={selected.has(l.id)} onChange={() => toggle(l.id)} style={{ marginTop: 3 }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: "0.8rem", overflowWrap: "anywhere" }}>{l.name}</div>
                        <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", overflowWrap: "anywhere" }}>{[l.phone, l.email].filter(Boolean).join(" · ") || "No contact details yet"}</div>
                      </div>
                      <button type="button" className="btn-ghost" style={{ fontSize: "0.8rem", padding: "0 0.3rem", lineHeight: 1.2 }} aria-label={`Remove ${l.name}`} title="Remove" onClick={() => void removeOne(l)}>×</button>
                    </div>
                    <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap", alignItems: "center", marginTop: 6 }}>
                      {l.auditScore != null ? <span className={`badge ${l.auditScore >= 65 ? "badge-success" : l.auditScore >= 40 ? "badge-warning" : "badge-danger"}`} style={{ fontSize: "0.62rem" }} title="Audit score">Score {l.auditScore}</span> : null}
                      {l.portalId ? <Link href="/client-portals" className="badge badge-success" style={{ fontSize: "0.62rem", textDecoration: "none" }} title="A client portal was created for this lead">Client portal</Link> : null}
                      {l.auditId ? <Link href={`/ai-audit/${l.auditId}`} className="btn-ghost" style={{ fontSize: "0.66rem", padding: "0.15rem 0.4rem", textDecoration: "none" }}>View report</Link> : null}
                      {l.sourceMeta?.url ? <a href={l.sourceMeta.url} target="_blank" rel="noopener noreferrer" className="btn-ghost" style={{ fontSize: "0.66rem", padding: "0.15rem 0.4rem", textDecoration: "none" }}>Maps</a> : null}
                      <Link href={`/pipeline/${pipeline.id}?lead=${l.id}`} className="btn-ghost" style={{ fontSize: "0.66rem", padding: "0.15rem 0.4rem", textDecoration: "none" }}>Open</Link>
                    </div>
                    <div style={{ fontSize: "0.66rem", color: "var(--text-muted)", marginTop: 5 }}>
                      {l.origin === "lead_finder" ? "Lead Finder" : l.origin === "ai_audit" ? "AI Audit" : (l.sourceMeta?.pageTitle ?? "Manual")}
                      {now ? ` · ${Math.max(0, Math.floor((now - l.createdAt) / DAY))}d old` : ""}
                      {l.wonAmount ? ` · ${fmtMoney(l.wonAmount)}` : ""}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          );
        })}
      </div>
      {dialog}
    </>
  );
}
