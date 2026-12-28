"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Modal } from "@/components/websites/modal";

interface Row { mode?: "live" | "draft"; id: string; createdAt: number; url: string; host: string; status: "scanning" | "ready" | "failed"; percent: number; stage: string; depth: "quick" | "full"; scores: { geo: number | null; seo: number | null; aeo: number | null }; previous: { geo: number | null } | null }

const when = (t: number) => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
export const scoreColour = (v: number | null): string => (v === null ? "var(--text-muted)" : v >= 75 ? "#22C55E" : v >= 60 ? "#EAB308" : v >= 40 ? "#F97316" : "#EF4444");
const Score = ({ v }: { v: number | null }) => <strong style={{ color: scoreColour(v) }}>{v === null ? "–" : v}</strong>;

/** SEO, AEO & GEO Optimizer: scan any public website address, and the list of past scans. */
export function SeoHome({ initialUrl = "" }: { initialUrl?: string } = {}) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [url, setUrl] = useState(initialUrl);
  const [depth, setDepth] = useState<"quick" | "full">("quick");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [deleting, setDeleting] = useState<Row | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/seo-geo", { cache: "no-store" });
      const j = (await r.json().catch(() => ({}))) as { scans?: Row[] };
      setRows(r.ok && j.scans ? j.scans : []);
    } catch { setRows([]); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  // While a scan is running, refresh the list.
  useEffect(() => {
    if (!rows?.some((x) => x.status === "scanning")) return;
    const t = window.setInterval(() => void load(), 3000);
    return () => window.clearInterval(t);
  }, [rows, load]);

  const start = async () => {
    setErr("");
    const address = url.trim();
    if (!address) { setErr("Enter a website address."); return; }
    setBusy(true);
    try {
      const r = await fetch("/api/seo-geo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: address, depth }) });
      const j = (await r.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!r.ok || !j.id) { setErr(j.error ?? "Could not start the scan."); setBusy(false); return; }
      router.push(`/seo-geo/${j.id}`);
    } catch { setErr("Could not reach the server."); setBusy(false); }
  };

  const remove = async (row: Row) => {
    await fetch(`/api/seo-geo/${row.id}`, { method: "DELETE" }).catch(() => null);
    setDeleting(null);
    await load();
  };

  return (
    <div>
      <div className="page-header">
        <Link href="/tool-library" style={{ display: "inline-flex", fontSize: "0.82rem", color: "var(--text-secondary)", textDecoration: "none", marginBottom: 8 }}>← Back to Tool Library</Link>
        <h1 className="page-title">SEO, AEO &amp; GEO Optimizer</h1>
        <p className="page-subtitle">Scan a website for Google (SEO), featured answers (AEO) and AI answers from ChatGPT, Gemini and Perplexity (GEO). You get one report with a prioritised plan.</p>
        <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}><Link className="btn btn-primary" href="/seo-geo/generate">🔑 Generate keywords &amp; ranking copy</Link><Link className="btn btn-secondary" href="/seo-geo/pages">🎯 Page Optimizer</Link><Link className="btn btn-secondary" href="/seo-geo/content">✍ Content Creation</Link><Link className="btn btn-secondary" href="/seo-geo/technical">⚙ Technical workbench</Link><Link className="btn btn-secondary" href="/seo-geo/learn">📘 Learn</Link></div>
      </div>

      <div className="card" style={{ display: "grid", gap: "0.9rem", marginBottom: "1.2rem" }}>
        <div>
          <label htmlFor="sg-url" style={{ display: "block", fontSize: "0.8rem", fontWeight: 700, marginBottom: 4 }}>Website address</label>
          <input id="sg-url" className="input" style={{ width: "100%", boxSizing: "border-box" }} placeholder="www.example.com" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void start(); }} />
        </div>

        <fieldset style={{ border: 0, margin: 0, padding: 0, display: "flex", gap: 10, flexWrap: "wrap" }}>
          <legend style={{ fontSize: "0.8rem", fontWeight: 700, marginBottom: 6 }}>Scan depth</legend>
          {([["quick", "Quick scan", "Pages, files, structured data and passage quality. 5 credits."], ["full", "Full scan", "Adds Google's mobile speed test, up to 25 pages and a brand lookup. 15 credits."]] as const).map(([k, t, d]) => (
            <label key={k} style={{ flex: "1 1 240px", display: "flex", gap: 8, padding: "0.6rem 0.8rem", borderRadius: 10, border: depth === k ? "1.5px solid var(--accent)" : "1px solid var(--border)", cursor: "pointer" }}>
              <input type="radio" name="sg-depth" checked={depth === k} onChange={() => setDepth(k)} />
              <span><strong>{t}</strong><br /><span style={{ fontSize: "0.76rem", color: "var(--text-secondary)" }}>{d}</span></span>
            </label>
          ))}
        </fieldset>

        {err ? <p role="alert" style={{ color: "var(--danger, #EF4444)", fontSize: "0.82rem", margin: 0 }}>{err}</p> : null}
        <div><button type="button" className="btn btn-primary" disabled={busy} onClick={() => void start()}>{busy ? "Starting…" : `Scan website (${depth === "full" ? 15 : 5} credits)`}</button></div>
      </div>

      <h2 style={{ fontSize: "1.05rem", margin: "0 0 0.6rem" }}>Your scans</h2>
      {rows === null ? <p style={{ color: "var(--text-muted)" }}>Loading…</p> : rows.length === 0 ? (
        <div className="card"><p style={{ margin: 0, color: "var(--text-muted)" }}>No scans yet. Enter a website address above to see how it does.</p></div>
      ) : (
        <div className="card" style={{ padding: 0, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.84rem" }}>
            <thead><tr style={{ textAlign: "left", color: "var(--text-muted)", fontSize: "0.72rem", textTransform: "uppercase" }}>{["Website", "Date", "SEO", "AEO", "GEO", "Change", ""].map((h) => <th key={h} style={{ padding: "0.6rem 0.8rem" }}>{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => {
                const delta = r.scores.geo !== null && r.previous?.geo != null ? r.scores.geo - r.previous.geo : null;
                return (
                  <tr key={r.id} style={{ borderTop: "1px solid var(--border)" }}>
                    <td style={{ padding: "0.6rem 0.8rem" }}><Link href={`/seo-geo/${r.id}`}><strong>{r.host}</strong></Link><div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{r.mode === "draft" ? "Preview of draft" : r.depth === "full" ? "Full scan" : "Quick scan"}</div></td>
                    <td style={{ padding: "0.6rem 0.8rem", whiteSpace: "nowrap" }}>{when(r.createdAt)}</td>
                    {r.status === "ready" ? (
                      <>
                        <td style={{ padding: "0.6rem 0.8rem" }}><Score v={r.scores.seo} /></td>
                        <td style={{ padding: "0.6rem 0.8rem" }}><Score v={r.scores.aeo} /></td>
                        <td style={{ padding: "0.6rem 0.8rem" }}><Score v={r.scores.geo} /></td>
                        <td style={{ padding: "0.6rem 0.8rem", fontWeight: 700, color: delta === null ? "var(--text-muted)" : delta >= 0 ? "#22C55E" : "#EF4444" }}>{delta === null ? "–" : `${delta >= 0 ? "▲ +" : "▼ "}${delta}`}</td>
                      </>
                    ) : (
                      <td colSpan={4} style={{ padding: "0.6rem 0.8rem", color: r.status === "failed" ? "var(--danger, #EF4444)" : "var(--text-secondary)" }}>{r.status === "failed" ? r.stage : `${r.stage}… ${r.percent}%`}</td>
                    )}
                    <td style={{ padding: "0.6rem 0.8rem", textAlign: "right" }}><button type="button" className="btn btn-ghost" onClick={() => setDeleting(r)}>Delete</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {deleting ? (
        <Modal title="Delete scan?" onClose={() => setDeleting(null)} footer={<>
          <button type="button" className="btn btn-secondary" onClick={() => setDeleting(null)}>Cancel</button>
          <button type="button" className="btn btn-primary" style={{ background: "var(--danger, #EF4444)", borderColor: "var(--danger, #EF4444)" }} onClick={() => void remove(deleting)}>Delete scan</button>
        </>}>
          <p style={{ margin: 0 }}>Delete the scan of <strong>{deleting.host}</strong>? Its report will be gone. This can&apos;t be undone.</p>
        </Modal>
      ) : null}
    </div>
  );
}
