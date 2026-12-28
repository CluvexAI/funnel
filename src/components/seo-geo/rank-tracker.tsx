// Rank Tracking: the owner logs where the site ranks for a keyword (checked by hand in Google or Search Console) and sees the position move over time.
// Positions are looked up on Google through the ranking data service ("Check positions now", when an account is connected) or typed in by hand. Both go into one log.

"use client";

import { Fragment, useEffect, useState } from "react";
import { useSeoProject, type RankRow, NeedProject } from "./seo-shell";

const lab: React.CSSProperties = { display: "block", fontSize: "0.78rem", fontWeight: 700, marginBottom: 4 };
const posText = (p: number | null) => (p === null ? "100+" : `#${p}`);

function Spark({ row }: { row: RankRow }) {
  const pts = row.history.slice(-12);
  if (pts.length < 2) return <span style={{ color: "var(--text-muted)", fontSize: "0.74rem" }}>1 reading</span>;
  const W = 110, H = 28;
  // A better position is a smaller number, so it is drawn higher up.
  const ys = pts.map((p) => p.position ?? 101);
  const lo = Math.min(...ys), hi = Math.max(...ys), span = Math.max(1, hi - lo);
  const d = pts.map((_, i) => `${i === 0 ? "M" : "L"}${(i / (pts.length - 1)) * W},${2 + ((ys[i] - lo) / span) * (H - 4)}`).join(" ");
  return <svg width={W} height={H} role="img" aria-label={`Position history for ${row.keyword}`}><path d={d} fill="none" stroke="var(--accent, #6366f1)" strokeWidth={2} /></svg>;
}

export function RankTracker() {
  const { active, reload } = useSeoProject();
  const [saved, setSaved] = useState<string[]>([]);
  const [keyword, setKeyword] = useState("");
  const [position, setPosition] = useState("");
  const [date, setDate] = useState("");
  const [page, setPage] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState("");
  const [open, setOpen] = useState("");
  const host = active?.host ?? "";

  // The date defaults to today and the saved keywords are fetched after the first paint, so the server and browser render the same thing first.
  useEffect(() => { setDate(new Date().toISOString().slice(0, 10)); }, []);
  useEffect(() => {
    if (!host) return;
    let live = true;
    fetch(`/api/seo-geo/playbook?host=${encodeURIComponent(host)}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null))
      .then((j: { data?: { keywords?: { term: string }[] } } | null) => { if (live) setSaved((j?.data?.keywords ?? []).map((k) => k.term).filter(Boolean)); }).catch(() => undefined);
    return () => { live = false; };
  }, [host]);

  const rows = active?.rankRows ?? [];
  if (!active) return <NeedProject what="rank tracking" />;

  const add = async () => {
    setBusy(true); setErr("");
    try {
      const r = await fetch(`/api/seo-geo/projects/${active.id}/ranks`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ keyword, position: position.trim() === "" ? null : Number(position), date, page }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) { setErr(j.error ?? "Could not save."); return; }
      setPosition(""); await reload();
    } catch { setErr("Could not reach the server."); } finally { setBusy(false); }
  };
  // Asks Google (through the ranking data service) where the site ranks. The typed keyword is checked, or else every keyword already in the log.
  const check = async () => {
    setChecking(true); setErr(""); setNote("");
    try {
      const r = await fetch(`/api/seo-geo/projects/${active.id}/ranks/check`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ keywords: keyword.trim() ? [keyword.trim()] : undefined }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string; checked?: number; failed?: number };
      if (!r.ok) { setErr(j.error ?? "Could not look up the positions."); return; }
      setNote(`Looked up ${j.checked ?? 0} keyword${j.checked === 1 ? "" : "s"}${j.failed ? `; ${j.failed} could not be checked` : ""}.`); await reload();
    } catch { setErr("Could not reach the server."); } finally { setChecking(false); }
  };
  const remove = async (entry: string) => { await fetch(`/api/seo-geo/projects/${active.id}/ranks?entry=${encodeURIComponent(entry)}`, { method: "DELETE" }).catch(() => null); await reload(); };

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div>
        <h1 className="page-title" style={{ margin: 0 }}>Rank Tracking</h1>
        <p className="page-subtitle" style={{ margin: "2px 0 0" }}>{active.name === active.host ? active.host : `${active.name} · ${active.host}`}. Log where the site shows up on Google for a keyword and watch the position change. Positions are typed in by you: check them in Google or Search Console.</p>
      </div>

      <div className="card" style={{ display: "grid", gap: 10 }}>
        <strong>Log a position</strong>
        <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
          <div><label style={lab} htmlFor="rt-kw">Keyword</label><input id="rt-kw" className="input" list="rt-saved" style={{ width: "100%", boxSizing: "border-box" }} value={keyword} maxLength={120} onChange={(e) => setKeyword(e.target.value)} placeholder="hair salon kolkata" /><datalist id="rt-saved">{saved.map((s) => <option key={s} value={s} />)}</datalist></div>
          <div><label style={lab} htmlFor="rt-pos">Position (1 to 100)</label><input id="rt-pos" className="input" type="number" min={1} max={100} style={{ width: "100%", boxSizing: "border-box" }} value={position} onChange={(e) => setPosition(e.target.value)} placeholder="Empty = not in the top 100" /></div>
          <div><label style={lab} htmlFor="rt-date">Date</label><input id="rt-date" className="input" type="date" style={{ width: "100%", boxSizing: "border-box" }} value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div><label style={lab} htmlFor="rt-page">Page that ranks (optional)</label><input id="rt-page" className="input" style={{ width: "100%", boxSizing: "border-box" }} value={page} maxLength={200} onChange={(e) => setPage(e.target.value)} placeholder="/services/hair-spa" /></div>
        </div>
        {err ? <p role="alert" style={{ margin: 0, color: "var(--danger, #EF4444)", fontSize: "0.82rem" }}>{err}</p> : null}
        <div><button type="button" className="btn btn-primary" disabled={busy || !keyword.trim()} onClick={() => void add()}>{busy ? "Saving…" : "Save position"}</button> <button type="button" className="btn btn-secondary" disabled={checking || busy || (!keyword.trim() && rows.length === 0)} onClick={() => void check()}>{checking ? "Checking…" : "Check positions now"}</button> {note ? <span role="status" style={{ fontSize: "0.8rem", fontWeight: 700 }}>{note} </span> : null}<span style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>One reading per keyword per day: saving again for the same day replaces it.</span></div>
      </div>

      {rows.length === 0 ? <div className="card"><p style={{ margin: 0, color: "var(--text-muted)" }}>No positions logged yet. Add the keywords you want to rank for above.</p></div> : (
        <div className="card" style={{ padding: 0, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.84rem" }}>
            <thead><tr style={{ textAlign: "left", color: "var(--text-muted)", fontSize: "0.72rem", textTransform: "uppercase" }}>{["Keyword", "Position", "Change", "Trend", "Last checked", ""].map((h) => <th key={h} style={{ padding: "0.6rem 0.8rem" }}>{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <Fragment key={r.keyword}>
                  <tr style={{ borderTop: "1px solid var(--border)" }}>
                    <td style={{ padding: "0.6rem 0.8rem", fontWeight: 700 }}>{r.keyword}</td>
                    <td style={{ padding: "0.6rem 0.8rem" }}><strong>{posText(r.latest)}</strong></td>
                    <td style={{ padding: "0.6rem 0.8rem", fontWeight: 700, color: r.change === null ? "var(--text-muted)" : r.change > 0 ? "#22C55E" : r.change < 0 ? "#EF4444" : "var(--text-muted)" }}>{r.change === null ? "–" : r.change === 0 ? "No change" : r.change > 0 ? `▲ ${r.change}` : `▼ ${-r.change}`}</td>
                    <td style={{ padding: "0.6rem 0.8rem" }}><Spark row={r} /></td>
                    <td style={{ padding: "0.6rem 0.8rem", whiteSpace: "nowrap" }}>{r.date}</td>
                    <td style={{ padding: "0.6rem 0.8rem", textAlign: "right" }}><button type="button" className="btn btn-ghost" onClick={() => setOpen(open === r.keyword ? "" : r.keyword)}>{open === r.keyword ? "Hide" : "History"}</button></td>
                  </tr>
                  {open === r.keyword ? (
                    <tr><td colSpan={6} style={{ padding: "0.4rem 0.8rem 0.8rem", background: "var(--bg-elevated, transparent)" }}>
                      {active.ranks.filter((x) => x.keyword === r.keyword).slice().reverse().map((x) => (
                        <div key={x.id} style={{ display: "flex", gap: 12, alignItems: "center", fontSize: "0.82rem", padding: "2px 0" }}>
                          <span style={{ width: 90 }}>{x.date}</span><strong style={{ width: 50 }}>{posText(x.position)}</strong><span style={{ flex: 1, color: "var(--text-secondary)" }}>{x.page}</span>
                          <button type="button" className="btn btn-ghost" aria-label={`Delete the ${x.date} reading`} onClick={() => void remove(x.id)}>Delete</button>
                        </div>
                      ))}
                    </td></tr>
                  ) : null}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
