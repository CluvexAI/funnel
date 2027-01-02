// Ideal Customer Persona content calendar: the copywriting frameworks, the company details the owner gives, the persona's psychographics that
// go into the prompt with them, and the check for a stored copy. Pure: the screens use it too.

import { checkReport, type Report } from "./analysis-shape";
import type { Persona, PersonaInput } from "./persona";
import { clean, cleanLines, isNonAnswer, obj } from "./text";

export const FRAMEWORKS = [
  { key: "AIDA", steps: "Attention, Interest, Desire, and Action" },
  { key: "PAS", steps: "Problem/Pain Point, Agitation, Solution" },
  { key: "BAB", steps: "Before, After, Bridge" },
  { key: "FAB", steps: "Features, Advantages and Benefits" },
] as const;
export type Framework = (typeof FRAMEWORKS)[number]["key"];

export const CALENDAR_QUESTIONS = [
  { key: "service", label: "Service", ask: "Which service do you want content for?", max: 700, multiline: true },
  { key: "location", label: "Location", ask: "Where are your customers?", max: 120, multiline: false },
  { key: "industry", label: "Industry", ask: "Which industry are you in?", max: 150, multiline: false },
] as const;

export interface CalendarInput { framework: Framework; service: string; location: string; industry: string }
export interface Calendar { answers: CalendarInput; report: Report }

const readAnswers = (raw: unknown): CalendarInput => {
  const r = obj(raw);
  const framework = FRAMEWORKS.find((f) => f.key === r.framework)?.key ?? "AIDA";
  return { framework, ...(Object.fromEntries(CALENDAR_QUESTIONS.map((q) => [q.key, (q.multiline ? cleanLines : clean)(r[q.key], q.max)])) as Omit<CalendarInput, "framework">) };
};

export function checkCalendarInput(raw: unknown): { ok: true; answers: CalendarInput } | { ok: false; error: string } {
  if (!FRAMEWORKS.some((f) => f.key === obj(raw).framework)) return { ok: false, error: "Choose a framework: AIDA, PAS, BAB or FAB." };
  const answers = readAnswers(raw);
  for (const q of CALENDAR_QUESTIONS) if (answers[q.key].length < 2 || isNonAnswer(answers[q.key])) return { ok: false, error: `Answer the question "${q.label}".` };
  return { ok: true, answers };
}

/** A viral post rewritten in one copywriting framework: the post the owner pasted, the framework, and the AI's rewrite. */
export const REWRITE_MAX = 3000;
export const MAX_REWRITES = 10;
export interface RewriteInput { framework: Framework; post: string }
export interface Rewrite { answers: RewriteInput; text: string; createdAt: number }

export function checkRewriteInput(raw: unknown): { ok: true; answers: RewriteInput } | { ok: false; error: string } {
  const r = obj(raw);
  const framework = FRAMEWORKS.find((f) => f.key === r.framework)?.key;
  if (!framework) return { ok: false, error: "Choose a framework: AIDA, PAS, BAB or FAB." };
  const post = cleanLines(r.post, REWRITE_MAX);
  if (post.length < 20 || isNonAnswer(post)) return { ok: false, error: "Paste the post you want to rewrite (at least a sentence)." };
  return { ok: true, answers: { framework, post } };
}

/** Stored rewrites, newest first; anything damaged is dropped. */
export function checkRewrites(raw: unknown): Rewrite[] {
  if (!Array.isArray(raw)) return [];
  const out: Rewrite[] = [];
  for (const item of raw) {
    const r = obj(item);
    const framework = FRAMEWORKS.find((f) => f.key === obj(r.answers).framework)?.key;
    const post = cleanLines(obj(r.answers).post, REWRITE_MAX);
    const text = typeof r.text === "string" ? r.text.trim().slice(0, 8000) : "";
    const createdAt = Number(r.createdAt);
    if (framework && post && text && Number.isFinite(createdAt)) out.push({ answers: { framework, post }, text, createdAt });
  }
  return out.slice(0, MAX_REWRITES);
}

/** A stored calendar, or undefined when it is missing or damaged. */
export function checkCalendar(raw: unknown): Calendar | undefined {
  const r = obj(raw);
  const report = checkReport(r.report);
  return report ? { answers: readAnswers(r.answers), report } : undefined;
}

/** The answers to start the form from: the last ones sent, else what the owner already told the persona agent. */
export function startingCalendar(input: Partial<PersonaInput>, last?: CalendarInput): CalendarInput {
  return last ?? readAnswers({ framework: "AIDA", service: input.offer, location: input.market, industry: input.industry });
}

/** "Here are my ICP psychographics": every dimension of the deep analysis, or "" when it is not written. */
export function psychographicsText(p: Persona): string {
  const y = p.analysis?.psychographics;
  if (!y) return "";
  const rows: [string, string[]][] = [
    ["Goals", y.goals], ["Motivations", y.motivations], ["Aspirations", y.aspirations], ["Fears", y.fears], ["Frustrations", y.frustrations],
    ["Beliefs", y.beliefs], ["Values", y.values], ["Attitudes", y.attitudes], ["Buying triggers", y.buyingTriggers], ["Risk tolerance", [y.riskTolerance]],
    ["Trust factors", y.trustFactors], ["Purchase objections", y.purchaseObjections], ["Decision-making style", [y.decisionStyle]],
  ];
  return rows.map(([title, items]) => [title, items.filter((v) => v.trim())] as const).filter(([, items]) => items.length)
    .map(([title, items]) => `${title}:\n${items.map((v) => `- ${v}`).join("\n")}`).join("\n\n");
}
