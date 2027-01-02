"use client";

// Ideal Customer Persona dashboard: the analysis sections for one persona (demographics, psychographics, market size, competitors).
// All text comes from the AI writer and is shown as plain text. Market figures are the writer's estimates, and the screen says so.

import { HEADS, sourceLine, type Competition } from "@/lib/ideal-persona/competition-shape";
import { useState } from "react";
import type { Analysis, MarketLevel, Share } from "@/lib/ideal-persona/analysis-shape";
import { ReportView } from "./report-view";

const dash = (v: string) => v || "—";

function Tile({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="ip-tile"><div className="ip-cap">{label}</div><div className="ip-tile-v">{children}</div></div>;
}

export function EstimateNote({ provider }: { provider?: string }) {
  return (
    <p className="ip-estimate" role="note">
      <b>AI estimate, not researched data.</b> Everything below is written by the AI from your answers and general knowledge. Check the market figures against a real source before you rely on them.{provider ? <span className="ip-muted"> Written by {provider}.</span> : null}
    </p>
  );
}

export function Demographics({ a }: { a: Analysis }) {
  const d = a.demographics;
  return (
    <section aria-label="Demographics analysis">
      <h3 className="ip-cap ip-sec">Demographics analysis · 7 attributes</h3>
      <div className="ip-card ip-grid-tiles">
        <Tile label="Age range">{dash(d.ageRange)}</Tile>
        <Tile label="Gender">{dash(d.gender)}</Tile>
        <Tile label="Income level">{dash(d.income)}</Tile>
        <Tile label="Minimum education level">{dash(d.education)}</Tile>
        <Tile label="Job titles">{d.jobTitles.length ? d.jobTitles.join(", ") : "—"}</Tile>
        <Tile label="Marital status">{dash(d.maritalStatus)}</Tile>
        <Tile label="Interests & hobbies">{d.interests.length ? d.interests.join(", ") : "—"}</Tile>
      </div>
    </section>
  );
}

function Block({ label, items, text }: { label: string; items?: string[]; text?: string }) {
  if (!(items && items.length) && !text) return null;
  return (
    <div className="ip-block">
      <div className="ip-cap">{label}</div>
      {text ? <p>{text}</p> : <ul>{items!.map((t, i) => <li key={i}>{t}</li>)}</ul>}
    </div>
  );
}

export function Psychographics({ a }: { a: Analysis }) {
  const p = a.psychographics;
  return (
    <section aria-label="Psychographic analysis">
      <h3 className="ip-cap ip-sec">Psychographic analysis · 13 dimensions</h3>
      <div className="ip-grid-cards">
        <article className="ip-card"><h4>Goals, motivations &amp; aspirations</h4>
          <Block label="Goals" items={p.goals} /><Block label="Motivations" items={p.motivations} /><Block label="Aspirations" items={p.aspirations} /></article>
        <article className="ip-card"><h4>Fears &amp; frustrations</h4>
          <Block label="Fears" items={p.fears} /><Block label="Frustrations" items={p.frustrations} /></article>
        <article className="ip-card"><h4>Beliefs, values &amp; attitudes</h4>
          <Block label="Beliefs" items={p.beliefs} /><Block label="Values" items={p.values} /><Block label="Attitudes" items={p.attitudes} /></article>
        <article className="ip-card"><h4>Buying triggers, risk &amp; trust</h4>
          <Block label="Buying triggers" items={p.buyingTriggers} /><Block label="Risk tolerance" text={p.riskTolerance} /><Block label="Trust factors" items={p.trustFactors} />
          <Block label="Purchase objections" items={p.purchaseObjections} /><Block label="Decision-making style" text={p.decisionStyle} /></article>
      </div>
    </section>
  );
}

export function MarketSnapshot({ a }: { a: Analysis }) {
  const m = a.market;
  return (
    <section aria-label="Market size and growth">
      <h3 className="ip-cap ip-sec">Market sizing &amp; growth snapshot</h3>
      <div className="ip-grid-kpi">
        {([["TAM · total addressable", m.tam], ["SAM · serviceable", m.sam], ["SOM · obtainable", m.som]] as const).map(([label, l]) => (
          <div className="ip-card ip-kpi" key={label}><div className="ip-cap">{label}</div><div className="ip-kpi-v">{dash(l.size)}</div><div className="ip-muted ip-kpi-n">{l.note}</div></div>
        ))}
        <div className="ip-card ip-kpi"><div className="ip-cap">CAGR · yearly growth</div><div className="ip-kpi-v">{dash(m.cagr.value)}</div><div className="ip-muted ip-kpi-n">{[m.cagr.period, m.cagr.note].filter(Boolean).join(" · ")}</div></div>
      </div>
      {m.basis && <p className="ip-muted ip-basis"><b>How this was estimated:</b> {m.basis}</p>}
    </section>
  );
}

function Bars({ title, level, rows }: { title: string; level: string; rows: Share[] }) {
  return (
    <article className="ip-card">
      <div className="ip-bars-h"><h4>{title}</h4><span className="ip-mono">{level}</span></div>
      {rows.length === 0 ? <p className="ip-muted ip-nodata">Not enough information to estimate this.</p> : rows.map((r) => (
        <div className="ip-bar" key={r.label}>
          <div className="ip-bar-l"><span>{r.label}</span><span>{r.pct}%</span></div>
          <div className="ip-bar-t" role="img" aria-label={`${r.label} ${r.pct} percent`}><div className="ip-bar-f" style={{ width: `${r.pct}%` }} /></div>
        </div>
      ))}
    </article>
  );
}

export function MarketBreakdown({ a }: { a: Analysis }) {
  const [which, setWhich] = useState<"tam" | "sam" | "som">("tam");
  const lvl: MarketLevel = a.market[which];
  const tag = `${which.toUpperCase()} · ${lvl.size || "—"}`;
  return (
    <section aria-label="TAM SAM SOM breakdown">
      <div className="ip-bars-top">
        <h3 className="ip-cap ip-sec">TAM / SAM / SOM demographic breakdown</h3>
        <div className="ip-seg" role="group" aria-label="Market level">
          {(["tam", "sam", "som"] as const).map((k) => <button key={k} className="ip-seg-b" aria-pressed={which === k} onClick={() => setWhich(k)}>{k.toUpperCase()}</button>)}
        </div>
      </div>
      <div className="ip-grid-bars">
        <Bars title="Location breakdown" level={tag} rows={lvl.location} />
        <Bars title="Gender breakdown" level={tag} rows={lvl.gender} />
        <Bars title="Age breakdown" level={tag} rows={lvl.age} />
        <Bars title="Profession breakdown" level={tag} rows={lvl.profession} />
      </div>
    </section>
  );
}

function LiveCompetition({ c }: { c: Competition }) {
  return (
    <>
      <p className="ip-muted ip-basis">{sourceLine(c)}</p>
      {HEADS.map(([key, title]) => (
        <div className="ip-stack" key={key}>
          <h3 className="ip-cap ip-sec">{title}</h3>
          {c[key].map((g) => (
            <div className="ip-card ip-table-wrap" key={`${g.label}|${g.query}`}>
              <div className="ip-pad"><b>{g.label}</b><div className="ip-muted">Searched: “{g.query}”</div>{g.takeaway && <div>{g.takeaway}</div>}</div>
              {g.rows.length === 0 ? <p className="ip-muted ip-pad">No competing business was found for this search.</p> : (
                <table className="ip-table">
                  <thead><tr><th>Competitor</th><th>Google rank</th><th>In AI Overview</th><th>What they offer</th><th>Gap to use</th></tr></thead>
                  <tbody>{g.rows.map((r) => (
                    <tr key={r.domain}>
                      <td><a href={r.url} target="_blank" rel="noopener noreferrer"><b>{r.domain}</b></a></td>
                      <td className="ip-mono">{r.rank ?? "Not in top 10"}</td><td>{r.aiCited ? "Yes" : "No"}</td><td>{dash(r.offer)}</td><td>{dash(r.gap)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              )}
            </div>
          ))}
        </div>
      ))}
    </>
  );
}

export function Competitors({ a }: { a: Analysis }) {
  const rows = a.competitors;
  const live = a.reports?.evaluation?.competition;
  return (
    <section className="ip-stack" aria-label="Competitors analysis">
      {live ? <LiveCompetition c={live} /> : <p className="ip-muted ip-basis">Audience-wise and product/service-wise competition from live searches is not in this analysis. Write it again with search data connected.</p>}
      <h3 className="ip-cap ip-sec">Competitors analysis matrix · AI estimate</h3>
      {rows.length === 0 ? <div className="ip-card ip-muted">No competitor analysis was written. Name your competitors in the Q&amp;A and write the analysis again.</div> : (
        <div className="ip-card ip-table-wrap">
          <table className="ip-table">
            <thead><tr><th>Competitor</th><th>Target segment</th><th>Core strength</th><th>Key gap / weakness</th><th>Est. pricing</th></tr></thead>
            <tbody>{rows.map((c, i) => (
              <tr key={i}>
                <td><b>{c.name}</b>{c.kind === "type" && <div className="ip-muted ip-kind">a type of competitor, not a brand</div>}</td>
                <td>{dash(c.target)}</td><td>{dash(c.strength)}</td><td>{dash(c.gap)}</td><td className="ip-mono">{dash(c.pricing)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Bullets({ title, bullets }: { title: string; bullets: string[] }) {
  return (
    <article className="ip-card">
      <h4>{title}</h4>
      <ul>{bullets.map((t, i) => <li key={i}>{t}</li>)}</ul>
    </article>
  );
}

const money = (n: number) => Math.round(n).toLocaleString("en");

/** Five years of customers, revenue, costs and profit. Profit is worked out here from revenue and costs, so the table always adds up. */
function ProjectionTable({ p }: { p: NonNullable<NonNullable<Analysis["evaluation"]>["projection"]> }) {
  return (
    <article className="ip-card" aria-label="Five-year projection">
      <h4>Five-year financial projection{p.currency ? ` (${p.currency})` : ""}</h4>
      <p className="ip-muted ip-basis">An estimate from the AI, not a forecast from real figures. Replace its assumptions with your own numbers.</p>
      <div className="ip-table-wrap">
        <table className="ip-table">
          <thead><tr><th>Year</th><th>Customers</th><th>Revenue</th><th>Costs</th><th>Profit</th></tr></thead>
          <tbody>{p.years.map((y) => (
            <tr key={y.year}><td>Year {y.year}</td><td className="ip-mono">{money(y.customers)}</td><td className="ip-mono">{money(y.revenue)}</td><td className="ip-mono">{money(y.costs)}</td><td className="ip-mono">{money(y.revenue - y.costs)}</td></tr>
          ))}</tbody>
        </table>
      </div>
      {p.assumptions.length > 0 && <><div className="ip-cap" style={{ marginTop: 12 }}>What it assumes</div><ul>{p.assumptions.map((t, i) => <li key={i}>{t}</li>)}</ul></>}
    </article>
  );
}

export function IdeaEvaluation({ a }: { a: Analysis }) {
  if (a.reports?.evaluation) return <ReportView report={a.reports.evaluation} kind="evaluation" title="Idea evaluation · an entrepreneur's opinion" />;
  const e = a.evaluation;
  if (!e) return <MissingPart name="Idea evaluation" />;
  return (
    <section aria-label="Idea evaluation">
      <h3 className="ip-cap ip-sec">Idea evaluation · an entrepreneur&apos;s opinion</h3>
      <p className="ip-muted ip-basis">Written from general knowledge. The AI cannot browse the web or read articles, so competitor names and any website addresses must be checked before you rely on them.</p>
      <div className="ip-stack">
        {e.sections.map((s) => <Bullets key={s.key} title={s.title} bullets={s.bullets} />)}
        {e.projection && <ProjectionTable p={e.projection} />}
      </div>
    </section>
  );
}

export function MarketReport({ a }: { a: Analysis }) {
  return a.reports?.market ? <ReportView report={a.reports.market} kind="market" title="Market growth and industry trends" /> : null;
}

export function CustomerVoice({ a }: { a: Analysis }) {
  if (a.reports?.voice) return <ReportView report={a.reports.voice} kind="voice" title="The customer in their own words" />;
  const v = a.voice;
  if (!v) return <MissingPart name="In their own words" />;
  return (
    <section aria-label="In their own words">
      <h3 className="ip-cap ip-sec">The customer in their own words</h3>
      <p className="ip-muted ip-basis">The AI answers as this persona. These are plausible views to test with real customers, not things real customers said.</p>
      <div className="ip-grid-cards">{v.sections.map((s) => <Bullets key={s.key} title={s.title} bullets={s.bullets} />)}</div>
    </section>
  );
}

function MissingPart({ name }: { name: string }) {
  return <section className="ip-card ip-muted" aria-label={name}>{name} was not part of this analysis, which was written before it existed. Write the analysis again to add it.</section>;
}
