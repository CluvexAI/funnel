"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSeoProject, NeedProject } from "./seo-shell";
import { useCallback, useEffect, useState } from "react";
import type { Recorded, StepView } from "@/lib/seo-geo/playbook/derive";
import type { EeatResult, ParamResult } from "@/lib/seo-geo/playbook/readiness";
import type { StepDef } from "@/lib/seo-geo/playbook/steps";
import { scoreColour } from "./seo-home";

interface Guide {
  host: string;
  phases: { n: number; title: string; blurb: string }[];
  defs: StepDef[];
  view: StepView[];
  next: string | null;
  progress: { overall: { done: number; total: number; percent: number }; phases: { n: number; progress: { done: number; total: number; percent: number } }[] };
  profile: { market: string; competitors: string[] };
  recorded: Record<string, Recorded>;
  eeat: EeatResult;
  parameters: ParamResult[];
  scan: { id: string; createdAt: number; scores: { geo: number | null; seo: number | null; aeo: number | null }; scanCount: number } | null;
  first: { createdAt: number; scores: { geo: number | null; seo: number | null; aeo: number | null } } | null;
}

const lab: React.CSSProperties = { display: "block", fontSize: "0.78rem", fontWeight: 700, marginBottom: 4 };
const full: React.CSSProperties = { width: "100%", boxSizing: "border-box" };
const HOW_LABEL = { verified: "Checked by the scan", data: "Done from your data", link: "Done · link checked", self: "Marked done", open: "" } as const;

async function call<T>(url: string, method = "GET", body?: unknown): Promise<{ ok: boolean; error?: string; data: T }> {
  try {
    const r = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
    const j = (await r.json().catch(() => ({}))) as T & { error?: string };
    return { ok: r.ok, error: j.error, data: j };
  } catch { return { ok: false, error: "Could not reach the server.", data: {} as T }; }
}

/** The step-by-step optimization playbook for one website. The state of each step comes from the latest scan where it can be checked. */
export function OptimizeGuide() {
  const params = useSearchParams();
  const { active, projects } = useSeoProject();
  // The website comes from the address, else from the project chosen in the side menu.
  const host = ((params.get("host") ?? "") || active?.host || "").trim().toLowerCase().replace(/^www\./, "");
  const [g, setG] = useState<Guide | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const [market, setMarket] = useState("");
  const [comp, setComp] = useState("");
  const [note, setNote] = useState("");
  const [why, setWhy] = useState("");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    if (!host) return;
    const r = await call<Guide>(`/api/seo-geo/playbook?host=${encodeURIComponent(host)}`);
    if (!r.ok) { setErr(r.error ?? "Could not load the guide."); return; }
    setG(r.data); setMarket(r.data.profile.market); setComp(r.data.profile.competitors.join("\n"));
  }, [host]);
  useEffect(() => { setMounted(true); void load(); }, [load]);

  const flash = (t: string) => { setMsg(t); window.setTimeout(() => setMsg(""), 3500); };
  const toggle = (id: string) => { setOpen(open === id ? null : id); setNote(g?.recorded[id]?.note ?? ""); setWhy(""); setLink(""); setErr(""); };
  const saveProfile = async () => {
    const r = await call("/api/seo-geo/playbook", "PATCH", { host, market, competitors: comp.split("\n") });
    if (!r.ok) setErr(r.error ?? "Could not save."); else { flash("Saved."); void load(); }
  };
  const setStatus = async (id: string, status: string) => {
    setErr(""); setBusy(id);
    const r = await call("/api/seo-geo/playbook/step", "POST", { host, id, status, note, skippedWhy: why });
    setBusy("");
    if (!r.ok) { setErr(r.error ?? "Could not save."); return; }
    await load();
  };
  const addLink = async (id: string) => {
    setErr(""); setBusy(`link-${id}`);
    const r = await call<{ ok?: boolean; why?: string }>("/api/seo-geo/playbook/evidence", "POST", { host, id, url: link });
    setBusy("");
    if (!r.ok) { setErr(r.error ?? "Could not check the link."); return; }
    flash(r.data.ok ? "Link checked: it loads and mentions your website." : r.data.why ?? "The link did not check out.");
    setLink(""); await load();
  };
  const roadmap = async () => {
    const r = await call<{ markdown?: string }>(`/api/seo-geo/playbook?host=${encodeURIComponent(host)}&format=md`);
    if (!r.ok || !r.data.markdown) { setErr(r.error ?? "Could not build the roadmap."); return; }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([r.data.markdown], { type: "text/markdown" }));
    a.download = `roadmap-${host}.md`; a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  if (!host) return projects === null ? <p className="page-subtitle">Loading…</p> : <NeedProject what="the optimization guide" />;
  if (!mounted || !g) return <div className="page-header"><h1 className="page-title">Optimization guide</h1><p className="page-subtitle" role={err ? "alert" : undefined}>{err || "Loading…"}</p></div>;

  const defOf = new Map(g.defs.map((d) => [d.id, d]));
  const viewOf = new Map(g.view.map((v) => [v.id, v]));
  const nextDef = g.next ? defOf.get(g.next) : undefined;
  const sc = (n: number | null | undefined) => (n == null ? "–" : String(n));
  const delta = (k: "geo" | "seo" | "aeo") => (g.scan && g.first && g.scan.scores[k] != null && g.first.scores[k] != null && g.scan.scanCount > 1 ? (g.scan.scores[k] as number) - (g.first.scores[k] as number) : null);

  return (
    <div style={{ maxWidth: 900 }}>
      <div className="page-header">
        <Link href={g.scan ? `/seo-geo/${g.scan.id}` : "/seo-geo"} style={{ display: "inline-flex", fontSize: "0.82rem", color: "var(--text-secondary)", textDecoration: "none", marginBottom: 8 }}>← Back to the report</Link>
        <h1 className="page-title">Optimize {g.host}</h1>
        <p className="page-subtitle">A step-by-step plan. Steps the scan can check are ticked for you; the rest you mark yourself, and some take a link as proof.</p>
      </div>
      {msg ? <p role="status" style={{ fontSize: "0.84rem" }}>{msg}</p> : null}
      {err ? <p role="alert" style={{ fontSize: "0.84rem", color: "var(--danger, #EF4444)" }}>{err}</p> : null}

      <div className="card" style={{ display: "grid", gap: 12, marginBottom: "1rem" }}>
        <div style={{ display: "flex", gap: 18, flexWrap: "wrap", alignItems: "center" }}>
          {(["geo", "seo", "aeo"] as const).map((k) => (
            <div key={k}><div style={{ fontSize: "0.7rem", fontWeight: 800, textTransform: "uppercase", color: "var(--text-muted)" }}>{k}</div>
              <strong style={{ fontSize: "1.5rem", color: g.scan?.scores[k] != null ? scoreColour(g.scan.scores[k] as number) : undefined }}>{sc(g.scan?.scores[k])}</strong>
              {delta(k) != null ? <span style={{ fontSize: "0.76rem", marginLeft: 6, color: (delta(k) as number) >= 0 ? "#16A34A" : "#EF4444" }}>{(delta(k) as number) >= 0 ? "+" : ""}{delta(k)} since first scan</span> : null}</div>
          ))}
          <div style={{ marginLeft: "auto", textAlign: "right" }}><strong>{g.progress.overall.done} of {g.progress.overall.total} steps</strong><div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>{g.progress.overall.percent}% done</div></div>
        </div>
        <div style={{ height: 8, borderRadius: 8, background: "var(--border)", overflow: "hidden" }}><div style={{ width: `${g.progress.overall.percent}%`, height: "100%", background: "var(--accent)" }} /></div>
        <p style={{ margin: 0, fontSize: "0.74rem", color: "var(--text-muted)" }}>Scores come from the scan. Finishing steps does not change them until you scan again: <Link href="/seo-geo">re-scan</Link> after a round of work.</p>
        <div><div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><Link className="btn btn-secondary" href={`/seo-geo/toolkit?host=${encodeURIComponent(host)}`}>Toolkit: keywords, AI tracker, links, brand</Link><Link className="btn btn-secondary" href="/seo-geo/learn">Learn</Link><button type="button" className="btn btn-secondary" onClick={() => void roadmap()}>Export roadmap (.md)</button></div></div>
      </div>

      <div className="card" style={{ display: "grid", gap: 10, marginBottom: "1rem" }}>
        <strong>Parameters to optimize</strong>
        <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))" }}>
          {g.parameters.map((p) => (
            <div key={p.id} style={{ display: "grid", gap: 4, border: "1px solid var(--border)", borderRadius: 10, padding: "0.6rem 0.7rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}><strong style={{ fontSize: "0.86rem" }}>{p.label}</strong><span style={{ fontSize: "0.78rem", color: scoreColour(p.percent) }}>{p.done}/{p.total}</span></div>
              <div style={{ height: 6, borderRadius: 6, background: "var(--border)", overflow: "hidden" }}><div style={{ width: `${p.percent}%`, height: "100%", background: "var(--accent)" }} /></div>
              <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{p.blurb}</span>
              {p.next && defOf.get(p.next) ? <button type="button" className="btn btn-ghost" style={{ justifyContent: "flex-start", padding: 0, fontSize: "0.76rem", textAlign: "left" }} onClick={() => { setOpen(p.next); document.getElementById(`step-${p.next}`)?.scrollIntoView({ block: "center" }); }}>Next: {defOf.get(p.next)!.title}</button> : <span style={{ fontSize: "0.74rem", color: "#16A34A" }}>{p.total ? "All done" : "Nothing to do"}</span>}
            </div>
          ))}
        </div>
      </div>

      <div className="card" style={{ display: "grid", gap: 10, marginBottom: "1rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "baseline" }}>
          <strong>E-E-A-T readiness</strong>
          <span style={{ fontSize: "0.82rem" }}>{g.eeat.score == null ? "Not measured yet" : <><strong style={{ fontSize: "1.3rem", color: scoreColour(g.eeat.score) }}>{g.eeat.score}</strong> / 100</>}</span>
        </div>
        <p style={{ margin: 0, fontSize: "0.76rem", color: "var(--text-muted)" }}>Experience, expertise, authoritativeness and trust, from your scan and what you entered in the <Link href={`/seo-geo/toolkit?tab=brand&host=${encodeURIComponent(host)}`}>toolkit</Link>. This is our own checklist, not a score Google or any AI tool uses. Lines we cannot measure are left out, not guessed.</p>
        {g.eeat.ymyl ? <p role="note" style={{ margin: 0, fontSize: "0.8rem", padding: "0.5rem 0.7rem", borderRadius: 8, background: "#EAB30818", color: "#92400E" }}>Your topic looks like health, money, legal or safety. These are judged on credentials: name a qualified reviewer, show credentials you can prove, and never state one you cannot.</p> : null}
        <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))" }}>
          {g.eeat.dimensions.map((dim) => (
            <div key={dim.id} style={{ display: "grid", gap: 4, alignContent: "start" }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}><strong style={{ fontSize: "0.86rem" }}>{dim.label}</strong><span style={{ fontSize: "0.8rem", color: dim.score == null ? "var(--text-muted)" : scoreColour(dim.score) }}>{dim.score == null ? "–" : dim.score}</span></div>
              <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{dim.blurb}</span>
              {dim.lines.map((l) => (
                <div key={l.id} title={l.detail} style={{ display: "flex", gap: 6, fontSize: "0.78rem", alignItems: "baseline" }}>
                  <span role="img" aria-label={l.status === "unknown" ? "not measured" : l.status} style={{ fontWeight: 800, color: l.status === "pass" ? "#16A34A" : l.status === "warn" ? "#EAB308" : l.status === "fail" ? "#EF4444" : "var(--text-muted)" }}>{l.status === "pass" ? "✓" : l.status === "warn" ? "!" : l.status === "fail" ? "✗" : "–"}</span>
                  <span style={{ flex: 1 }}>{l.label}{l.status !== "pass" && l.status !== "unknown" && l.step && defOf.get(l.step) ? <> · <button type="button" className="btn btn-ghost" style={{ padding: 0, fontSize: "0.74rem" }} onClick={() => { setOpen(l.step!); document.getElementById(`step-${l.step}`)?.scrollIntoView({ block: "center" }); }}>fix</button></> : null}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>

      {nextDef ? (
        <div className="card" style={{ marginBottom: "1rem", borderColor: "var(--accent)" }}>
          <div style={{ fontSize: "0.7rem", fontWeight: 800, textTransform: "uppercase", color: "var(--accent)" }}>Next best step</div>
          <strong style={{ fontSize: "1.05rem" }}>{nextDef.title}</strong>
          <p style={{ margin: "4px 0 8px", fontSize: "0.84rem", color: "var(--text-secondary)" }}>{nextDef.why}</p>
          <button type="button" className="btn btn-primary" onClick={() => toggle(nextDef.id)}>Show me how</button>
        </div>
      ) : null}

      <div className="card" style={{ display: "grid", gap: 10, marginBottom: "1rem" }}>
        <strong>Your market and competitors</strong>
        <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
          <div><label style={lab} htmlFor="pb-market">Country, city and language</label><input id="pb-market" className="input" style={full} value={market} maxLength={200} onChange={(e) => setMarket(e.target.value)} placeholder="India, Pune, English and Marathi" /></div>
          <div><label style={lab} htmlFor="pb-comp">Up to three competitor websites (one per line)</label><textarea id="pb-comp" className="input" style={full} rows={3} value={comp} onChange={(e) => setComp(e.target.value)} /></div>
        </div>
        <div><button type="button" className="btn btn-secondary" onClick={() => void saveProfile()}>Save</button></div>
      </div>

      {g.phases.map((p) => {
        const pr = g.progress.phases.find((x) => x.n === p.n)?.progress;
        return (
          <section key={p.n} style={{ marginBottom: "1.2rem" }}>
            <h2 style={{ fontSize: "1.02rem", margin: "0 0 2px" }}>{p.n}. {p.title} <span style={{ fontSize: "0.74rem", fontWeight: 600, color: "var(--text-muted)" }}>{pr ? `${pr.done}/${pr.total}` : ""}</span></h2>
            <p style={{ margin: "0 0 8px", fontSize: "0.78rem", color: "var(--text-muted)" }}>{p.blurb}</p>
            <div style={{ display: "grid", gap: 6 }}>
              {g.defs.filter((d) => d.phase === p.n).map((d) => {
                const v = viewOf.get(d.id)!;
                const rec = g.recorded[d.id];
                const isOpen = open === d.id;
                const mark = v.state === "done" ? ["✓", "#16A34A"] : v.state === "skipped" ? ["–", "var(--text-muted)"] : v.state === "doing" ? ["◐", "#EAB308"] : ["○", "var(--text-muted)"];
                return (
                  <div key={d.id} id={`step-${d.id}`} className="card" style={{ padding: "0.6rem 0.8rem" }}>
                    <button type="button" aria-expanded={isOpen} onClick={() => toggle(d.id)} style={{ all: "unset", cursor: "pointer", display: "flex", gap: 10, alignItems: "center", width: "100%" }}>
                      <span aria-hidden style={{ color: mark[1], fontWeight: 800, width: 18 }}>{mark[0]}</span>
                      <span style={{ flex: 1, fontSize: "0.88rem", fontWeight: 600, textDecoration: v.state === "skipped" ? "line-through" : undefined }}>{d.title}</span>
                      <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{v.state === "done" ? HOW_LABEL[v.how] : v.blockedBy.length ? "After earlier steps" : d.effort}</span>
                    </button>
                    {isOpen ? (
                      <div style={{ display: "grid", gap: 10, marginTop: 10, fontSize: "0.84rem" }}>
                        <p style={{ margin: 0 }}>{d.why}</p>
                        <div><strong>What good looks like</strong><ul style={{ margin: "4px 0 0", paddingLeft: "1.2rem" }}>{d.good.map((x) => <li key={x}>{x}</li>)}</ul></div>
                        <div><strong>How to do it</strong><ol style={{ margin: "4px 0 0", paddingLeft: "1.3rem" }}>{d.how.map((x) => <li key={x}>{x}</li>)}</ol></div>
                        {v.failing.length ? <p style={{ margin: 0, color: "#B45309" }}>The scan still flags: {v.failing.join(", ")}.</p> : null}
                        {v.blockedBy.length ? <p style={{ margin: 0, color: "var(--text-muted)" }}>Best done after: {v.blockedBy.map((b) => defOf.get(b)?.title ?? b).join("; ")}.</p> : null}
                        {d.tool ? <div><Link className="btn btn-secondary" href={d.tool.href.includes("?") ? `${d.tool.href}&host=${encodeURIComponent(host)}` : d.tool.href.startsWith("/seo-geo/technical") ? `${d.tool.href}?host=${encodeURIComponent(host)}` : `${d.tool.href}?business=${encodeURIComponent(host)}`}>{d.tool.label}</Link></div> : null}
                        <div><label style={lab} htmlFor={`n-${d.id}`}>Notes</label><textarea id={`n-${d.id}`} className="input" style={full} rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} /></div>
                        {d.evidence ? (
                          <div>
                            <label style={lab} htmlFor={`l-${d.id}`}>Proof link (optional)</label>
                            <div style={{ display: "flex", gap: 6 }}><input id={`l-${d.id}`} className="input" style={{ flex: 1 }} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" /><button type="button" className="btn btn-secondary" disabled={!link.trim() || busy === `link-${d.id}`} onClick={() => void addLink(d.id)}>{busy === `link-${d.id}` ? "Checking…" : "Check link"}</button></div>
                            {rec?.evidence?.length ? <ul style={{ margin: "6px 0 0", paddingLeft: "1.2rem", fontSize: "0.76rem" }}>{rec.evidence.map((e) => <li key={e.url + e.checkedAt}>{e.ok ? "✓" : "✗"} <span style={{ overflowWrap: "anywhere" }}>{e.url}</span></li>)}</ul> : null}
                          </div>
                        ) : null}
                        <div><label style={lab} htmlFor={`w-${d.id}`}>Skipping? Say why</label><input id={`w-${d.id}`} className="input" style={full} maxLength={300} value={why || rec?.skippedWhy || ""} onChange={(e) => setWhy(e.target.value)} /></div>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          {v.state === "done" && v.how !== "verified" ? <button type="button" className="btn btn-secondary" disabled={busy === d.id} onClick={() => void setStatus(d.id, "todo")}>Mark not done</button> : null}
                          {v.state !== "done" ? <button type="button" className="btn btn-primary" disabled={busy === d.id} onClick={() => void setStatus(d.id, "done")}>Mark done</button> : null}
                          {v.state === "todo" ? <button type="button" className="btn btn-secondary" disabled={busy === d.id} onClick={() => void setStatus(d.id, "doing")}>Started</button> : null}
                          {v.state !== "skipped" ? <button type="button" className="btn btn-secondary" disabled={busy === d.id || !(why || rec?.skippedWhy)?.trim()} onClick={() => void setStatus(d.id, "skipped")}>Skip</button> : <button type="button" className="btn btn-secondary" disabled={busy === d.id} onClick={() => void setStatus(d.id, "todo")}>Bring back</button>}
                          <button type="button" className="btn btn-secondary" disabled={busy === d.id} onClick={() => void setStatus(d.id, rec?.status ?? "todo")}>Save note</button>
                        </div>
                        <p style={{ margin: 0, fontSize: "0.68rem", color: "var(--text-muted)" }}>Advice reviewed {d.reviewedAt}.</p>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
