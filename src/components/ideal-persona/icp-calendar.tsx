"use client";

// Ideal Customer Persona content calendar: pick a copywriting framework, confirm the company details, and get 30 days of Instagram, Twitter
// and LinkedIn topics. The persona's psychographics go into the prompt by themselves; the prompt can be read before it is sent.

import { useState } from "react";
import { CALENDAR_QUESTIONS, FRAMEWORKS, REWRITE_MAX, psychographicsText, startingCalendar, type Calendar, type CalendarInput, type Rewrite, type RewriteInput } from "@/lib/ideal-persona/calendar-shape";
import type { Persona, PersonaSet } from "@/lib/ideal-persona/persona";
import { CalendarPromptPreview, RewritePromptPreview } from "./icp-prompts";
import { ReportView } from "./report-view";

export interface CalendarControl { busy: boolean; price: number; error: string; onSubmit: (answers: CalendarInput) => void }
export interface RewriteControl { busy: boolean; price: number; error: string; onSubmit: (answers: RewriteInput) => void }
interface Props extends CalendarControl { set: PersonaSet; persona: Persona; balance: number | null }

export function CalendarForm({ set, persona, busy, price, balance, error, onSubmit }: Props) {
  const [answers, setAnswers] = useState<CalendarInput>(() => startingCalendar(set.input, persona.calendar?.answers));
  const cost = `${price} credit${price === 1 ? "" : "s"}`;
  const short = balance !== null && balance < price;
  const missing = CALENDAR_QUESTIONS.some((q) => answers[q.key].trim().length < 2);
  return (
    <form className="ip-card ip-fb" aria-label="Content calendar questions" aria-busy={busy} onSubmit={(e) => { e.preventDefault(); if (!busy && !short && !missing) onSubmit(answers); }}>
      <h3>Create a content calendar</h3>
      <p className="ip-muted">30 days of daily posts for Instagram, Twitter and LinkedIn, written for {persona.name}. Their psychographics are included for you.</p>
      <label>
        Framework
        <span>Which copywriting framework should the posts follow?</span>
        <select name="framework" value={answers.framework} onChange={(e) => setAnswers((a) => ({ ...a, framework: e.target.value as CalendarInput["framework"] }))}>
          {FRAMEWORKS.map((f) => <option key={f.key} value={f.key}>{f.key}: {f.steps}</option>)}
        </select>
      </label>
      {CALENDAR_QUESTIONS.map((q) => {
        const change = (value: string) => setAnswers((a) => ({ ...a, [q.key]: value }));
        return (
          <label key={q.key}>
            {q.label}
            <span>{q.ask}</span>
            {q.multiline
              ? <textarea name={q.key} rows={3} maxLength={q.max} required value={answers[q.key]} onChange={(e) => change(e.target.value)} />
              : <input name={q.key} maxLength={q.max} required value={answers[q.key]} onChange={(e) => change(e.target.value)} />}
          </label>
        );
      })}
      <details>
        <summary>See the prompt that will be sent</summary>
        <CalendarPromptPreview answers={answers} psychographics={psychographicsText(persona)} />
      </details>
      {error && <div role="alert" className="ip-alert">{error}</div>}
      <div className="ip-row">
        <button className="ip-btn" type="submit" disabled={busy || short || missing}>{busy ? "Writing the calendar…" : `${persona.calendar ? "Create the calendar again" : "Create content calendar"} (${cost})`}</button>
        {busy && <span className="ip-muted">This can take a few minutes. You can stay on this page.</span>}
        {short && <span className="ip-muted">You have {balance} credit{balance === 1 ? "" : "s"}. Add credits to create it.</span>}
      </div>
    </form>
  );
}

export function CalendarReport({ calendar }: { calendar: Calendar }) {
  return <ReportView report={calendar.report} kind="calendar" title="Social media content calendar" />;
}

/** Paste a viral post, choose a copywriting framework, and get the post rewritten in it. The persona's psychographics go in by themselves. */
export function RewriteForm({ persona, busy, price, balance, error, onSubmit }: { persona: Persona; busy: boolean; price: number; balance: number | null; error: string; onSubmit: (answers: RewriteInput) => void }) {
  const [answers, setAnswers] = useState<RewriteInput>({ framework: persona.rewrites?.[0]?.answers.framework ?? "AIDA", post: "" });
  const cost = `${price} credit${price === 1 ? "" : "s"}`;
  const short = balance !== null && balance < price;
  const missing = answers.post.trim().length < 20;
  return (
    <form className="ip-card ip-fb" aria-label="Rewrite a viral post" aria-busy={busy} onSubmit={(e) => { e.preventDefault(); if (!busy && !short && !missing) onSubmit(answers); }}>
      <h3>Rewrite a viral post</h3>
      <p className="ip-muted">Paste a post that worked for someone else and get it rewritten in a copywriting framework, for {persona.name}.</p>
      <label>
        Post content
        <span>Paste the post you want to rewrite.</span>
        <textarea name="post" rows={6} maxLength={REWRITE_MAX} required value={answers.post} onChange={(e) => setAnswers((a) => ({ ...a, post: e.target.value }))} />
      </label>
      <label>
        Framework
        <span>Which copywriting framework should the rewrite follow?</span>
        <select name="rewriteFramework" value={answers.framework} onChange={(e) => setAnswers((a) => ({ ...a, framework: e.target.value as RewriteInput["framework"] }))}>
          {FRAMEWORKS.map((f) => <option key={f.key} value={f.key}>{f.key}: {f.steps}</option>)}
        </select>
      </label>
      <details>
        <summary>See the prompt that will be sent</summary>
        <RewritePromptPreview answers={answers} psychographics={psychographicsText(persona)} />
      </details>
      {error && <div role="alert" className="ip-alert">{error}</div>}
      <div className="ip-row">
        <button className="ip-btn" type="submit" disabled={busy || short || missing}>{busy ? "Rewriting the post…" : `Rewrite the post (${cost})`}</button>
        {busy && <span className="ip-muted">This can take a minute. You can stay on this page.</span>}
        {short && <span className="ip-muted">You have {balance} credit{balance === 1 ? "" : "s"}. Add credits to rewrite it.</span>}
      </div>
    </form>
  );
}

/** The rewritten posts of one persona, newest first, each with a button to copy it. */
export function RewriteList({ rewrites }: { rewrites: Rewrite[] }) {
  const [copied, setCopied] = useState<number | null>(null);
  if (!rewrites.length) return null;
  return (
    <section aria-label="Rewritten posts" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <h3 className="ip-h2" style={{ fontSize: 20 }}>Rewritten posts</h3>
      {rewrites.map((r) => (
        <article key={r.createdAt} className="ip-card" aria-label={`Rewrite with ${r.answers.framework}`}>
          <div className="ip-row" style={{ justifyContent: "space-between" }}>
            <span className="ip-badge" style={{ position: "static" }}>{r.answers.framework} · {new Date(r.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>
            <button type="button" className="ip-ghost" onClick={() => { void navigator.clipboard?.writeText(r.text).then(() => { setCopied(r.createdAt); setTimeout(() => setCopied((c) => (c === r.createdAt ? null : c)), 1500); }, () => {}); }}>{copied === r.createdAt ? "Copied" : "Copy post"}</button>
          </div>
          <div style={{ whiteSpace: "pre-wrap", lineHeight: 1.6, fontSize: 14.5, marginTop: 10 }}>{r.text}</div>
          <details style={{ marginTop: 10 }}>
            <summary>The original post</summary>
            <div className="ip-muted" style={{ whiteSpace: "pre-wrap", marginTop: 6 }}>{r.answers.post}</div>
          </details>
        </article>
      ))}
    </section>
  );
}
