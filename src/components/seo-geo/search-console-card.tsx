// Google Search Console for one project: connect it (Google's own consent screen, read-only), read the real clicks, impressions and positions, and see the latest reading.
// Nothing is fetched until the page has painted, and nothing is read from Google until the button is pressed (or the Automatic checks timetable runs it).

"use client";

import { useCallback, useEffect, useState } from "react";
import { openGoogleAuthPopup } from "@/components/ai-ads/google-auth";

interface Row { key: string; clicks: number; impressions: number; ctr: number; position: number }
interface Snap { date: string; days: number; clicks: number; impressions: number; ctr: number; position: number | null; queries: Row[]; pages: Row[] }
interface View { configured: boolean; connected: boolean; allowed: boolean; siteUrl: string; snaps: Snap[] }

const note: React.CSSProperties = { margin: 0, fontSize: "0.8rem", color: "var(--text-secondary)" };
const num = (n: number) => n.toLocaleString("en-IN");

export function SearchConsoleCard({ projectId }: { projectId: string }) {
  const [v, setV] = useState<View | null>(null);
  const [busy, setBusy] = useState<"" | "connect" | "read">("");
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/seo-geo/projects/${projectId}/search-console`, { cache: "no-store" });
      if (r.ok) setV((await r.json()) as View);
    } catch { /* the card simply stays empty */ }
  }, [projectId]);
  // Loaded after the first paint, so the server and the browser render the same thing first.
  useEffect(() => { setV(null); setMsg(""); void load(); }, [load]);

  if (!v) return null;
  const snap = v.snaps.length ? v.snaps[v.snaps.length - 1] : null;

  const connect = async () => {
    setBusy("connect"); setMsg("");
    const out = await openGoogleAuthPopup();
    setBusy("");
    if (!out.ok) { setMsg(out.reason); return; }
    await load();
    setMsg("Google connected. Press “Read Search Console” next.");
  };
  const read = async () => {
    setBusy("read"); setMsg("");
    try {
      const r = await fetch(`/api/seo-geo/projects/${projectId}/search-console`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const j = (await r.json().catch(() => ({}))) as { error?: string; imported?: number };
      if (!r.ok) { setMsg(j.error ?? "Search Console could not be read."); return; }
      await load();
      setMsg(`Read from Google.${j.imported ? ` ${j.imported} queries added to Rank Tracking.` : ""}`);
    } catch { setMsg("Could not reach the server."); } finally { setBusy(""); }
  };

  return (
    <div className="card" style={{ display: "grid", gap: 10 }}>
      <div><strong>Google Search Console</strong><div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>Real clicks, impressions and positions from Google for this website. Read only, and free: it uses no credits.</div></div>
      {!v.configured ? (
        <p role="status" style={{ ...note, color: "#B45309" }}>Google sign-in is not set up on this server yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env.local.</p>
      ) : !v.allowed ? (
        <div style={{ display: "grid", gap: 8 }}>
          <p style={note}>{v.connected ? "Your Google connection does not include Search Console yet. Reconnect and allow it when Google asks." : "Connect your Google account. Google shows its own sign-in, and Cluvex only asks to view Search Console data."}</p>
          <div><button type="button" className="btn btn-primary" disabled={busy !== ""} onClick={() => void connect()}>{busy === "connect" ? "Waiting for Google…" : v.connected ? "Reconnect for Search Console" : "Connect Search Console"}</button></div>
        </div>
      ) : (
        <div style={{ display: "grid", gap: 10 }}>
          {snap ? (
            <>
              <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))" }}>
                <Stat label="Clicks" value={num(snap.clicks)} /><Stat label="Impressions" value={num(snap.impressions)} />
                <Stat label="Click rate" value={`${(snap.ctr * 100).toFixed(1)}%`} /><Stat label="Average position" value={snap.position === null ? "–" : snap.position.toFixed(1)} />
              </div>
              <p style={note}>{v.siteUrl}: last {snap.days} days, read on {snap.date}.</p>
              {snap.queries.length ? (
                <table style={{ width: "100%", fontSize: "0.82rem", borderCollapse: "collapse" }}>
                  <thead><tr style={{ textAlign: "left", color: "var(--text-secondary)" }}><th style={{ padding: "4px 0" }}>Top search</th><th>Clicks</th><th>Impressions</th><th>Position</th></tr></thead>
                  <tbody>{snap.queries.slice(0, 8).map((q) => (
                    <tr key={q.key} style={{ borderTop: "1px solid var(--border)" }}><td style={{ padding: "4px 0" }}>{q.key}</td><td>{num(q.clicks)}</td><td>{num(q.impressions)}</td><td>{q.position.toFixed(1)}</td></tr>
                  ))}</tbody>
                </table>
              ) : null}
            </>
          ) : <p style={note}>Connected. Nothing has been read yet.</p>}
          <div><button type="button" className="btn btn-primary" disabled={busy !== ""} onClick={() => void read()}>{busy === "read" ? "Reading…" : snap ? "Read again" : "Read Search Console"}</button></div>
        </div>
      )}
      {msg ? <p role="status" style={{ margin: 0, fontSize: "0.8rem", fontWeight: 700 }}>{msg}</p> : null}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div><div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{label}</div><div style={{ fontSize: "1.15rem", fontWeight: 800 }}>{value}</div></div>;
}
