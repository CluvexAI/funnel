"use client";

// "AI Persona Q&A Agent": the agent asks the questions one at a time, you answer in your own words (or tap a suggestion), and when it has
// enough it writes ONE persona. The panel on the right shows what the agent has so far: your answers, then the persona itself.
// The questions and answers are the form: nothing is made up for you, and nothing is sent until you choose Create persona.

import { useEffect, useRef, useState } from "react";
import type { Persona } from "@/lib/ideal-persona/persona";
import { checkFeedbackInput, startingAnswers } from "@/lib/ideal-persona/feedback-shape";
import { BUSINESS_KEYS, emptyAnswers, problemWith, QUESTIONS, toPayload, type Answers } from "@/lib/ideal-persona/questions";
import { isNonAnswer } from "@/lib/ideal-persona/text";
import { CalendarPromptPreview, FeedbackPromptPreview, MarketPromptPreview, PromptPreview } from "./icp-prompts";
import { PersonaThumbDownload } from "./persona-thumb";

export interface QaProps {
  price: number;
  /** What the deep analysis and the feedback that follow the persona cost. */
  analysisPrice: number;
  feedbackPrice: number;
  balance: number | null;
  busy: boolean;
  error: string;
  latest: Persona | null;
  /** Make the persona from these answers. */
  onCreate: (a: Answers) => void;
  /** The answers to start from: bumped when the person starts a new persona. */
  resetKey: number;
}

export function IcpQa({ price, analysisPrice, feedbackPrice, balance, busy, error, latest, onCreate, resetKey }: QaProps) {
  const [answers, setAnswers] = useState<Answers>(emptyAnswers);
  const [skipped, setSkipped] = useState<Set<number>>(new Set());
  const [step, setStep] = useState(0);
  const [text, setText] = useState("");
  const [nudge, setNudge] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const q = QUESTIONS[step];
  const finished = step >= QUESTIONS.length;

  // A new persona: the business stays (questions 1 to 3 are not asked again), the rest starts over. It runs only when resetKey really
  // changes: React runs effects twice on mount in development, and that must not look like "start a new persona".
  const seen = useRef(resetKey);
  useEffect(() => {
    if (seen.current === resetKey) return;
    seen.current = resetKey;
    setAnswers((a) => { const next = emptyAnswers(); for (const k of BUSINESS_KEYS) next[k] = a[k]; return next; });
    setSkipped(new Set()); setText(""); setNudge("");
    setStep(BUSINESS_KEYS.length);
  }, [resetKey]);

  useEffect(() => { log.current?.scrollTo?.({ top: log.current.scrollHeight }); }, [step, busy, latest]);
  useEffect(() => { if (!finished) input.current?.focus({ preventScroll: true }); }, [step, finished]);

  function answer(raw: string) {
    if (!q) return;
    const msg = problemWith(q, raw);
    if (msg) { setNudge(msg); return; }
    setNudge("");
    // "don't know" on an optional question counts as skipped: it is not sent to the AI as if it were a fact
    if (isNonAnswer(raw)) { skip(); return; }
    setAnswers((a) => ({ ...a, [q.key]: raw.replace(/\s+/g, " ").trim().slice(0, q.max) }));
    setSkipped((s) => { const n = new Set(s); n.delete(step); return n; });
    setText(""); setStep(step + 1);
  }
  function skip() { if (!q || q.required) return; setNudge(""); setAnswers((a) => ({ ...a, [q.key]: "" })); setSkipped((s) => new Set(s).add(step)); setText(""); setStep(step + 1); }
  function back() { if (step === 0) return; const prev = QUESTIONS[step - 1]; setNudge(""); setText(answers[prev.key]); setStep(step - 1); }

  /** An answer already given (not skipped, not one still ahead of the question being asked). */
  const shown = (key: keyof Answers) => (QUESTIONS.findIndex((t) => t.key === key) < step && !skipped.has(QUESTIONS.findIndex((t) => t.key === key)) ? answers[key] : "");
  const cost = price;
  const meta = balance === null ? "Not metered for the agency" : `${cost} credit${cost === 1 ? "" : "s"} · ${balance} left`;
  // The feedback follows by itself when everything it needs was answered
  const feedbackReady = checkFeedbackInput(startingAnswers(toPayload(answers))).ok;
  // The chat shows only the question being asked now. What you already answered is listed in the panel on the right.

  return (
    <section className="ip-card ip-qa" aria-label="AI Persona Q&A Agent">
      <div className="ip-qa-main">
        <header className="ip-row">
          <span className="ip-dot" aria-hidden />
          <h2 className="ip-h2">AI Persona Q&amp;A Agent</h2>
          <span className="ip-mono ip-right">One persona per session · {meta}</span>
        </header>

        <div className="ip-thread" ref={log} aria-live="polite">
          {q && (
            <div className="ip-bubble ip-agent" key={q.key}><span className="ip-bot" aria-hidden>🤖</span><div><span className="ip-mono ip-step">Question {step + 1} of {QUESTIONS.length}. </span>{q.ask}{!q.required && <span className="ip-muted"> (optional)</span>}</div></div>
          )}
          {finished && (
            <div className="ip-bubble ip-agent"><span className="ip-bot" aria-hidden>🤖</span><div>That is everything I need to write the persona for <b>{answers.businessName}</b>. {balance === null ? "" : `It uses ${cost} credit${cost === 1 ? "" : "s"}, then ${analysisPrice} for the deep analysis${feedbackReady ? ` and ${feedbackPrice} for the feedback` : ""}. `}{feedbackReady ? "Your feedback analysis is written after that. " : "For the feedback analysis, open the persona afterwards and answer what is missing. "}Anything I have to guess I will list for you to check.</div></div>
          )}
          {busy && <div className="ip-bubble ip-agent"><span className="ip-bot" aria-hidden>🤖</span><div className="ip-muted">Writing the persona…</div></div>}
          {latest && !busy && finished && <div className="ip-bubble ip-agent"><span className="ip-bot" aria-hidden>🤖</span><div>Done. <b>{latest.name}</b> is saved in your library. Ask for another persona, and I will keep the business details.</div></div>}
        </div>

        {(nudge || error) && <div role="alert" className="ip-alert">{nudge || error}</div>}

        <div className="ip-chiprow">
          <span className="ip-mono ip-label">Suggested Q&amp;A:</span>
          {finished ? (
            <>
              <button className="ip-chip ip-chip-hot" disabled={busy} onClick={() => onCreate(answers)}>{busy ? "Writing…" : "✦ Create persona"}</button>
              <button className="ip-chip" onClick={back} disabled={busy}>Back</button>
            </>
          ) : (
            <>
              {q.examples.map((ex) => <button key={ex} className="ip-chip ip-chip-hot" onClick={() => { setText(ex); input.current?.focus(); }}>{ex}</button>)}
              {!q.required && <button className="ip-chip" onClick={skip}>Skip</button>}
              {step > 0 && <button className="ip-chip" onClick={back}>Back</button>}
            </>
          )}
        </div>

        {!finished && (
          <form className="ip-ask" onSubmit={(e) => { e.preventDefault(); answer(text); }}>
            <textarea id="ip-answer" ref={input} rows={q.multiline ? 2 : 1} value={text} maxLength={q.max} aria-label={q.ask} placeholder={q.placeholder}
              onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); answer(text); } }} />
            <button type="submit" className="ip-btn">Answer</button>
          </form>
        )}

        <MarketPromptPreview industry={shown("industry")} />
        <FeedbackPromptPreview holes title="Prompt 4 · Feedback analysis" profile="" answers={startingAnswers(toPayload({ ...emptyAnswers(), offer: shown("offer"), market: shown("market"), industry: shown("industry"), niche: shown("niche"), industryRate: shown("industryRate"), priceBand: shown("priceBand"), usp: shown("usp") }))} />
        <p className="ip-muted ip-prompt-note">Your generated persona fills the last part. The report appears under the persona, in Feedback analysis.</p>
        <CalendarPromptPreview title="Prompt 5 · Content calendar" psychographics="" answers={{ framework: "" as never, service: shown("offer"), location: shown("market"), industry: shown("industry") }} />
        <p className="ip-muted ip-prompt-note">You choose the framework and create the calendar under the persona, in Content calendar.</p>
      </div>

      <aside className="ip-draft" aria-label="Live AI draft">
        {latest && (!busy) ? (
          <>
            <div className="ip-row"><span className="ip-eyebrow">Latest persona</span></div>
            <PersonaThumbDownload p={latest} />
            <h3 className="ip-name">{latest.name}</h3>
            <div className="ip-role">{[latest.demographics.role, latest.demographics.age].filter(Boolean).join(" · ")}</div>
            <p className="ip-sum">{latest.whoTheyAre}</p>
            {latest.goals.length > 0 && <div className="ip-mini"><div className="ip-eyebrow">Wants</div>{latest.goals.slice(0, 2).map((g, i) => <div key={i}>{g}</div>)}</div>}
            {latest.objections.length > 0 && <div className="ip-mini"><div className="ip-eyebrow">Holds them back</div>{latest.objections.slice(0, 2).map((g, i) => <div key={i}>{g}</div>)}</div>}
          </>
        ) : (
          <>
            <div className="ip-row"><span className="ip-eyebrow">Your answers so far</span></div>
            {QUESTIONS.slice(0, step).filter((t, i) => !skipped.has(i) && answers[t.key]).length === 0
              ? <p className="ip-muted ip-sum">The agent fills this in as you answer. When it has enough, it writes the persona and shows it here with its thumbnail.</p>
              : QUESTIONS.slice(0, step).map((t, i) => skipped.has(i) || !answers[t.key] ? null : (
                <div className="ip-mini" key={t.key}><div className="ip-eyebrow">{t.label}</div><div>{answers[t.key]}</div></div>
              ))}
            <PromptPreview product={shown("offer")} problem={shown("problem")} />
          </>
        )}
      </aside>
    </section>
  );
}
