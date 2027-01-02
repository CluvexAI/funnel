"use client";

// Ideal Customer Persona Q&A: the two prompts the answers fill in, shown as they are sent to the AI. Placeholders stay highlighted until
// the question that fills them is answered. The text comes from lib/ideal-persona/prompts.ts, the same file the analysis sends from.

import { calendarPromptParts, rewritePromptParts, feedbackPromptParts, ideaPromptParts, marketPromptParts, voicePromptParts, type Part } from "@/lib/ideal-persona/prompts";

function Prompt({ title, parts }: { title: string; parts: Part[] }) {
  return (
    <div className="ip-prompt">
      <div className="ip-eyebrow">{title}</div>
      <pre>{parts.map((p, i) => (p.hole ? <mark className="ip-hole" key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}</pre>
    </div>
  );
}

export function FeedbackPromptPreview({ answers, profile, title = "The prompt your answers fill in", holes = false }: { answers: Parameters<typeof feedbackPromptParts>[0]; profile: string; title?: string; holes?: boolean }) {
  return <div className="ip-market-prompt" role="group" aria-label="Feedback prompt"><Prompt title={title} parts={feedbackPromptParts(answers, profile, true, holes)} /></div>;
}

export function CalendarPromptPreview({ answers, psychographics, title = "The prompt your answers fill in" }: { answers: Parameters<typeof calendarPromptParts>[0]; psychographics: string; title?: string }) {
  return <div className="ip-market-prompt" role="group" aria-label="Content calendar prompt"><Prompt title={title} parts={calendarPromptParts(answers, psychographics)} /></div>;
}

export function RewritePromptPreview({ answers, psychographics, title = "The prompt your post fills in" }: { answers: Parameters<typeof rewritePromptParts>[0]; psychographics: string; title?: string }) {
  return <div className="ip-market-prompt" role="group" aria-label="Viral post rewrite prompt"><Prompt title={title} parts={rewritePromptParts(answers, psychographics)} /></div>;
}

export function MarketPromptPreview({ industry }: { industry: string }) {
  return (
    <div className="ip-market-prompt" role="group" aria-label="Market research prompt">
      <Prompt title="Prompt 3 · TAM / SAM / SOM / CAGR" parts={marketPromptParts(industry)} />
      <p className="ip-muted ip-prompt-note">Its report appears under TAM / SAM / SOM / CAGR. If you skip the domain or industry question, your product or service is used.</p>
    </div>
  );
}

export function PromptPreview({ product, problem }: { product: string; problem: string }) {
  return (
    <div className="ip-prompts" role="group" aria-label="Prompts the AI will be asked">
      <div className="ip-eyebrow">The prompts your answers fill in</div>
      <Prompt title="Prompt 1 · Idea evaluation" parts={ideaPromptParts(product, problem)} />
      <Prompt title="Prompt 2 · Psychographic analysis of customer" parts={voicePromptParts(product, problem)} />
      <p className="ip-muted ip-prompt-note">The AI also gets your other answers. For the evaluation it searches the web when your account allows it. Without search, prompt 1 is sent without the request for sources, and market sizes and competitor names are estimates.</p>
    </div>
  );
}
