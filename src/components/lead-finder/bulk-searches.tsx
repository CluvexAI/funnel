"use client";

// Lead Finder: the large searches (50 to 10,000 leads) a workspace has started. They run for hours on the engine, so this list is what you come back to:
// progress, how many leads so far, the credits held or kept, a preview, the spreadsheet download, and stop. It renders nothing until the list has loaded and has searches.

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/components/pipeline/ui";
import type { FoundBusiness } from "@/lib/lead-finder/search";
import { durationText } from "@/lib/lead-finder/bulk-sizes";

export const BULK_CHANGED = "lead-bulk-changed";

interface Row {
  id: string; createdAt: number; query: string; where: string; target: number; withWebsites: boolean; cities: number; available: number; note: string;
  state: "running" | "done" | "stopped"; settled: boolean; percent: number; found: number; delivered: number; kept: number; held: number; finishedAt: number | null; etaMinutes: number;
}
interface Detail { total: number; leads: FoundBusiness[] }

const when = (t: number) => new Date(t).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function BulkSearches() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(async () => {
    const r = await fetch("/api/lead-finder/bulk", { cache: "no-store" }).then((x) => x.json()).catch(() => null);
    if (alive.current && r?.ok && Array.isArray(r.searches)) setRows(r.searches as Row[]);
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { // a search was just started elsewhere on the page
    const on = () => void load();
    window.addEventListener(BULK_CHANGED, on);
    return () => window.removeEventListener(BULK_CHANGED, on);
  }, [load]);
  const running = !!rows?.some((r) => !r.settled);
  useEffect(() => { // keep the numbers moving while anything is still running
    if (!running) return;
    const t = setInterval(() => void load(), 15_000);
    return () => clearInterval(t);
  }, [running, load]);

  const view = async (id: string) => {
    if (open === id) { setOpen(null); setDetail(null); return; }
    setOpen(id);
    setDetail(null);
    const r = await fetch(`/api/lead-finder/bulk?id=${id}`, { cache: "no-store" }).then((x) => x.json()).catch(() => null);
    if (!alive.current) return;
    if (r?.ok) setDetail({ total: r.total ?? 0, leads: r.leads ?? [] });
    else toast(String(r?.error ?? "Could not open that search."), "error");
  };

  const stop = async (r: Row) => {
    if (!window.confirm(r.settled ? "Remove this search from the list? The file you downloaded stays with you." : `Stop this search? The ${r.found} leads found so far in finished batches are kept and charged; the rest of the held credits come back.`)) return;
    setBusy(r.id);
    const res = await fetch(`/api/lead-finder/bulk?id=${r.id}`, { method: "DELETE" }).then((x) => x.json()).catch(() => null);
    setBusy(null);
    if (!res?.ok) toast(String(res?.error ?? "Could not do that."), "error");
    else toast(res.removed ? "Removed." : "Stopped. The leads found so far are saved.", "success");
    if (open === r.id) { setOpen(null); setDetail(null); }
    void load();
  };

  if (!rows?.length) return null;
  return (
    <section className="card animate-fade-up" aria-label="Large searches" style={{ marginBottom: "1.25rem", display: "grid", gap: "0.9rem" }}>
      <div>
        <b>Large searches</b>
        <p style={{ fontSize: "0.75rem", color: "var(--text-muted)", margin: "0.2rem 0 0" }}>These keep running on the server if you close this page. Open it later to see the leads and download the spreadsheet.</p>
      </div>
      {rows.map((r) => (
        <div key={r.id} style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.8rem", display: "grid", gap: "0.5rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", flexWrap: "wrap", alignItems: "baseline" }}>
            <span><b>{r.query}</b> · {r.where}</span>
            <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{when(r.createdAt)} · {r.target.toLocaleString()} leads asked · {r.cities} {r.cities === 1 ? "city" : "cities"}{r.withWebsites ? " · with websites" : ""}</span>
          </div>
          {!r.settled ? (
            <>
              <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={r.percent} aria-label="Search progress" style={{ height: 8, borderRadius: 999, background: "color-mix(in srgb, var(--white) 8%, transparent)", overflow: "hidden" }}>
                <div style={{ width: `${Math.max(2, r.percent)}%`, height: "100%", background: "var(--accent)", transition: "width .4s" }} />
              </div>
              <span style={{ fontSize: "0.78rem" }}>{r.percent}% · {r.found.toLocaleString()} leads found so far · {durationText(r.etaMinutes)} to go · {r.held.toLocaleString()} credits held</span>
            </>
          ) : (
            <span style={{ fontSize: "0.78rem" }}>
              {r.state === "stopped" ? "Stopped" : "Finished"} {r.finishedAt ? when(r.finishedAt) : ""} · <b>{r.delivered.toLocaleString()} leads</b> delivered · {r.kept.toLocaleString()} credits kept, {Math.max(0, r.held - r.kept).toLocaleString()} returned
            </span>
          )}
          {r.note ? <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{r.note}</span> : null}
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <button type="button" className="btn-secondary" style={{ fontSize: "0.75rem" }} onClick={() => void view(r.id)} aria-expanded={open === r.id}>{open === r.id ? "Hide leads" : "View leads"}</button>
            <a className="btn-secondary" style={{ fontSize: "0.75rem", display: "inline-flex", alignItems: "center" }} href={`/api/lead-finder/bulk?id=${r.id}&download=csv`}>Download spreadsheet (CSV)</a>
            <button type="button" className="btn-secondary" style={{ fontSize: "0.75rem" }} disabled={busy === r.id} onClick={() => void stop(r)}>{r.settled ? "Remove from list" : "Stop"}</button>
          </div>
          {open === r.id ? (
            !detail ? <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>Reading the leads…</span> : (
              <div style={{ overflowX: "auto" }}>
                <p style={{ fontSize: "0.72rem", color: "var(--text-muted)", margin: "0 0 0.4rem" }}>{detail.total.toLocaleString()} leads{detail.total > detail.leads.length ? `, the first ${detail.leads.length} shown. The spreadsheet has them all.` : "."}</p>
                <table style={{ width: "100%", fontSize: "0.75rem", borderCollapse: "collapse" }}>
                  <thead><tr style={{ textAlign: "left", color: "var(--text-muted)" }}>{["Name", "Category", "Phone", "Email", "Website", "City"].map((h) => <th key={h} style={{ padding: "0.3rem 0.5rem", fontWeight: 600 }}>{h}</th>)}</tr></thead>
                  <tbody>
                    {detail.leads.map((b) => (
                      <tr key={b.placeId} style={{ borderTop: "1px solid var(--border)" }}>
                        <td style={{ padding: "0.3rem 0.5rem" }}>{b.name}</td><td style={{ padding: "0.3rem 0.5rem" }}>{b.category}</td><td style={{ padding: "0.3rem 0.5rem" }}>{b.phone}</td>
                        <td style={{ padding: "0.3rem 0.5rem" }}>{b.email}</td><td style={{ padding: "0.3rem 0.5rem", maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{b.website}</td><td style={{ padding: "0.3rem 0.5rem" }}>{b.city}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : null}
        </div>
      ))}
    </section>
  );
}
