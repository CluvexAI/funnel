"use client";

// Connection requests: every request the extension sent for a campaign (the AI Employee's connect step), with the LinkedIn account, the note,
// and what LinkedIn did with it. Waiting ones are today's to-dos that the extension has not reached yet.

import { useEffect, useState } from "react";
import { hint, post, row } from "./api";

interface Req { id: string; at: number; name: string; title: string; company: string; url: string; account: string; campaign: string; note: string; status: "sent" | "pending" | "already" | "skipped" | "waiting" }
interface Data { rows: Req[]; stats: { today: number; week: number; total: number; waiting: number; accepted: number } }

const STATUS: Record<Req["status"], [string, string, string]> = {
  sent: ["Sent", "#22C55E", "LinkedIn took the request."],
  pending: ["Pending", "#EAB308", "A request to this person was already waiting."],
  already: ["Connected", "#7C3AED", "Already connected, or the person accepted."],
  skipped: ["Skipped", "#94A3B8", "The extension could not send it (no Connect button, or the profile was not available)."],
  waiting: ["Waiting", "#3B82F6", "A to-do for the extension: it sends it when you press Start on its run page."],
};

export function LiRequests({ goSearch }: { goSearch: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [filter, setFilter] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => {
    const load = async () => { const r = await post({ action: "liRequests" }); if (r.ok) setData(r.data as unknown as Data); else setErr(r.error); };
    void load();
    const t = setInterval(() => void load(), 15_000);
    return () => clearInterval(t);
  }, []);
  const rows = (data?.rows ?? []).filter((r) => !filter || r.status === filter);
  const card = (label: string, n: number | string) => <div className="card" style={{ flex: 1, minWidth: 130, padding: 12 }}><div style={{ fontSize: "1.5rem", fontWeight: 800 }}>{n}</div><div style={hint}>{label}</div></div>;

  return (
    <div>
      <h2 style={{ margin: "0 0 2px", fontSize: "1.4rem" }}>Connection requests</h2>
      <p style={{ ...hint, marginTop: 0 }}>The connection requests your AI Employee sent from your LinkedIn accounts, and what LinkedIn did with each.</p>
      {err ? <p style={hint}>{err}</p> : null}
      <div style={{ ...row, marginBottom: 12, alignItems: "stretch" }}>
        {card("Sent today", data?.stats.today ?? "–")}
        {card("Last 7 days", data?.stats.week ?? "–")}
        {card("All time", data?.stats.total ?? "–")}
        {card("Waiting to be sent", data?.stats.waiting ?? "–")}
        {card("Already connected", data?.stats.accepted ?? "–")}
      </div>
      <div style={{ ...row, marginBottom: 8 }}>
        <select className="input" aria-label="Status" value={filter} onChange={(e) => setFilter(e.target.value)}><option value="">All statuses</option>{(Object.keys(STATUS) as Req["status"][]).map((k) => <option key={k} value={k}>{STATUS[k][0]}</option>)}</select>
        <span style={hint}>Requests are sent by the extension, slowly, from your own signed-in LinkedIn, within your daily number.</span>
      </div>
      <div className="card" style={{ padding: 0, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
          <thead><tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)" }}>{["Person", "LinkedIn account", "Campaign", "Note", "Status", "Date"].map((h, i) => <th key={h} style={{ padding: i ? "10px 8px" : "10px 12px", fontSize: "0.72rem", letterSpacing: ".05em", color: "var(--text-muted)" }}>{h.toUpperCase()}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} style={{ borderBottom: "1px solid var(--border)", verticalAlign: "top" }}>
                <td style={{ padding: "10px 12px" }}>{r.url ? <a href={r.url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)", fontWeight: 600 }}>{r.name}</a> : r.name}<div style={hint}>{[r.title, r.company].filter(Boolean).join(" • ")}</div></td>
                <td>{r.account || "—"}</td>
                <td>{r.campaign || "—"}</td>
                <td style={{ maxWidth: 240, overflowWrap: "anywhere" }}>{r.note || <span style={hint}>No note</span>}</td>
                <td><span title={STATUS[r.status][2]} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span aria-hidden style={{ width: 9, height: 9, borderRadius: 9, background: STATUS[r.status][1] }} />{STATUS[r.status][0]}</span></td>
                <td style={{ whiteSpace: "nowrap", color: "var(--text-muted)" }}>{new Date(r.at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
              </tr>
            ))}
            {data && !rows.length ? <tr><td colSpan={6} style={{ padding: 24, textAlign: "center", color: "var(--text-muted)" }}>No connection requests yet. Give the AI Employee a goal in <button className="btn btn-ghost" style={{ padding: 0, color: "var(--accent)" }} onClick={goSearch}>LinkedIn Search</button>, then use LinkedIn accounts, Automate connection requests.</td></tr> : null}
            {!data ? <tr><td colSpan={6} style={{ padding: 16, color: "var(--text-muted)" }}>Loading…</td></tr> : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
