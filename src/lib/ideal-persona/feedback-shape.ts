// Ideal Customer Persona feedback analysis: the questions the owner answers, the generated customer profile that goes into the prompt with
// them, and the check for a stored copy. Pure: the screens use it too.

import { checkReport, type Report } from "./analysis-shape";
import type { Persona, PersonaInput } from "./persona";
import { clean, cleanLines, isNonAnswer, obj } from "./text";

export const FEEDBACK_QUESTIONS = [
  { key: "product", label: "Product / services", ask: "What product or services do you offer?", required: true, max: 700, multiline: true },
  { key: "location", label: "Location", ask: "Where is your business, and where are your customers?", required: true, max: 120, multiline: false },
  { key: "industry", label: "Industry", ask: "Which industry are you in?", required: true, max: 150, multiline: false },
  { key: "niche", label: "Niche (if any)", ask: "Do you serve a niche? Leave it empty if not.", required: false, max: 150, multiline: false },
  { key: "industryRate", label: "Industry average rate", ask: "What is the industry average rate? Leave it empty if you do not know.", required: false, max: 120, multiline: false },
  { key: "pricing", label: "My pricing range", ask: "What is your pricing range?", required: true, max: 120, multiline: false },
  { key: "usp", label: "USP", ask: "What is your unique selling point?", required: true, max: 500, multiline: true },
] as const;

export type FeedbackKey = (typeof FEEDBACK_QUESTIONS)[number]["key"];
export type FeedbackInput = Record<FeedbackKey, string>;
export interface Feedback { answers: FeedbackInput; report: Report }

const readAnswers = (raw: unknown): FeedbackInput => {
  const r = obj(raw);
  return Object.fromEntries(FEEDBACK_QUESTIONS.map((q) => [q.key, (q.multiline ? cleanLines : clean)(r[q.key], q.max)])) as FeedbackInput;
};

export function checkFeedbackInput(raw: unknown): { ok: true; answers: FeedbackInput } | { ok: false; error: string } {
  const answers = readAnswers(raw);
  for (const q of FEEDBACK_QUESTIONS) {
    if (isNonAnswer(answers[q.key])) answers[q.key] = "";
    if (q.required && answers[q.key].length < 2) return { ok: false, error: `Answer the question "${q.label}".` };
  }
  return { ok: true, answers };
}

/** A stored feedback analysis, or undefined when it is missing or damaged. */
export function checkFeedback(raw: unknown): Feedback | undefined {
  const r = obj(raw);
  const report = checkReport(r.report);
  return report ? { answers: readAnswers(r.answers), report } : undefined;
}

/** The answers to start the form from: the last ones sent, else what the owner already told the persona agent. */
export function startingAnswers(input: Partial<PersonaInput>, last?: FeedbackInput): FeedbackInput {
  return last ?? readAnswers({ product: input.offer, location: input.market, industry: input.industry, niche: input.niche, industryRate: input.industryRate, pricing: input.priceBand, usp: input.usp });
}

const MAX_WORDS = 14_000; // the customer's own report is long: this much is plenty of context

/** "Here is my ideal customer persona": everything already generated about this customer. */
export function customerProfile(input: Partial<PersonaInput>, p: Persona): string {
  const a = p.analysis, psy = a?.psychographics, d = p.demographics;
  const part = (title: string, items: (string | undefined)[]) => {
    const rows = [...new Set(items.filter((v): v is string => Boolean(v?.trim())))];
    return rows.length ? `${title}:\n${rows.map((v) => `- ${v}`).join("\n")}` : "";
  };
  const own = a?.reports?.voice?.markdown ?? a?.voice?.sections.map((s) => part(s.title, s.bullets)).join("\n\n") ?? "";
  const facts = (title: string, rows: [string, string | undefined][]) => {
    const kept = rows.filter(([, v]) => v?.trim() && !/^not (enough information|known)\.?$/i.test(v.trim())).map(([k, v]) => `- ${k}: ${v}`);
    return kept.length ? `${title}\n${kept.join("\n")}` : "";
  };
  const demo = a?.demographics;
  // The deep analysis says more than the first persona did, so it wins where both have a figure
  const demographics = facts("DEMOGRAPHIC ANALYSIS", [
    ["Age range", demo?.ageRange || d.age], ["Gender", demo?.gender], ["Income level", demo?.income || d.income], ["Minimum education", demo?.education],
    ["Job titles", demo?.jobTitles.join(", ") || d.role], ["Marital status", demo?.maritalStatus], ["Household", d.household], ["Location", d.location], ["Interests and hobbies", demo?.interests.join(", ")],
  ]);
  const dimensions = psy ? [
    part("Goals", psy.goals), part("Motivations", psy.motivations), part("Aspirations", psy.aspirations), part("Fears", psy.fears), part("Frustrations", psy.frustrations),
    part("Beliefs", psy.beliefs), part("Values", psy.values), part("Attitudes", psy.attitudes), part("Buying triggers", psy.buyingTriggers), part("Risk tolerance", [psy.riskTolerance]),
    part("Trust factors", psy.trustFactors), part("Purchase objections", psy.purchaseObjections), part("Decision-making style", [psy.decisionStyle]),
  ].filter(Boolean).join("\n\n") : "";
  return [
    `${p.name}${p.tagline ? `: "${p.tagline}"` : ""}`,
    p.whoTheyAre,
    demographics,
    dimensions ? `PSYCHOGRAPHIC ANALYSIS\n\n${dimensions}` : "",
    part("Problem", [input.problem, ...p.pains]),
    part("Dream outcomes", p.goals),
    part("Objections", p.objections),
    part("What makes them act", p.triggers),
    own ? `In the customer's own words (problems, fears, objections, challenges, dream outcomes, feelings about solving the problem, how important solving it is and why):\n${own.length > MAX_WORDS ? `${own.slice(0, MAX_WORDS).trimEnd()} ...` : own}` : "",
  ].filter(Boolean).join("\n\n");
}
