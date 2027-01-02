"use client";

// Ideal Customer Persona feedback analysis: seven questions about the business, then feedback as the ideal customer and as a fellow serial
// entrepreneur. The generated persona goes into the prompt by itself; the prompt can be read before it is sent.

import { useState } from "react";
import { customerProfile, FEEDBACK_QUESTIONS, startingAnswers, type Feedback, type FeedbackInput } from "@/lib/ideal-persona/feedback-shape";
import type { Persona, PersonaSet } from "@/lib/ideal-persona/persona";
import { FeedbackPromptPreview } from "./icp-prompts";
import { ReportView } from "./report-view";

interface Props { set: PersonaSet; persona: Persona; busy: boolean; price: number; balance: number | null; error: string; onSubmit: (answers: FeedbackInput) => void }

export function FeedbackForm({ set, persona, busy, price, balance, error, onSubmit }: Props) {
  const [answers, setAnswers] = useState<FeedbackInput>(() => startingAnswers(set.input, persona.feedback?.answers));
  const cost = `${price} credit${price === 1 ? "" : "s"}`;
  const short = balance !== null && balance < price;
  const missing = FEEDBACK_QUESTIONS.some((q) => q.required && answers[q.key].trim().length < 2);
  return (
    <form className="ip-card ip-fb" aria-label="Feedback questions" aria-busy={busy} onSubmit={(e) => { e.preventDefault(); if (!busy && !short && !missing) onSubmit(answers); }}>
      <h3>Get feedback on your business</h3>
      <p className="ip-muted">Answer these to get feedback from two sides: your ideal customer, {persona.name}, and a fellow serial entrepreneur. The persona generated above is included for you.</p>
      {FEEDBACK_QUESTIONS.map((q) => {
        const change = (value: string) => setAnswers((a) => ({ ...a, [q.key]: value }));
        return (
          <label key={q.key}>
            {q.label}
            <span>{q.ask}</span>
            {q.multiline
              ? <textarea name={q.key} rows={3} maxLength={q.max} required={q.required} value={answers[q.key]} onChange={(e) => change(e.target.value)} />
              : <input name={q.key} maxLength={q.max} required={q.required} value={answers[q.key]} onChange={(e) => change(e.target.value)} />}
          </label>
        );
      })}
      <details open>
        <summary>The prompt that will be sent</summary>
        <FeedbackPromptPreview answers={answers} profile={customerProfile(set.input, persona)} />
      </details>
      {error && <div role="alert" className="ip-alert">{error}</div>}
      <div className="ip-row">
        <button className="ip-btn" type="submit" disabled={busy || short || missing}>{busy ? "Writing the feedback…" : `${persona.feedback ? "Write the feedback again" : "Get feedback"} (${cost})`}</button>
        {busy && <span className="ip-muted">This can take a few minutes. You can stay on this page.</span>}
        {short && <span className="ip-muted">You have {balance} credit{balance === 1 ? "" : "s"}. Add credits to get feedback.</span>}
      </div>
    </form>
  );
}

export function FeedbackReport({ feedback }: { feedback: Feedback }) {
  return <ReportView report={feedback.report} kind="feedback" title="Feedback on your business" />;
}
