"use client";

// Ideal Customer Persona dashboard (Profile View): the personas on the left, the chosen persona's analysis in the middle, and the
// go-to-market panel on the right. A persona with no deep analysis yet shows a button to write it (it costs credits).

import { useState, type ReactNode } from "react";
import type { Persona, PersonaSet } from "@/lib/ideal-persona/persona";
import type { FeedbackInput } from "@/lib/ideal-persona/feedback-shape";
import { CalendarForm, CalendarReport, RewriteForm, RewriteList, type CalendarControl, type RewriteControl } from "./icp-calendar";
import { FeedbackForm, FeedbackReport } from "./icp-feedback";
import { GtmPanel } from "./icp-gtm";
import type { LibraryCard } from "./icp-library";
import { Competitors, CustomerVoice, Demographics, EstimateNote, IdeaEvaluation, MarketBreakdown, MarketReport, MarketSnapshot, Psychographics } from "./icp-sections";
import { PersonaThumbDownload } from "./persona-thumb";

const VIEWS = [["overview", "Full overview"], ["demographics", "Demographics"], ["psychographics", "Psychographics"], ["market", "TAM / SAM / SOM / CAGR"], ["competitors", "Competitors"], ["evaluation", "Idea evaluation"], ["voice", "In their words"], ["feedback", "Feedback analysis"], ["calendar", "Content calendar"]] as const;
type View = (typeof VIEWS)[number][0];

function Section({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="ip-block">
      <div className="ip-cap">{title}</div>
      <ul>{items.map((t, i) => <li key={i}>{t}</li>)}</ul>
    </div>
  );
}

/** The persona the writer made first: who they are, what they want, and the messaging. */
export function PersonaCard({ p, n }: { p: Persona; n: number }) {
  const d = p.demographics;
  const facts = [["Age", d.age], ["Role", d.role], ["Income", d.income], ["Location", d.location], ["Household", d.household]].filter(([, v]) => v);
  return (
    <article className="ip-card" aria-label={`Persona ${n}: ${p.name}`}>
      <div className="ip-pc-thumb"><PersonaThumbDownload p={p} /></div>
      <div className="ip-cap">Persona {n}</div>
      <h3 className="ip-pc-name">{p.name}</h3>
      {p.tagline && <div className="ip-muted ip-pc-tag">&ldquo;{p.tagline}&rdquo;</div>}
      <p className="ip-pc-who">{p.whoTheyAre}</p>
      {facts.length > 0 && <div className="ip-chips">{facts.map(([k, v]) => <span key={k} className="ip-chip">{k}: {v}</span>)}</div>}
      <Section title="What they want" items={p.goals} />
      <Section title="What frustrates them" items={p.pains} />
      <Section title="What makes them look now" items={p.triggers} />
      <Section title="What holds them back" items={p.objections} />
      <Section title="Where to reach them" items={p.channels} />
      {p.messaging.headline && <div className="ip-headline"><div className="ip-cap">Headline to try</div><div>{p.messaging.headline}</div></div>}
      <Section title="Message angles" items={p.messaging.hooks} />
      <Section title="Proof they need to see" items={p.messaging.proof} />
      <Section title="Do not say" items={p.messaging.avoid} />
      <Section title="Not a good fit" items={p.notAFit} />
    </article>
  );
}

interface Props {
  set: PersonaSet;
  index: number;
  cards: LibraryCard[];
  onSelect: (c: LibraryCard) => void;
  /** The buttons above the analysis (new persona, copy, delete). */
  actions: ReactNode;
  analysing: boolean;
  analysisPrice: number;
  balance: number | null;
  onAnalyse: () => void;
  feedbackBusy: boolean;
  feedbackPrice: number;
  feedbackError: string;
  onFeedback: (answers: FeedbackInput) => void;
  calendar: CalendarControl;
  rewrite: RewriteControl;
}

export function IcpDashboard({ set, index, cards, onSelect, actions, analysing, analysisPrice, balance, onAnalyse, feedbackBusy, feedbackPrice, feedbackError, onFeedback, calendar, rewrite }: Props) {
  const [view, setView] = useState<View>("overview");
  const [gtmOpen, setGtmOpen] = useState(true);
  const p = set.personas[index] ?? set.personas[0];
  const a = p.analysis;
  const cost = `${analysisPrice} credit${analysisPrice === 1 ? "" : "s"}`;
  const show = (v: View) => view === "overview" || view === v;
  // The two reports need the whole width: on their own tabs the side panels step aside
  const asking = view === "feedback" || view === "calendar";
  const reading = asking || Boolean(view === "market" ? a?.reports?.market : (view === "evaluation" || view === "voice") && a?.reports);

  return (
    <section className={`ip-dash${reading ? " ip-dash-read" : gtmOpen ? "" : " ip-dash-solo"}`} aria-label="Profile View">
      <nav className="ip-sel" aria-label="Personas">
        <div className="ip-cap">ICP selector · {cards.length} profile{cards.length === 1 ? "" : "s"}</div>
        {cards.map((c) => {
          const here = c.setId === set.id && c.index === index;
          return (
            <button key={`${c.setId}-${c.index}`} className="ip-sel-i" aria-current={here ? "true" : undefined} onClick={() => onSelect(c)}>
              <span className="ip-cap">{c.business}</span>
              <strong>{c.name}</strong>
              <span className="ip-muted">{[c.age, c.role].filter(Boolean).join(" · ")}</span>
            </button>
          );
        })}
      </nav>

      <div className="ip-main">
        <header className="ip-dash-h">
          <div className="ip-grow">
            <div className="ip-cap">{set.input.businessName} · {set.input.market}{set.input.segment ? ` · ${set.input.segment}` : ""}</div>
            <h2 className="ip-h2">{p.name}</h2>
            {p.tagline && <div className="ip-muted">&ldquo;{p.tagline}&rdquo;</div>}
          </div>
          <div className="ip-actions">
            {!gtmOpen && <button className="ip-ghost" onClick={() => setGtmOpen(true)}>GTM panel</button>}
            {actions}
          </div>
        </header>

        <div className="ip-views" role="tablist" aria-label="Dashboard sections">
          {VIEWS.map(([k, label]) => <button key={k} role="tab" className="ip-vtab" aria-selected={view === k} onClick={() => setView(k)}>{label}</button>)}
        </div>

        {(view === "overview") && <PersonaCard p={p} n={index + 1} />}

        {a ? (
          <>
            {!asking && <EstimateNote provider={a.provider} />}
            {view === "calendar" && <CalendarForm key={`${set.id}-${index}`} set={set} persona={p} balance={balance} {...calendar} />}
            {view === "calendar" && <RewriteForm key={`rw-${set.id}-${index}`} persona={p} balance={balance} {...rewrite} />}
            {view === "calendar" && <RewriteList rewrites={p.rewrites ?? []} />}
            {view === "feedback" && <FeedbackForm key={`${set.id}-${index}`} set={set} persona={p} busy={feedbackBusy} price={feedbackPrice} balance={balance} error={feedbackError} onSubmit={onFeedback} />}
            {show("demographics") && <Demographics a={a} />}
            {show("psychographics") && <Psychographics a={a} />}
            {/* A market report replaces the older estimate cards, whose figures would not match it */}
            {show("market") && !a.reports?.market && <><MarketSnapshot a={a} /><MarketBreakdown a={a} /></>}
            {show("competitors") && <Competitors a={a} />}
            {!asking && <div className="ip-redo">
              <button className="ip-ghost" disabled={analysing} onClick={onAnalyse}>{analysing ? "Writing the analysis…" : `Write the analysis again (${cost})`}</button>
            </div>}
          </>
        ) : (
          <section className="ip-card ip-pending" aria-label="Deep analysis" aria-busy={analysing}>
            {view === "calendar" && <p role="note">The content calendar uses the psychographics from the deep analysis, so write that first.</p>}
            {view === "feedback" && <p role="note">The feedback analysis is based on the deep analysis, so write that first.</p>}
            <h3>{analysing ? "Writing the deep analysis…" : "The deep analysis is not written yet"}</h3>
            <p className="ip-muted">{analysing
              ? "The AI is working out who this customer is, what moves them, the market size, the competitors and your selling points. This can take a few minutes, because the idea evaluation searches the web. You can stay on this page."
              : "It adds demographics, 13 psychographic dimensions, market size with a TAM, SAM and SOM breakdown, competitors, an entrepreneur's evaluation of the idea (written with web search, with sources, and a five-year projection), the customer in their own words, and go-to-market copy (selling points, a landing page outline and a video sales letter script)."}</p>
            <button className="ip-btn" disabled={analysing || (balance !== null && balance < analysisPrice)} onClick={onAnalyse}>{analysing ? "Writing…" : `Write the analysis (${cost})`}</button>
            {balance !== null && balance < analysisPrice && <p className="ip-muted">You have {balance} credit{balance === 1 ? "" : "s"}. Add credits to write it.</p>}
          </section>
        )}
        {view === "overview" && a && !p.feedback && (
          <section className="ip-card" aria-label="Feedback analysis not written">
            <h4>Feedback analysis</h4>
            <p className="ip-muted">{feedbackBusy ? "Writing your feedback…" : "Not written yet. Get feedback as this customer and as a fellow serial entrepreneur."}</p>
            <button className="ip-ghost" onClick={() => setView("feedback")}>Open the prompt and questions</button>
          </section>
        )}
        {view === "overview" && set.assumptions.length > 0 && (
          <div className="ip-card ip-assume">
            <h4>What we assumed</h4>
            <p className="ip-muted">You did not say these, so the writer guessed. Check each one against your real customers.</p>
            <ul>{set.assumptions.map((t, i) => <li key={i}>{t}</li>)}</ul>
          </div>
        )}
      </div>

      {a && (show("evaluation") || show("voice") || (show("market") && a.reports?.market) || (view === "feedback" && p.feedback) || (view === "calendar" && p.calendar)) && (
        <div className="ip-wide">
          {show("market") && <MarketReport a={a} />}
          {show("evaluation") && <IdeaEvaluation a={a} />}
          {show("voice") && <CustomerVoice a={a} />}
          {show("feedback") && p.feedback && <FeedbackReport feedback={p.feedback} />}
          {view === "calendar" && p.calendar && <CalendarReport calendar={p.calendar} />}
        </div>
      )}

      {gtmOpen && !reading && <GtmPanel gtm={a?.gtm ?? null} name={p.name} onClose={() => setGtmOpen(false)} />}
    </section>
  );
}
