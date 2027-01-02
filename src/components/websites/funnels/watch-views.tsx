"use client";

// The funnel's Stats and Contacts tabs: how much of each video was watched, per video and per lead.

import { Fragment, useCallback, useEffect, useState } from "react";
import type { FunnelReport, ReportContact, VideoStats } from "@/lib/websites/funnels/report";

const muted: React.CSSProperties = { color: "var(--text-muted)", fontSize: "0.8rem", margin: 0 };
const cell: React.CSSProperties = { padding: "0.5rem 0.65rem", borderBottom: "1px solid var(--border)", textAlign: "left", verticalAlign: "top" };
const input: React.CSSProperties = { padding: "0.4rem 0.55rem", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--text-primary)", font: "inherit" };
const card: React.CSSProperties = { border: "1px solid var(--border)", borderRadius: 12, background: "var(--bg-panel)", padding: "1rem" };

export function WatchViews({ funnelId, view }: { funnelId: string; view: "stats" | "contacts" }) {
  const [report, setReport] = useState<FunnelReport | null | undefined>(undefined);
  const load = useCallback(() => {
    fetch(`/api/websites/funnels/${encodeURIComponent(funnelId)}/watch`, { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as FunnelReport) : null))
      .then(setReport)
      .catch(() => setReport(null));
  }, [funnelId]);
  useEffect(load, [load]);

  if (report === undefined) return <p style={muted}>Loading…</p>;
  if (!report) return <p role="alert" style={muted}>Could not load this. <button type="button" className="btn btn-secondary" onClick={load}>Try again</button></p>;

  // Why there may be nothing to see, most basic reason first.
  const why = report.watchError
    || (!report.tracking ? "Video tracking is off. Turn it on under Publish in this funnel."
      : !report.published ? "This funnel isn't published yet, so no visitor can watch anything."
        : !report.videos.length ? "No uploaded, YouTube or Vimeo video is on any page of this funnel."
          : "");

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        {why ? <p role="note" style={{ ...muted, color: report.watchError ? "var(--danger, #EF4444)" : "#F59E0B" }}>{why}</p> : null}
        <button type="button" className="btn btn-ghost" style={{ marginLeft: "auto" }} onClick={load}>Refresh</button>
      </div>
      {view === "stats" ? <Stats videos={report.videos} /> : <Contacts videos={report.videos} contacts={report.contacts} />}
    </div>
  );
}

export function Stats({ videos }: { videos: VideoStats[] }) {
  if (!videos.length) return <p style={muted}>Nothing to measure yet.</p>;
  return <>{videos.map((v) => (
    <section key={v.key} style={card} aria-label={v.label}>
      <h2 style={{ margin: "0 0 2px", fontSize: "0.95rem" }}>{v.label}</h2>
      <p style={{ ...muted, wordBreak: "break-all" }}>{v.url}</p>
      <dl style={{ display: "flex", gap: 28, flexWrap: "wrap", margin: "0.8rem 0" }}>
        {([["Viewers", v.viewers], ["Identified leads", v.leads], ["Average watched", v.viewers ? `${v.average}%` : "–"]] as const).map(([label, value]) => (
          <div key={label}><dt style={muted}>{label}</dt><dd style={{ margin: 0, fontSize: "1.5rem", fontWeight: 800 }}>{value}</dd></div>
        ))}
      </dl>
      {v.viewers ? <DropOff curve={v.curve} /> : <p style={muted}>Nobody has watched this video yet.</p>}
    </section>
  ))}</>;
}

/** Share of viewers who played each point of the video. One series, so no legend: the heading names it. */
function DropOff({ curve }: { curve: number[] }) {
  const [at, setAt] = useState<number | null>(null);
  const x = (i: number) => (i / (curve.length - 1)) * 100;
  const y = (v: number) => 100 - v;
  const line = curve.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  const pick = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setAt(Math.min(curve.length - 1, Math.max(0, Math.round(((e.clientX - box.left) / box.width) * (curve.length - 1)))));
  };
  return (
    <div>
      <p style={{ ...muted, marginBottom: 6 }}>Viewers still watching, by point in the video</p>
      <div style={{ display: "flex", gap: 8 }}>
        <div aria-hidden style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", textAlign: "right", height: 140, ...muted, fontSize: "0.7rem" }}><span>100%</span><span>50%</span><span>0%</span></div>
        <div style={{ position: "relative", flex: 1, height: 140, touchAction: "pan-y" }} onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setAt(null)}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={`Starts at ${curve[0]}% of viewers, ends at ${curve[curve.length - 1]}%`} style={{ width: "100%", height: "100%", display: "block", overflow: "visible" }}>
            {[0, 50, 100].map((g) => <line key={g} x1="0" x2="100" y1={y(g)} y2={y(g)} stroke="var(--border)" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
            <polygon points={`0,100 ${line} 100,100`} fill="var(--accent)" opacity="0.12" />
            <polyline points={line} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            {at === null ? null : <line x1={x(at)} x2={x(at)} y1="0" y2="100" stroke="var(--text-muted)" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
          </svg>
          {at === null ? null : (
            <div role="status" style={{ position: "absolute", top: 0, left: `${x(at)}%`, transform: `translateX(${at > 50 ? "-105%" : "5%"})`, padding: "0.3rem 0.5rem", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-elevated)", fontSize: "0.75rem", whiteSpace: "nowrap", pointerEvents: "none" }}>
              <strong>{curve[at]}%</strong> of viewers at {at}%
            </div>
          )}
        </div>
      </div>
      <div aria-hidden style={{ display: "flex", justifyContent: "space-between", paddingLeft: 38, ...muted, fontSize: "0.7rem" }}><span>Start</span><span>Halfway</span><span>End</span></div>
      <details style={{ marginTop: 6, fontSize: "0.75rem" }}>
        <summary style={{ cursor: "pointer", color: "var(--text-muted)" }}>Show as a table</summary>
        <table style={{ borderCollapse: "collapse", marginTop: 6 }}>
          <thead><tr><th style={cell}>Point in video</th><th style={cell}>Viewers</th></tr></thead>
          <tbody>{[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 99].map((i) => <tr key={i}><td style={cell}>{i === 99 ? "End" : `${i}%`}</td><td style={cell}>{curve[i]}%</td></tr>)}</tbody>
        </table>
      </details>
    </div>
  );
}

/** The video cut into 100 pieces; the filled ones played. */
export function WatchBar({ parts, label }: { parts: string; label: string }) {
  return (
    <div role="img" aria-label={label} style={{ display: "flex", height: 12, borderRadius: 4, overflow: "hidden", background: "var(--bg-elevated)", border: "1px solid var(--border)" }}>
      {Array.from({ length: 100 }, (_, i) => <span key={i} title={`${i}% to ${i + 1}%: ${parts[i] === "1" ? "watched" : "not watched"}`} style={{ flex: 1, background: parts[i] === "1" ? "var(--accent)" : "transparent" }} />)}
    </div>
  );
}

export function Contacts({ videos, contacts }: { videos: VideoStats[]; contacts: ReportContact[] }) {
  const [video, setVideo] = useState("");
  const [side, setSide] = useState<"all" | "under" | "over">("all");
  const [limit, setLimit] = useState(50);
  const [open, setOpen] = useState("");

  if (!contacts.length) return <p style={muted}>No leads from this funnel yet. They appear when someone sends a form on a published page, on a website linked to a pipeline.</p>;

  const chosen = videos.find((v) => v.key === video) ?? videos[0];
  // Someone with nothing recorded counts as 0% watched.
  const shown = contacts.filter((c) => {
    if (side === "all" || !chosen) return true;
    const percent = c.watched[chosen.key]?.percent ?? 0;
    return side === "under" ? percent < limit : percent >= limit;
  });

  return (
    <div style={{ display: "grid", gap: 10 }}>
      {chosen ? (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", fontSize: "0.82rem" }}>
          <label htmlFor="watch-side">Watched</label>
          <select id="watch-side" value={side} style={input} onChange={(e) => setSide(e.target.value as typeof side)}>
            <option value="all">any amount</option>
            <option value="under">under</option>
            <option value="over">at least</option>
          </select>
          {side === "all" ? null : <>
            <input type="number" aria-label="Percent" min={0} max={100} value={limit} style={{ ...input, width: 80 }} onChange={(e) => setLimit(Math.min(100, Math.max(0, Math.round(Number(e.target.value) || 0))))} />
            <span>% of</span>
            <select aria-label="Video" value={chosen.key} style={input} onChange={(e) => setVideo(e.target.value)}>
              {videos.map((v) => <option key={v.key} value={v.key}>{v.label}</option>)}
            </select>
          </>}
          <span style={{ ...muted, marginLeft: "auto" }}>{shown.length} of {contacts.length} leads</span>
        </div>
      ) : null}

      <div style={{ overflowX: "auto", ...card, padding: 0 }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.82rem" }}>
          <thead>
            <tr>
              {["Name", "Email", "Phone", "Opted in"].map((h) => <th key={h} style={cell}>{h}</th>)}
              {videos.map((v) => <th key={v.key} style={cell}>{v.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {shown.map((c) => (
              <Fragment key={c.eventId}>
                <tr>
                  <td style={cell}><button type="button" aria-expanded={open === c.eventId} onClick={() => setOpen(open === c.eventId ? "" : c.eventId)} style={{ background: "none", border: 0, padding: 0, font: "inherit", fontWeight: 700, color: "var(--accent)", cursor: "pointer", textAlign: "left" }}>{c.name || "No name"}</button></td>
                  <td style={cell}>{c.email || "–"}</td>
                  <td style={cell}>{c.phone || "–"}</td>
                  <td style={cell}>{c.at ? new Date(c.at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "–"}</td>
                  {videos.map((v) => <td key={v.key} style={cell}>{c.watched[v.key] ? `${c.watched[v.key].percent}%` : "–"}</td>)}
                </tr>
                {open === c.eventId ? (
                  <tr>
                    <td colSpan={4 + videos.length} style={{ ...cell, background: "var(--bg-elevated)" }}>
                      {videos.length ? videos.map((v) => (
                        <div key={v.key} style={{ margin: "0 0 8px", maxWidth: 640 }}>
                          <p style={{ ...muted, marginBottom: 3 }}>{v.label}: {c.watched[v.key] ? `${c.watched[v.key].percent}% watched` : "nothing recorded"}</p>
                          <WatchBar parts={c.watched[v.key]?.parts ?? ""} label={`${v.label}: ${c.watched[v.key]?.percent ?? 0}% watched`} />
                        </div>
                      )) : <p style={muted}>This funnel has no video to measure.</p>}
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p style={muted}>“–” means nothing was recorded: they did not watch, or watched on another device or browser.</p>
    </div>
  );
}
