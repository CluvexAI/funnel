// Backlinks: how many pages and sites link to the project's website, from the ranking data service. A reading is fetched on request (3 credits) and saved, so the
// change since the last reading is shown. Nothing is fetched when the page opens.

"use client";

import { useCallback, useEffect, useState } from "react";
import { useSeoProject, NeedProject } from "./seo-shell";

interface Snap { date: string; rank: number | null; backlinks: number | null; referringDomains: number | null; brokenBacklinks: number | null; newBacklinks: number | null; lostBacklinks: number | null; spamScore: number | null }

const nf = (n: number | null) => (n === null ? "—" : n.toLocaleString("en-IN"));
const th: React.CSSProperties = { padding: "0.5rem 0.8rem", textAlign: "left", fontWeight: 700 };
const td: React.CSSProperties = { padding: "0.55rem 0.8rem", whiteSpace: "nowrap" };

/** The change since the previous reading. More links is good; more spam or broken links is not. */
function Delta({ now, before, goodWhenUp = true }: { now: number | null; before: number | null | undefined; goodWhenUp?: boolean }) {
  if (now === null || before === null || before === undefined) return null;
  const d = now - before;
  if (d === 0) return <span style={{ color: "var(--text-muted)", fontSize: "0.76rem" }}>no change</span>;
  const good = goodWhenUp ? d > 0 : d < 0;
  return <span style={{ color: good ? "#22C55E" : "#EF4444", fontSize: "0.78rem", fontWeight: 700 }}>{d > 0 ? "▲" : "▼"} {Math.abs(d).toLocaleString("en-IN")}</span>;
}

function Stat({ label, value, delta, hint }: { label: string; value: string; delta?: React.ReactNode; hint?: string }) {
  return (
    <div className="card" style={{ display: "grid", gap: 2, alignContent: "start" }}>
      <div style={{ fontSize: "0.72rem", fontWeight: 700, textTransform: "uppercase", color: "var(--text-muted)" }}>{label}</div>
      <strong style={{ fontSize: "1.7rem", lineHeight: 1.1 }}>{value}</strong>
      <div style={{ minHeight: 18 }}>{delta}</div>
      {hint ? <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{hint}</div> : null}
    </div>
  );
}

export function BacklinksView() {
  const { active, reload } = useSeoProject();
  const [snaps, setSnaps] = useState<Snap[] | null>(null);
  const [configured, setConfigured] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const id = active?.id ?? "";

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const r = await fetch(`/api/seo-geo/projects/${id}/backlinks`, { cache: "no-store" });
      const j = (await r.json().catch(() => ({}))) as { backlinks?: Snap[]; configured?: boolean };
      setSnaps(r.ok ? j.backlinks ?? [] : []); setConfigured(j.configured !== false);
    } catch { setSnaps([]); }
  }, [id]);
  // Loaded after the first paint, so the server and the browser render the same thing first.
  useEffect(() => { setSnaps(null); void load(); }, [load]);

  if (!active) return <NeedProject what="backlinks" />;

  const refresh = async () => {
    setBusy(true); setErr("");
    try {
      const r = await fetch(`/api/seo-geo/projects/${active.id}/backlinks`, { method: "POST" });
      const j = (await r.json().catch(() => ({}))) as { error?: string; backlinks?: Snap[] };
      if (!r.ok) { setErr(j.error ?? "Could not fetch the backlinks."); return; }
      setSnaps(j.backlinks ?? []); await reload();
    } catch { setErr("Could not reach the server."); } finally { setBusy(false); }
  };

  const list = snaps ?? [];
  const last = list[list.length - 1], prev = list.length > 1 ? list[list.length - 2] : undefined;

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div>
        <h1 className="page-title" style={{ margin: 0 }}>Backlinks</h1>
        <p className="page-subtitle" style={{ margin: "2px 0 0" }}>{active.name === active.host ? active.host : `${active.name} · ${active.host}`}. Other websites that link to this one. Links from trusted sites help both Google and AI tools trust your site.</p>
      </div>

      <div className="card" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <button type="button" className="btn btn-primary" disabled={busy || !configured} onClick={() => void refresh()}>{busy ? "Checking…" : last ? "Check again" : "Check backlinks"}</button>
        <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
          {configured ? `Costs 3 credits. ${last ? `Last checked ${last.date}.` : "Nothing is fetched until you press the button."}` : "Backlink data is not connected yet. Add DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD to .env.local."}
        </span>
        {err ? <span role="alert" style={{ color: "var(--danger, #EF4444)", fontSize: "0.82rem", fontWeight: 700 }}>{err}</span> : null}
      </div>

      {snaps === null ? <div className="card"><p style={{ margin: 0, color: "var(--text-muted)" }}>Loading…</p></div> : !last ? (
        <div className="card"><p style={{ margin: 0, color: "var(--text-muted)" }}>No readings yet. Press “Check backlinks” to see who links to {active.host}.</p></div>
      ) : (
        <>
          <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
            <Stat label="Backlinks" value={nf(last.backlinks)} delta={<Delta now={last.backlinks} before={prev?.backlinks} />} hint="Pages that link to you" />
            <Stat label="Referring sites" value={nf(last.referringDomains)} delta={<Delta now={last.referringDomains} before={prev?.referringDomains} />} hint="Different websites that link to you" />
            <Stat label="Domain rank" value={nf(last.rank)} delta={<Delta now={last.rank} before={prev?.rank} />} hint="0 to 1000, higher is stronger" />
            <Stat label="Spam score" value={last.spamScore === null ? "—" : `${last.spamScore}%`} delta={<Delta now={last.spamScore} before={prev?.spamScore} goodWhenUp={false} />} hint="Share of links that look low quality" />
          </div>
          <div className="card" style={{ display: "flex", gap: 22, flexWrap: "wrap", fontSize: "0.86rem" }}>
            <span><strong>{nf(last.newBacklinks)}</strong> new links</span>
            <span><strong>{nf(last.lostBacklinks)}</strong> lost links</span>
            <span><strong>{nf(last.brokenBacklinks)}</strong> links to pages that no longer work</span>
          </div>
          <div className="card" style={{ padding: 0, overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.84rem" }}>
              <thead><tr style={{ color: "var(--text-muted)", fontSize: "0.72rem", textTransform: "uppercase" }}>{["Date", "Backlinks", "Referring sites", "Rank", "New", "Lost", "Broken", "Spam"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
              <tbody>
                {list.slice().reverse().map((s) => (
                  <tr key={s.date} style={{ borderTop: "1px solid var(--border)" }}>
                    <td style={td}>{s.date}</td><td style={td}><strong>{nf(s.backlinks)}</strong></td><td style={td}>{nf(s.referringDomains)}</td><td style={td}>{nf(s.rank)}</td>
                    <td style={td}>{nf(s.newBacklinks)}</td><td style={td}>{nf(s.lostBacklinks)}</td><td style={td}>{nf(s.brokenBacklinks)}</td><td style={td}>{s.spamScore === null ? "—" : `${s.spamScore}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
