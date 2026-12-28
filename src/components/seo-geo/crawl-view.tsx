// Site Crawl: reads up to 300 pages of the project's website and lists what to fix, grouped by problem. A crawl is saved as it goes and carries on by itself, so the
// page can be closed and opened again. While one is running, this page asks for its progress every few seconds, which also moves it along.

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSeoProject, NeedProject } from "./seo-shell";

type Severity = "high" | "medium" | "low";
interface Issue { code: string; severity: Severity; url: string; detail: string }
interface CrawlView { id: string; host: string; startUrl: string; status: "running" | "done" | "failed"; maxPages: number; createdAt: number; finishedAt?: number; error?: string; pagesRead: number; queued: number; issues: Issue[]; diff?: { since: number; newIssues: number; fixedIssues: number } }

const LABEL: Record<string, string> = {
  unreachable: "Page could not be reached", broken: "Broken pages", "server-error": "Server errors", slow: "Slow pages", redirects: "Long redirect chains",
  "missing-title": "Missing title", "title-length": "Title too short or long", "duplicate-title": "Duplicate titles", "missing-description": "Missing meta description", "duplicate-description": "Duplicate meta descriptions",
  "missing-h1": "Missing main heading", "multiple-h1": "More than one main heading", "thin-content": "Very little text", noindex: "Hidden from search (noindex)", "canonical-elsewhere": "Points to another page as the main one",
  "images-no-alt": "Images without alt text", orphan: "Pages nothing links to",
};
const SEV: Record<Severity, { label: string; colour: string }> = { high: { label: "Fix first", colour: "#EF4444" }, medium: { label: "Should fix", colour: "#F59E0B" }, low: { label: "Nice to fix", colour: "#64748B" } };
const when = (t: number) => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const short = (u: string) => u.replace(/^https?:\/\/(www\.)?/, "");

export function CrawlView() {
  const { active } = useSeoProject();
  const host = active?.host ?? "";
  const [crawls, setCrawls] = useState<CrawlView[] | null>(null);
  const [openId, setOpenId] = useState("");
  const [pages, setPages] = useState("100");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sev, setSev] = useState<Severity | "all">("all");
  const [expanded, setExpanded] = useState<string[]>([]);
  const timer = useRef<number | null>(null);

  const loadList = useCallback(async () => {
    try {
      const r = await fetch("/api/seo-geo/crawl", { cache: "no-store" });
      const j = (await r.json().catch(() => ({}))) as { crawls?: CrawlView[] };
      setCrawls(r.ok ? j.crawls ?? [] : []);
    } catch { setCrawls([]); }
  }, []);
  // Loaded after the first paint, so the server and the browser render the same thing first.
  useEffect(() => { void loadList(); }, [loadList]);

  const mine = (crawls ?? []).filter((c) => c.host === host).sort((a, b) => b.createdAt - a.createdAt);
  const current = mine.find((c) => c.id === openId) ?? mine[0];
  const runningId = mine.find((c) => c.status === "running")?.id ?? "";

  // While a crawl runs, ask for its progress: that also reads the next pages.
  useEffect(() => {
    if (!runningId) return;
    const tick = async () => {
      try {
        const r = await fetch(`/api/seo-geo/crawl?id=${encodeURIComponent(runningId)}`, { cache: "no-store" });
        const j = (await r.json().catch(() => ({}))) as { crawl?: CrawlView };
        if (j.crawl) setCrawls((list) => (list ?? []).map((c) => (c.id === j.crawl!.id ? j.crawl! : c)));
      } catch { /* the next tick tries again */ }
      timer.current = window.setTimeout(() => void tick(), 3500);
    };
    timer.current = window.setTimeout(() => void tick(), 800);
    return () => { if (timer.current) window.clearTimeout(timer.current); };
  }, [runningId]);

  if (!active) return <NeedProject what="the site crawler" />;

  const start = async () => {
    setBusy(true); setErr("");
    try {
      const r = await fetch("/api/seo-geo/crawl", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: active.host, maxPages: Number(pages) }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string; crawl?: CrawlView };
      if (!r.ok || !j.crawl) { setErr(j.error ?? "Could not start the crawl."); return; }
      setOpenId(j.crawl.id); setCrawls((list) => [j.crawl!, ...(list ?? [])]);
    } catch { setErr("Could not reach the server."); } finally { setBusy(false); }
  };
  const remove = async (id: string) => { await fetch(`/api/seo-geo/crawl?id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null); setOpenId(""); await loadList(); };

  const issues = (current?.issues ?? []).filter((i) => sev === "all" || i.severity === sev);
  const groups = [...new Set(issues.map((i) => i.code))].map((code) => ({ code, list: issues.filter((i) => i.code === code) }));
  const count = (s: Severity) => (current?.issues ?? []).filter((i) => i.severity === s).length;

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div>
        <h1 className="page-title" style={{ margin: 0 }}>Site Crawl</h1>
        <p className="page-subtitle" style={{ margin: "2px 0 0" }}>{active.name === active.host ? active.host : `${active.name} · ${active.host}`}. Reads up to 300 pages of the website and lists what to fix. It carries on by itself, so you can close this page.</p>
      </div>

      <div className="card" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <label htmlFor="cr-n" style={{ fontSize: "0.8rem", fontWeight: 700 }}>Pages to read</label>
        <select id="cr-n" className="input" value={pages} onChange={(e) => setPages(e.target.value)}>{["50", "100", "200", "300"].map((n) => <option key={n} value={n}>Up to {n}</option>)}</select>
        <button type="button" className="btn btn-primary" disabled={busy || !!runningId} onClick={() => void start()}>{busy ? "Starting…" : runningId ? "A crawl is running" : "Start crawl"}</button>
        <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>Costs 10 credits. Compared with your last crawl of this website.</span>
        {err ? <span role="alert" style={{ color: "var(--danger, #EF4444)", fontSize: "0.82rem", fontWeight: 700 }}>{err}</span> : null}
      </div>

      {crawls === null ? <div className="card"><p style={{ margin: 0, color: "var(--text-muted)" }}>Loading…</p></div> : !current ? (
        <div className="card"><p style={{ margin: 0, color: "var(--text-muted)" }}>No crawl of {active.host} yet. Press “Start crawl”.</p></div>
      ) : (
        <>
          {mine.length > 1 ? (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>Crawls:</span>
              {mine.map((c) => <button key={c.id} type="button" className={`btn ${c.id === current.id ? "btn-primary" : "btn-secondary"}`} onClick={() => setOpenId(c.id)}>{when(c.createdAt)}</button>)}
            </div>
          ) : null}

          {current.status === "running" ? (
            <div className="card" style={{ display: "grid", gap: 6 }}>
              <strong>Crawling…</strong>
              <div style={{ height: 8, borderRadius: 4, background: "var(--border)", overflow: "hidden" }}><div style={{ width: `${Math.min(100, Math.round((current.pagesRead / current.maxPages) * 100))}%`, height: "100%", background: "var(--accent, #6366f1)" }} /></div>
              <span style={{ fontSize: "0.82rem", color: "var(--text-secondary)" }}>Read {current.pagesRead} of up to {current.maxPages} pages · {current.queued} waiting. Started {when(current.createdAt)}.</span>
            </div>
          ) : current.status === "failed" ? (
            <div className="card"><p role="alert" style={{ margin: 0, color: "var(--danger, #EF4444)", fontWeight: 700 }}>{current.error ?? "The crawl failed."}</p></div>
          ) : (
            <>
              <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
                <div className="card" style={{ display: "grid", gap: 2 }}><div style={{ fontSize: "0.72rem", fontWeight: 700, textTransform: "uppercase", color: "var(--text-muted)" }}>Pages read</div><strong style={{ fontSize: "1.7rem" }}>{current.pagesRead}</strong><span style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>{current.finishedAt ? when(current.finishedAt) : ""}</span></div>
                {(["high", "medium", "low"] as const).map((s) => (
                  <button key={s} type="button" className="card" aria-pressed={sev === s} onClick={() => setSev(sev === s ? "all" : s)} style={{ display: "grid", gap: 2, textAlign: "left", cursor: "pointer", outline: sev === s ? `2px solid ${SEV[s].colour}` : "none" }}>
                    <div style={{ fontSize: "0.72rem", fontWeight: 700, textTransform: "uppercase", color: SEV[s].colour }}>{SEV[s].label}</div><strong style={{ fontSize: "1.7rem" }}>{count(s)}</strong><span style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>problems</span>
                  </button>
                ))}
              </div>
              {current.diff ? <div className="card" style={{ fontSize: "0.84rem" }}>Since the crawl of {when(current.diff.since)}: <strong style={{ color: "#22C55E" }}>{current.diff.fixedIssues} fixed</strong> · <strong style={{ color: current.diff.newIssues ? "#EF4444" : undefined }}>{current.diff.newIssues} new</strong>.</div> : null}
              {groups.length === 0 ? <div className="card"><p style={{ margin: 0, color: "var(--text-muted)" }}>{current.issues.length ? "No problems of this kind." : "No problems found on the pages read. Well done."}</p></div> : groups.map((g) => {
                const open = expanded.includes(g.code), shown = open ? g.list : g.list.slice(0, 5);
                return (
                  <div key={g.code} className="card" style={{ display: "grid", gap: 6 }}>
                    <div style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
                      <span aria-hidden style={{ width: 9, height: 9, borderRadius: 5, background: SEV[g.list[0].severity].colour, display: "inline-block" }} />
                      <strong>{LABEL[g.code] ?? g.code}</strong><span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>{g.list.length} page{g.list.length === 1 ? "" : "s"}</span>
                    </div>
                    {shown.map((i) => <div key={`${i.code}${i.url}`} style={{ fontSize: "0.82rem", borderTop: "1px solid var(--border)", paddingTop: 5 }}><a href={i.url} target="_blank" rel="noreferrer noopener" style={{ overflowWrap: "anywhere" }}>{short(i.url)}</a><div style={{ color: "var(--text-secondary)" }}>{i.detail}</div></div>)}
                    {g.list.length > 5 ? <div><button type="button" className="btn btn-ghost" onClick={() => setExpanded(open ? expanded.filter((c) => c !== g.code) : [...expanded, g.code])}>{open ? "Show fewer" : `Show all ${g.list.length}`}</button></div> : null}
                  </div>
                );
              })}
            </>
          )}
          <div><button type="button" className="btn btn-ghost" onClick={() => void remove(current.id)}>Delete this crawl</button></div>
        </>
      )}
    </div>
  );
}
