// A report the AI wrote in Markdown (the idea evaluation, the customer in their own words), presented like the public audit report: a bold
// cover, numbered sections, hard-edged cards, score bars and market cards. Built as React elements from the parsed tree
// (lib/ideal-persona/markdown.ts and report-layout.ts), never as HTML. Links open in a new tab. A note says whether the writer searched
// the web; the pages it cites are listed at the end.

import { useId, type ReactNode } from "react";
import type { Report } from "@/lib/ideal-persona/analysis-shape";
import { type Block, type Inline, parseMarkdown } from "@/lib/ideal-persona/markdown";
import { layoutReport, marketCards, overallScore, type Part, scoreRows, type Series, type Table, yearSeries } from "@/lib/ideal-persona/report-layout";
import { REPORT_CSS } from "./report-styles";

function Inl({ nodes }: { nodes: Inline[] }): ReactNode {
  return nodes.map((n, i) => {
    if (n.t === "text") return n.v;
    if (n.t === "b") return <strong key={i}><Inl nodes={n.c} /></strong>;
    if (n.t === "i") return <em key={i}><Inl nodes={n.c} /></em>;
    if (n.t === "code") return <code key={i}>{n.v}</code>;
    return <a key={i} href={n.href} target="_blank" rel="noopener noreferrer nofollow"><Inl nodes={n.c} /></a>;
  });
}

const barColor = (score: number) => (score >= 8 ? "var(--g)" : score >= 6 ? "var(--y)" : "var(--r)");
const Bar = ({ pct, color }: { pct: number; color: string }) => <div className="irp-bar" aria-hidden="true"><div className="irp-fill" style={{ width: `${Math.max(2, Math.min(100, pct))}%`, background: color }} /></div>;

function PlainTable({ t }: { t: Table }) {
  return (
    <div className="irp-table">
      <table>
        <thead><tr>{t.head.map((c, j) => <th key={j}><Inl nodes={c} /></th>)}</tr></thead>
        <tbody>{t.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}><Inl nodes={c} /></td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

/** The worked-out figure written in the unit the report used, so the two can be compared at a glance. */
const sameUnit = (n: number, said: string) => (/crore|\bcr\b/i.test(said) ? `${(n / 1e7).toLocaleString("en-IN")} Crore` : /lakh/i.test(said) ? `${(n / 1e5).toLocaleString("en-IN")} Lakh` : Math.round(n).toLocaleString("en-IN"));

/** Revenue and profit year by year on one scale, so their bars can be compared. A loss is red. */
function YearChart({ series }: { series: Series[] }) {
  if (!series.length) return null;
  const max = Math.max(...series.flatMap((s) => s.points.map((p) => Math.abs(p.value))));
  const color = (i: number, v: number) => (v < 0 ? "var(--r)" : /profit/i.test(series[i].label) ? "var(--g)" : "var(--y)");
  return (
    <div className="irp-card irp-chart">
      <div className="irp-row-h">{series.map((s) => s.label).join(" and ")} by year</div>
      {series[0].points.map((point, y) => (
        <div className="irp-chart-year" key={point.label}>
          {series.map((s, i) => (
            <div className="irp-year" key={s.label}>
              <span>{i === 0 ? point.label : ""}</span>
              <Bar pct={(Math.abs(s.points[y].value) / max) * 100} color={color(i, s.points[y].value)} />
              <b>{series.length > 1 ? `${/profit/i.test(s.label) ? "Profit" : "Revenue"} ` : ""}{s.points[y].text}</b>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function TableView({ t }: { t: Table }) {
  const scores = scoreRows(t);
  if (scores) return (
    <div className="irp-card">
      {scores.map((s) => (
        <div className="irp-score-row" key={s.label}>
          <div className="irp-row-h"><span>{s.label}</span><span className="irp-status" style={{ background: barColor(s.score) }}>{s.score}/10</span></div>
          <Bar pct={s.score * 10} color={barColor(s.score)} />
        </div>
      ))}
    </div>
  );
  const market = marketCards(t);
  if (market) return (
    <div className="irp-market">
      {market.map((m) => (
        <div className="irp-card irp-market-card" key={m.key}>
          <span className="irp-badge">{m.key}</span>
          <div className="irp-big">{m.value}</div>
          {m.details.map((d) => <p key={d.label}><b>{d.label}:</b> {d.text}</p>)}
          {m.mismatch !== null && <p className="irp-check" role="note">Check this: customers × yearly spend gives {sameUnit(m.mismatch, m.value)}, not the figure above.</p>}
        </div>
      ))}
    </div>
  );
  if (t.head.length === 2 && t.head[0].some((n) => n.t === "text" && /risk/i.test(n.v))) return (
    <div className="irp-grid">
      {t.rows.map((r, i) => (
        <div className="irp-card irp-risk" key={i}>
          <span className="irp-ico" aria-hidden="true">!</span>
          <div><b><Inl nodes={r[0] ?? []} /></b><p><Inl nodes={r[1] ?? []} /></p></div>
        </div>
      ))}
    </div>
  );
  return (
    <>
      <PlainTable t={t} />
      <YearChart series={yearSeries(t)} />
    </>
  );
}

function Blocks({ blocks }: { blocks: Block[] }): ReactNode {
  return blocks.map((b, i) => {
    switch (b.t) {
      case "h": return <h4 key={i}><Inl nodes={b.c} /></h4>;
      case "p": return <p key={i} className="irp-p"><Inl nodes={b.c} /></p>;
      case "quote": return <blockquote key={i}><Inl nodes={b.c} /></blockquote>;
      case "hr": return null;
      case "list": {
        const Tag = b.ordered ? "ol" : "ul";
        // Points that each start with a bold name are drawn as cards, two to a row
        const cards = b.items.length > 1 && b.items.every((it) => it.c[0]?.t === "b");
        return <Tag key={i} className={cards ? "irp-points" : "irp-list"}>{b.items.map((it, j) => <li key={j}><Inl nodes={it.c} />{it.sub.length > 0 && <Blocks blocks={it.sub} />}</li>)}</Tag>;
      }
      case "table": return <TableView key={i} t={b} />;
    }
  });
}

const isShort = (p: Part) => p.blocks.every((b) => b.t === "list" || b.t === "p");
const isCaution = (p: Part) => (p.title ?? []).some((n) => n.t === "text" && /caution|warning/i.test(n.v));

/** Subsections side by side when neighbours are short lists (segments, revenue models, phases); one under another when they hold tables. */
function Parts({ parts, tone }: { parts: Part[]; tone: string }) {
  const runs: { tiles: boolean; parts: Part[] }[] = [];
  for (const p of parts) {
    const last = runs[runs.length - 1];
    if (last && isShort(p) && isShort(last.parts[0])) { last.tiles = true; last.parts.push(p); }
    else runs.push({ tiles: false, parts: [p] });
  }
  return runs.map((run, i) => (
    <div key={i} className={run.tiles ? "irp-tiles" : "irp-stack"}>
      {run.parts.map((p, j) => (
        <div className={run.tiles || isCaution(p) ? `irp-card irp-tile${isCaution(p) ? " irp-caution" : ""}` : "irp-part"} key={j}>
          <h4 className={`irp-part-h irp-${tone}`}><Inl nodes={p.title!} /></h4>
          <Blocks blocks={p.blocks} />
        </div>
      ))}
    </div>
  ));
}

/** What the person should know about where the report's facts come from. */
function Basis({ r, kind }: { r: Report; kind: keyof typeof KINDS }) {
  if (kind === "calendar") return <p className="ip-basis irp-basis">Drafts written by the AI from your details. Read each post, fill in anything in square brackets and check claims before you publish.</p>;
  if (kind === "voice") return <p className="irp-basis">The AI answers as this customer. These are plausible views to test with real customers, not things real customers said.</p>;
  return r.searched
    ? <p className="irp-basis"><b>Written with web search.</b> The AI searched the web for this report; the pages it used are listed at the end. Open the sources to check a figure before you rely on it, and treat {kind === "evaluation" ? "the five-year projection" : "the advice"} as an estimate.</p>
    : <p className="irp-basis"><b>Written without web search.</b> The AI could not search the web for this report, so competitor names and market figures come from its general knowledge. Check them against a real source before you rely on them.</p>;
}

const KINDS = {
  evaluation: ["Idea evaluation", "ICP business evaluation"],
  voice: ["In their own words", "ICP customer voice"],
  market: ["Market growth and industry trends", "ICP market report"],
  feedback: ["Feedback analysis", "ICP feedback analysis"],
  calendar: ["Content calendar", "ICP content calendar"],
} as const;

export function ReportView({ report, kind, title }: { report: Report; kind: keyof typeof KINDS; title: string }) {
  const layout = layoutReport(parseMarkdown(report.markdown));
  const score = kind === "evaluation" || kind === "feedback" ? overallScore(layout) : null;
  const id = useId();
  const [head, ...rest] = (layout.title || title).split(":");
  const go = (n: number) => document.getElementById(`${id}-${n}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  return (
    <section aria-label={KINDS[kind][0]} className="irp">
      <style>{REPORT_CSS}</style>
      <header className="irp-hero">
        <span className="irp-tag"><span aria-hidden="true">⚡</span><span>{KINDS[kind][1]}</span></span>
        <h2 className="irp-h1"><span className="irp-mark">{head}</span>{rest.length > 0 && <span className="irp-biz">{rest.join(":").trim()}</span>}</h2>
        <div className="irp-meta">
          {score !== null && <span className="irp-score"><b>{score}<small>/ 10</small></b><span>Overall score<br />The AI&apos;s own judgment</span></span>}
          <span className="irp-pill">{layout.sections.length} sections</span>
          {report.searched && <span className="irp-pill irp-pill-g">{report.sources.length} web sources</span>}
        </div>
        <Basis r={report} kind={kind} />
        {layout.sections.length > 1 && (
          <nav className="irp-toc" aria-label="Report sections">
            {layout.sections.map((s, i) => <button type="button" key={i} onClick={() => go(i)}>{i + 1}. {s.title}</button>)}
          </nav>
        )}
      </header>

      <div className="ip-md irp-body">
        <Blocks blocks={layout.intro} />
        {layout.sections.map((s, i) => (
          <div key={i} id={`${id}-${i}`} className="irp-sec">
            <h3 className="irp-sec-h"><span className={`irp-sec-n irp-bg-${s.tone}`}>{i + 1}</span><span className="irp-sec-t">{s.title}</span></h3>
            {s.lead.length > 0 && <div className="irp-lead"><Blocks blocks={s.lead} /></div>}
            <Parts parts={s.parts} tone={s.tone} />
          </div>
        ))}
      </div>

      {report.sources.length > 0 && (
        <div className="irp-card ip-sources">
          <div className="irp-row-h">Sources ({report.sources.length})</div>
          <ol>{report.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer nofollow">{s.title}</a></li>)}</ol>
        </div>
      )}
    </section>
  );
}
