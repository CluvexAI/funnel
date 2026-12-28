"use client";

// The full audit for the reseller: five scored sections with every check (including ones that could not be measured),
// the keywords the website targets, and a content/page table. Details sit in <details> so the page stays scannable on a phone.

import type { Audit } from "@/lib/ai-audit/store";
import type { Check } from "@/lib/ai-audit/deep";
import { buildPlan, compareTable } from "@/lib/ai-audit/plan";
import { SECTION_LABEL, SECTION_ORDER } from "@/lib/ai-audit/deep-meta";

const h = { fontSize: "0.9rem", fontWeight: 700, margin: 0 } as const;
const tone = (n: number) => (n >= 65 ? "var(--green-400)" : n >= 40 ? "var(--yellow-400)" : "var(--red-400)");
const MARK: Record<Check["status"], [string, string, string]> = { pass: ["✓", "var(--green-400)", "Pass"], warn: ["!", "var(--yellow-400)", "Needs work"], fail: ["✕", "var(--red-400)", "Problem"], unknown: ["?", "var(--text-muted)", "Not measured"] };

const VERDICT = { ahead: ["Ahead", "var(--green-400)"], behind: ["Behind", "var(--red-400)"], even: ["Even", "var(--yellow-400)"], unknown: ["", "inherit"] } as const;

function CompareAndPlan({ audit }: { audit: Audit }) {
  const b = audit.business, g = audit.signals?.gbp?.found ? audit.signals.gbp : null;
  const rating = g?.rating ?? b.rating ?? null, reviews = g?.reviews ?? b.reviews ?? null;
  const rivals = audit.competitors ?? [];
  const t = rivals.length ? compareTable({ name: b.name, rating, reviews, website: b.website, fame: audit.fame ?? audit.scores.overall, metrics: audit.metrics ?? null, mapsPosition: audit.signals?.ranks?.length ? (audit.signals.ranks[0].position ?? null) : undefined }, rivals) : null;
  const plan = buildPlan(audit.deep, audit.signals, rivals, rating, reviews);
  const cols = [["d30", "First 30 days"], ["d60", "Days 31–60"], ["d90", "Days 61–90"]] as const;
  return (
    <>
      {t ? (
        <div className="card" style={{ marginBottom: "0.9rem", overflowX: "auto" }}>
          <h3 style={{ ...h, marginBottom: "0.5rem" }}>You vs competitors</h3>
          <table style={{ width: "100%", fontSize: "0.75rem", borderCollapse: "collapse", minWidth: 460 }}>
            <thead><tr style={{ textAlign: "left", color: "var(--text-muted)" }}><th scope="col">Measure</th>{t.names.map((nm, i) => <th scope="col" key={nm + i}>{i === 0 ? "You" : nm}</th>)}<th scope="col">Verdict</th></tr></thead>
            <tbody>{t.rows.map((r) => { const v = VERDICT[r.verdict]; return <tr key={r.label} style={{ borderTop: "1px solid var(--border)" }}><th scope="row" style={{ textAlign: "left", padding: "0.35rem 0.4rem 0.35rem 0" }}>{r.label}</th><td style={{ fontWeight: 700 }}>{r.you}</td>{r.others.map((o, i) => <td key={i}>{o}</td>)}<td style={{ color: v[1], fontWeight: 700 }}>{v[0]}</td></tr>; })}</tbody>
          </table>
        </div>
      ) : null}
      {cols.some(([k]) => plan[k].length) ? (
        <div className="card" style={{ marginBottom: "0.9rem" }}>
          <h3 style={{ ...h, marginBottom: "0.5rem" }}>30-60-90 day plan</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.9rem" }}>
            {cols.map(([k, title]) => plan[k].length ? (
              <div key={k}><div style={{ fontSize: "0.7rem", letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--text-muted)", marginBottom: 4 }}>{title}</div>
                <ol style={{ margin: 0, paddingLeft: "1.1rem", fontSize: "0.78rem", lineHeight: 1.45, display: "grid", gap: 6 }}>{plan[k].map((it) => <li key={it.title}><b>{it.title}</b><div style={{ color: "var(--text-secondary)" }}>{it.why}</div></li>)}</ol>
              </div>
            ) : null)}
          </div>
        </div>
      ) : null}
    </>
  );
}

export function DeepSections({ audit }: { audit: Audit }) {
  const d = audit.deep;
  if (!d && audit.depth === "quick") return <><CompareAndPlan audit={audit} /></>;
  if (!d) return <><CompareAndPlan audit={audit} /><div className="card" style={{ marginBottom: "0.9rem" }}><p style={{ margin: 0, fontSize: "0.8rem", color: "var(--text-muted)" }}>This audit was made before the full website audit existed. Run a new audit to get the technical, SEO, AI-search and Google profile sections.</p></div></>;
  return (
    <>
      <CompareAndPlan audit={audit} />
      <div className="card" style={{ marginBottom: "0.9rem" }}>
        <h3 style={h}>Full audit · {d.tradeLabel}</h3>
        {audit.depth === "quick" ? <p role="note" style={{ fontSize: "0.78rem", color: "var(--text-secondary)", margin: "0.25rem 0 0.75rem" }}>Quick audit: the website crawl, technical, SEO, AI-search and Google ranking checks were skipped. Run a Deep audit for the full report.</p> : null}
        {audit.measured ? <p style={{ fontSize: "0.7rem", color: "var(--text-muted)", margin: "0 0 0.5rem" }}>Agency only: website crawl {Math.round(audit.measured.crawlMs / 1000)}s, DataForSEO {Math.round(audit.measured.seoMs / 1000)}s{audit.measured.seoCostUsd != null ? ` ($${audit.measured.seoCostUsd})` : ""}, whole audit {Math.round(audit.measured.totalMs / 1000)}s.</p> : null}
        <p style={{ fontSize: "0.75rem", color: "var(--text-muted)", margin: "0.25rem 0 0.75rem" }}>
          {d.site.pagesRead ? `Read ${d.site.pagesRead} page${d.site.pagesRead === 1 ? "" : "s"}${d.site.moreThanRead ? " (the site has more)" : ""}${d.site.speed?.performance != null ? ` · Google speed score ${d.site.speed.performance}/100` : ""}.` : "No website pages could be read."}
        </p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: "0.6rem" }}>
          {SECTION_ORDER.map((k) => { const s = d.sections[k]; return (
            <div key={k} style={{ border: "1px solid var(--border)", borderRadius: 8, padding: "0.6rem 0.7rem" }}>
              <div style={{ fontSize: "0.65rem", letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--text-muted)" }}>{SECTION_LABEL[k]}</div>
              <div style={{ fontSize: "1.4rem", fontWeight: 800, color: s.score == null ? "var(--text-muted)" : tone(s.score) }}>{s.score == null ? "—" : s.score}</div>
            </div>
          ); })}
        </div>
      </div>
      {SECTION_ORDER.map((k) => {
        const s = d.sections[k];
        if (!s.checks.length) return null;
        const order: Record<string, number> = { fail: 0, warn: 1, unknown: 2, pass: 3 };
        const checks = [...s.checks].sort((a, b) => order[a.status] - order[b.status]);
        return (
          <details key={k} className="card" style={{ marginBottom: "0.9rem" }} open={s.checks.some((c) => c.status === "fail")}>
            <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: "0.9rem" }}>{SECTION_LABEL[k]}{s.score != null ? ` · ${s.score}/100` : ""}</summary>
            <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)", margin: "0.5rem 0" }}>{d.notes[k]}</p>
            {k === "gmb" && d.gmbe?.note ? <p role="note" style={{ fontSize: "0.78rem", color: "var(--text-secondary)", margin: "0 0 0.5rem" }}>{d.gmbe.note}</p> : null}
            {checks.map((c) => { const m = MARK[c.status]; return (
              <div key={c.id} style={{ display: "flex", gap: "0.6rem", padding: "0.5rem 0", borderTop: "1px solid var(--border)" }}>
                <span role="img" aria-label={m[2]} style={{ flex: "none", width: 20, height: 20, borderRadius: 99, background: m[1], color: "#000", fontWeight: 800, fontSize: "0.7rem", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{m[0]}</span>
                <div style={{ fontSize: "0.8rem", lineHeight: 1.45 }}>
                  <b>{c.label}</b>{c.source ? <span style={{ marginLeft: 8, fontSize: "0.68rem", padding: "1px 7px", borderRadius: 99, border: "1px solid var(--border)", color: "var(--text-secondary)", fontWeight: 600 }}>{c.source}</span> : null}
                  <div style={{ color: "var(--text-secondary)" }}>{c.detail}</div>
                  {c.fix && c.status !== "pass" ? <div style={{ color: "var(--text-primary)", marginTop: 2 }}>Fix: {c.fix}</div> : null}
                </div>
              </div>
            ); })}
          </details>
        );
      })}
      {d.keywords.length ? (
        <div className="card" style={{ marginBottom: "0.9rem" }}>
          <h3 style={{ ...h, marginBottom: "0.5rem" }}>Website keywords</h3>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
            {d.keywords.map((k) => <span key={k.term} className="badge badge-neutral" style={{ fontSize: "0.7rem" }}>{k.term}{k.inTitle ? " · title" : ""}{k.inH1 ? " · H1" : ""}{k.position ? ` · Google #${k.position}` : ""}</span>)}
          </div>
        </div>
      ) : null}
      {d.pages.length ? (
        <details className="card" style={{ marginBottom: "0.9rem" }}>
          <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: "0.9rem" }}>Pages read ({d.pages.length})</summary>
          <div style={{ overflowX: "auto", marginTop: "0.5rem" }}>
            <table style={{ width: "100%", fontSize: "0.75rem", borderCollapse: "collapse", minWidth: 480 }}>
              <thead><tr style={{ textAlign: "left", color: "var(--text-muted)" }}><th>Page</th><th>Status</th><th>Words</th><th>Issues</th></tr></thead>
              <tbody>{d.pages.map((p) => <tr key={p.path} style={{ borderTop: "1px solid var(--border)" }}><td style={{ padding: "0.35rem 0.4rem 0.35rem 0", wordBreak: "break-all" }}>{p.path}</td><td>{p.status || "—"}</td><td>{p.words}</td><td>{p.issues.join(", ") || "—"}</td></tr>)}</tbody>
            </table>
          </div>
        </details>
      ) : null}
    </>
  );
}
