"use client";

// "Export prospect list": choose the columns, then download a CSV with one row per recipient reached in the report you are looking at (its tab,
// campaign, account and dates). The prospect's name, email and LinkedIn link are always included. Your choice of columns is remembered here.

import { useEffect, useState } from "react";
import { ALL_COLUMN_KEYS, CAMPAIGN_COLUMNS, LOCKED_KEYS, RECIPIENT_COLUMNS, type ReportColumn } from "@/lib/outreach/report-columns";
import { hint, post, row } from "./api";

const overlay: React.CSSProperties = { position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", zIndex: 120, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 };
const sheet: React.CSSProperties = { background: "var(--bg-panel, #fff)", color: "var(--text-primary)", border: "1px solid var(--border)", borderRadius: 14, width: "min(680px, 100%)", maxHeight: "94vh", overflowY: "auto", boxShadow: "0 20px 60px rgba(0,0,0,.45)", padding: 22 };
const KEY = "outreach.report-columns";

export interface ExportScope { tab: "email" | "linkedin" | "general"; campaignId: string; senderId: string; liAccountId: string; from: number; to: number }

function Section({ title, icon, columns, picked, toggle }: { title: string; icon: string; columns: ReportColumn[]; picked: Set<string>; toggle: (k: string) => void }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ ...row, gap: 10, marginBottom: 10, flexWrap: "nowrap" }}><span aria-hidden style={{ color: "var(--text-muted)" }}>{icon}</span><span style={{ fontSize: "0.82rem", fontWeight: 600, color: "var(--text-secondary, var(--text-muted))", whiteSpace: "nowrap" }}>{title}</span><span style={{ flex: 1, borderTop: "1px solid var(--border)" }} /></div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: "12px 14px" }}>
        {columns.map((c) => (
          <label key={c.key} style={{ display: "flex", alignItems: "center", gap: 9, fontSize: "0.88rem", cursor: c.locked ? "default" : "pointer", opacity: c.locked ? 0.55 : 1 }} title={c.locked ? "Always included" : undefined}>
            <input type="checkbox" checked={picked.has(c.key)} disabled={c.locked} onChange={() => toggle(c.key)} style={{ width: 16, height: 16 }} /> {c.label}
          </label>
        ))}
      </div>
    </div>
  );
}

export function ExportDialog({ scope, onSummary, onClose }: { scope: ExportScope; onSummary: () => void; onClose: () => void }) {
  const [picked, setPicked] = useState<Set<string>>(new Set(ALL_COLUMN_KEYS));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  // Last time's columns, read after mount so the first render matches the server's.
  useEffect(() => {
    try { const v = JSON.parse(localStorage.getItem(KEY) ?? "null"); if (Array.isArray(v)) setPicked(new Set([...LOCKED_KEYS, ...v.filter((k: unknown): k is string => typeof k === "string" && ALL_COLUMN_KEYS.includes(k))])); } catch { /* all columns */ }
  }, []);

  const all = ALL_COLUMN_KEYS.every((k) => picked.has(k));
  const toggle = (k: string) => setPicked((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  async function run() {
    setBusy(true); setErr(""); setMsg("");
    const columns = ALL_COLUMN_KEYS.filter((k) => picked.has(k));
    try { localStorage.setItem(KEY, JSON.stringify(columns)); } catch { /* not remembered */ }
    const r = await post({ action: "reportExport", ...scope, columns });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    const url = URL.createObjectURL(new Blob([String(r.data.csv)], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = `outreach-prospects-${scope.tab}.csv`; a.click(); URL.revokeObjectURL(url);
    const n = Number(r.data.rows) || 0;
    setMsg(n ? `Exported ${n.toLocaleString()} prospect${n === 1 ? "" : "s"}.` : "Nobody was reached in this report, so the file has only the column names.");
  }

  return (
    <div style={overlay} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label="Export prospect list" style={sheet}>
        <div style={{ ...row, justifyContent: "space-between", flexWrap: "nowrap" }}>
          <h2 style={{ margin: 0, fontSize: "1.35rem", fontWeight: 500 }}>Export prospect list</h2>
          <button className="btn btn-ghost" aria-label="Close" onClick={onClose} style={{ fontSize: "1.2rem", padding: "0 8px" }}>×</button>
        </div>
        <div style={{ ...row, justifyContent: "space-between", margin: "10px 0 8px" }}>
          <span style={{ fontSize: "0.88rem" }}>Select columns</span>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.88rem", cursor: "pointer" }}><input type="checkbox" checked={all} onChange={(e) => setPicked(e.target.checked ? new Set(ALL_COLUMN_KEYS) : new Set(LOCKED_KEYS))} style={{ width: 16, height: 16 }} /> Select all</label>
        </div>
        <div style={{ background: "var(--bg-hover, rgba(127,127,127,.07))", borderRadius: 12, padding: 16 }}>
          <Section title="Campaign metrics" icon="📊" columns={CAMPAIGN_COLUMNS} picked={picked} toggle={toggle} />
          <Section title="Recipient's info" icon="👤" columns={RECIPIENT_COLUMNS} picked={picked} toggle={toggle} />
        </div>
        <p style={hint}>One row for each recipient (a prospect in a campaign) reached in the {scope.tab === "general" ? "General" : scope.tab === "email" ? "Email" : "LinkedIn"} report: its campaign, account and dates. Auto-replies and InMail are not tracked, so those columns stay empty or 0.</p>
        {err ? <p role="alert" style={{ ...hint, color: "#EF4444" }}>{err}</p> : null}
        {msg ? <p role="status" style={{ ...hint, color: "var(--text-primary)" }}>{msg}</p> : null}
        <div style={{ ...row, justifyContent: "space-between", marginTop: 12 }}>
          <button className="btn btn-ghost" onClick={() => { onSummary(); onClose(); }} style={{ color: "var(--accent)", padding: 0 }}>Download the summary numbers instead</button>
          <span style={row}>
            <button className="btn btn-secondary" onClick={onClose} style={{ minWidth: 100 }}>Cancel</button>
            <button className="btn btn-primary" disabled={busy} onClick={run} style={{ minWidth: 110 }}>{busy ? "Exporting…" : "Export"}</button>
          </span>
        </div>
      </div>
    </div>
  );
}
