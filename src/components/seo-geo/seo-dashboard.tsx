// The project overview: scores of the latest audit, a short "get started" list that ticks itself off, every tool in one place, rankings and recent audits.
// It only reads what the other pages already save (scans, the guide's data, the ranking log).

"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Modal } from "@/components/websites/modal";
import { AutoChecksCard } from "./auto-checks-card";
import { SearchConsoleCard } from "./search-console-card";
import { scoreColour } from "./seo-home";
import { useSeoProject } from "./seo-shell";

interface ScanRow { id: string; createdAt: number; url: string; host: string; status: "scanning" | "ready" | "failed"; depth: "quick" | "full"; mode?: "live" | "draft"; scores: { geo: number | null; seo: number | null; aeo: number | null } }
interface Guide { data: { keywords: unknown[]; prompts: unknown[]; runs: unknown[] }; progress: { overall: { done: number; total: number; percent: number } } }

const when = (t: number) => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const norm = (h: string) => h.trim().toLowerCase().replace(/^www\./, "");
const TOOLS: { href: string; title: string; text: string; icon: string }[] = [
  { href: "/seo-geo/generate", title: "Keywords & ranking copy", text: "Money keywords plus the title, headline and meta text that help a page rank.", icon: "🔑" },
  { href: "/seo-geo/pages", title: "Page Optimizer", text: "Check one page against the search it should answer and get copy-ready fixes.", icon: "🎯" },
  { href: "/seo-geo/content", title: "Content Creation", text: "Write a page or article that search and AI can quote.", icon: "✍" },
  { href: "/seo-geo/technical", title: "Technical workbench", text: "robots.txt builder, llms.txt wizard and the AI bot access test.", icon: "⚙" },
];

export function SeoDashboard() {
  const { projects, active, reload } = useSeoProject();
  const [scans, setScans] = useState<ScanRow[] | null>(null);
  const [guide, setGuide] = useState<Guide | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [err, setErr] = useState("");
  const { add } = useSeoProject();
  const host = active?.host ?? "";

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/seo-geo", { cache: "no-store" });
      const j = (await r.json().catch(() => ({}))) as { scans?: ScanRow[] };
      setScans(r.ok && j.scans ? j.scans : []);
    } catch { setScans([]); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!host) return;
    let live = true;
    fetch(`/api/seo-geo/playbook?host=${encodeURIComponent(host)}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => { if (live) setGuide(j as Guide | null); }).catch(() => { if (live) setGuide(null); });
    return () => { live = false; };
  }, [host]);

  if (!projects || !scans) return <div className="card"><p style={{ margin: 0, color: "var(--text-muted)" }}>Loading…</p></div>;

  if (!active) {
    return (
      <div className="card" style={{ display: "grid", gap: 10, maxWidth: 560 }}>
        <h1 className="page-title" style={{ margin: 0 }}>SEO, AEO &amp; GEO Optimizer</h1>
        <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: "0.9rem" }}>Add the website you want to improve. You get an audit, keyword research, AI visibility tracking and a ranking log in one project.</p>
        <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Website address<input className="input" style={{ width: "100%", boxSizing: "border-box", marginTop: 4 }} placeholder="www.example.com" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void add(url, "").then(setErr); }} /></label>
        {err ? <p role="alert" style={{ margin: 0, color: "var(--danger, #EF4444)", fontSize: "0.82rem" }}>{err}</p> : null}
        <div><button type="button" className="btn btn-primary" disabled={!url.trim()} onClick={() => void add(url, "").then(setErr)}>Create project</button></div>
      </div>
    );
  }

  const mine = scans.filter((s) => norm(s.host) === host && s.mode !== "draft");
  const ready = mine.filter((s) => s.status === "ready");
  const latest = ready[0], before = ready[1];
  const delta = (k: "seo" | "aeo" | "geo") => (latest && before && latest.scores[k] !== null && before.scores[k] !== null ? (latest.scores[k] as number) - (before.scores[k] as number) : null);
  const topRanks = active.rankRows.slice(0, 5);
  const tasks = [
    { done: ready.length > 0, label: "Run a site audit", text: "Find what holds the site back in SEO, AEO and GEO.", href: `/seo-geo/audit?url=${encodeURIComponent(host)}`, cta: "Scan site" },
    { done: (guide?.data.keywords.length ?? 0) > 0, label: "Save your keywords", text: "Keep the searches that matter in one list.", href: `/seo-geo/toolkit?tab=keywords&host=${encodeURIComponent(host)}`, cta: "Add keywords" },
    { done: (guide?.data.prompts.length ?? 0) > 0, label: "Track AI prompts", text: "Note what ChatGPT, Gemini and Perplexity say about the business.", href: `/seo-geo/toolkit?tab=visibility&host=${encodeURIComponent(host)}`, cta: "Track prompts" },
    { done: active.ranks.length > 0, label: "Log your rankings", text: "Record where the site ranks and watch it move.", href: "/seo-geo/ranking", cta: "Log a ranking" },
  ];
  const doneCount = tasks.filter((t) => t.done).length;

  const rename = async () => {
    const r = await fetch(`/api/seo-geo/projects/${active.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
    if (!r.ok) { setErr(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Could not rename."); return; }
    setRenaming(false); await reload();
  };
  const remove = async () => { await fetch(`/api/seo-geo/projects/${active.id}`, { method: "DELETE" }).catch(() => null); setDeleting(false); await reload(); };

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "flex-start", flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <h1 className="page-title" style={{ margin: 0 }}>{active.name}</h1>
          <p className="page-subtitle" style={{ margin: "2px 0 0" }}>{active.name === active.host ? "SEO, AEO & GEO Optimizer" : `${active.host} · SEO, AEO & GEO Optimizer`}</p>
        </div>
        <Link className="btn btn-primary" href={`/seo-geo/audit?url=${encodeURIComponent(host)}`}>Scan this site</Link>
        <button type="button" className="btn btn-secondary" onClick={() => { setName(active.name); setErr(""); setRenaming(true); }}>Rename</button>
        <button type="button" className="btn btn-ghost" onClick={() => setDeleting(true)}>Delete project</button>
      </div>

      <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))" }}>
        {([["seo", "SEO", "Google search"], ["aeo", "AEO", "Featured answers"], ["geo", "GEO", "AI answers"]] as const).map(([k, t, d]) => {
          const v = latest?.scores[k] ?? null, dl = delta(k);
          return (
            <div key={k} className="card" style={{ display: "grid", gap: 2 }}>
              <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase" }}>{t} · {d}</div>
              <div style={{ fontSize: "2rem", fontWeight: 800, color: scoreColour(v), lineHeight: 1.1 }}>{v === null ? "–" : v}<span style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--text-muted)" }}>{v === null ? "" : " / 100"}</span></div>
              <div style={{ fontSize: "0.76rem", fontWeight: 700, color: dl === null ? "var(--text-muted)" : dl >= 0 ? "#22C55E" : "#EF4444" }}>{dl === null ? (latest ? "No earlier audit to compare" : "Not audited yet") : `${dl >= 0 ? "▲ +" : "▼ "}${dl} since the last audit`}</div>
            </div>
          );
        })}
        <div className="card" style={{ display: "grid", gap: 2 }}>
          <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase" }}>Optimization guide</div>
          <div style={{ fontSize: "2rem", fontWeight: 800, lineHeight: 1.1 }}>{guide ? `${guide.progress.overall.percent}%` : "–"}</div>
          <Link href={`/seo-geo/guide?host=${encodeURIComponent(host)}`} style={{ fontSize: "0.76rem", fontWeight: 700 }}>{guide ? `${guide.progress.overall.done} of ${guide.progress.overall.total} steps done` : "Open the guide"}</Link>
        </div>
      </div>
      {latest ? <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: -6 }}>Latest audit: {when(latest.createdAt)} ({latest.depth} scan). <Link href={`/seo-geo/${latest.id}`}>Open the report</Link></div> : null}

      <div className="card" style={{ display: "grid", gap: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}><strong>Get started</strong><span style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>{doneCount} of {tasks.length} done</span></div>
        {tasks.map((t) => (
          <div key={t.label} style={{ display: "flex", gap: 10, alignItems: "center", borderTop: "1px solid var(--border)", paddingTop: 8 }}>
            <span aria-hidden style={{ width: 20, height: 20, borderRadius: 10, display: "grid", placeItems: "center", fontSize: 12, background: t.done ? "#22C55E" : "transparent", border: t.done ? "none" : "1.5px solid var(--border)", color: "#fff" }}>{t.done ? "✓" : ""}</span>
            <div style={{ flex: 1 }}><div style={{ fontSize: "0.86rem", fontWeight: 700, textDecoration: t.done ? "line-through" : "none", opacity: t.done ? 0.65 : 1 }}>{t.label}</div><div style={{ fontSize: "0.76rem", color: "var(--text-secondary)" }}>{t.text}</div></div>
            <Link className={t.done ? "btn btn-ghost" : "btn btn-secondary"} href={t.href}>{t.done ? "Open" : t.cta}</Link>
          </div>
        ))}
      </div>

      <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))" }}>
        {TOOLS.map((t) => (
          <Link key={t.href} href={t.href} className="card" style={{ display: "grid", gap: 4, textDecoration: "none", color: "inherit" }}>
            <div style={{ fontWeight: 700 }}><span aria-hidden>{t.icon}</span> {t.title}</div>
            <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>{t.text}</div>
          </Link>
        ))}
      </div>

      <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))" }}>
        <div className="card" style={{ display: "grid", gap: 6, alignContent: "start" }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}><strong>Rankings</strong><Link href="/seo-geo/ranking" style={{ fontSize: "0.78rem" }}>Rank Tracking</Link></div>
          {topRanks.length === 0 ? <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--text-muted)" }}>No rankings logged yet.</p> : topRanks.map((r) => (
            <div key={r.keyword} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.84rem", borderTop: "1px solid var(--border)", paddingTop: 5 }}>
              <span>{r.keyword}</span>
              <span><strong>{r.latest === null ? "100+" : `#${r.latest}`}</strong> <span style={{ color: r.change === null ? "var(--text-muted)" : r.change >= 0 ? "#22C55E" : "#EF4444", fontWeight: 700 }}>{r.change === null ? "" : r.change === 0 ? "–" : r.change > 0 ? `▲ ${r.change}` : `▼ ${-r.change}`}</span></span>
            </div>
          ))}
        </div>
        <div className="card" style={{ display: "grid", gap: 6, alignContent: "start" }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}><strong>Recent audits</strong><Link href="/seo-geo/audit" style={{ fontSize: "0.78rem" }}>Site Audit</Link></div>
          {mine.length === 0 ? <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--text-muted)" }}>No audits of this website yet.</p> : mine.slice(0, 5).map((s) => (
            <div key={s.id} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.84rem", borderTop: "1px solid var(--border)", paddingTop: 5 }}>
              <Link href={`/seo-geo/${s.id}`}>{when(s.createdAt)} · {s.depth}</Link>
              <span style={{ color: "var(--text-secondary)" }}>{s.status === "ready" ? `SEO ${s.scores.seo ?? "–"} · AEO ${s.scores.aeo ?? "–"} · GEO ${s.scores.geo ?? "–"}` : s.status === "scanning" ? "Scanning…" : "Failed"}</span>
            </div>
          ))}
        </div>
      </div>

      <SearchConsoleCard projectId={active.id} />

      <AutoChecksCard projectId={active.id} />

      {renaming ? (
        <Modal title="Rename project" onClose={() => setRenaming(false)} footer={<>
          <button type="button" className="btn btn-secondary" onClick={() => setRenaming(false)}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={!name.trim()} onClick={() => void rename()}>Save</button>
        </>}>
          <input className="input" style={{ width: "100%", boxSizing: "border-box" }} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} aria-label="Project name" />
          {err ? <p role="alert" style={{ color: "var(--danger, #EF4444)", fontSize: "0.82rem" }}>{err}</p> : null}
        </Modal>
      ) : null}
      {deleting ? (
        <Modal title="Delete project?" onClose={() => setDeleting(false)} footer={<>
          <button type="button" className="btn btn-secondary" onClick={() => setDeleting(false)}>Cancel</button>
          <button type="button" className="btn btn-primary" style={{ background: "var(--danger, #EF4444)", borderColor: "var(--danger, #EF4444)" }} onClick={() => void remove()}>Delete project</button>
        </>}>
          <p style={{ margin: 0 }}>Delete the project <strong>{active.name}</strong> and its ranking log? Its audits and saved keywords are kept, and come back if you add {active.host} again.</p>
        </Modal>
      ) : null}
    </div>
  );
}
