// Ideal Customer Persona: the questions the agent asks, one at a time, for ONE persona. The answers are the form: they go to the writer
// exactly as typed (after cleaning). Required ones cannot be skipped; the rest can.

import { LIMITS, type PersonaInput } from "./persona";
import { isNonAnswer } from "./text";

export type AnswerKey = "businessName" | "offer" | "market" | "segment" | "bestCustomers" | "problem" | "hesitation" | "priceBand" | "goal" | "competitors" | "industry" | "niche" | "industryRate" | "usp";
export interface Question { key: AnswerKey; /** The short name shown in the answers panel. */ label: string; ask: string; required: boolean; min: number; max: number; multiline: boolean; placeholder: string; examples: string[] }

export const QUESTIONS: readonly Question[] = [
  { key: "businessName", label: "Business", ask: "What is the business called?", required: true, min: 2, max: LIMITS.businessName, multiline: false, placeholder: "Business name", examples: [] },
  { key: "offer", label: "Product / service", ask: "Which product or service do you deal with? Say what it is and what it does for people.", required: true, min: 15, max: LIMITS.offer, multiline: true, placeholder: "A sentence or two", examples: ["Teeth whitening and braces for adults who want a straighter smile."] },
  { key: "market", label: "Market", ask: "Where are your customers? A city, region or country.", required: true, min: 2, max: LIMITS.market, multiline: false, placeholder: "For example: Pune", examples: [] },
  { key: "segment", label: "Customer", ask: "Which kind of customer should this persona be about?", required: false, min: 0, max: LIMITS.segment, multiline: false, placeholder: "For example: first-time buyers", examples: ["First-time buyers", "Parents booking for a child", "Customers referred by friends"] },
  { key: "bestCustomers", label: "Best customers", ask: "Who are your best current customers like this? Who buys most, refers others, or is a joy to work with?", required: false, min: 0, max: LIMITS.bestCustomers, multiline: true, placeholder: "Describe them in a few lines", examples: [] },
  { key: "problem", label: "Problem statement", ask: "What is the problem statement? Which problem is your customer suffering from before they buy?", required: true, min: 10, max: LIMITS.problem, multiline: true, placeholder: "For example: they are embarrassed to smile in photos", examples: [] },
  { key: "hesitation", label: "What stops them", ask: "What usually stops them buying?", required: false, min: 0, max: LIMITS.hesitation, multiline: true, placeholder: "For example: fear of pain, or the price", examples: ["The price", "They do not trust a new provider", "They keep putting it off"] },
  { key: "priceBand", label: "Price", ask: "What is the typical price?", required: false, min: 0, max: LIMITS.priceBand, multiline: false, placeholder: "For example: $200 to $400 a visit", examples: [] },
  { key: "goal", label: "Wants more of", ask: "What do you want more of?", required: false, min: 0, max: LIMITS.goal, multiline: false, placeholder: "For example: higher-value clients, fewer price shoppers", examples: ["Higher-value clients", "More repeat customers", "Fewer price shoppers"] },
  { key: "competitors", label: "Compared with", ask: "Who do customers compare you with? Name a few competitors, if you know them.", required: false, min: 0, max: LIMITS.competitors, multiline: true, placeholder: "For example: Smile Studio, City Dental Care", examples: [] },
  { key: "industry", label: "Domain / industry", ask: "Which domain or industry should the market report (TAM, SAM, SOM and CAGR) be about?", required: false, min: 0, max: LIMITS.industry, multiline: false, placeholder: "For example: digital marketing agency training", examples: [] },
  { key: "niche", label: "Niche", ask: "Do you serve a niche within that industry?", required: false, min: 0, max: LIMITS.niche, multiline: false, placeholder: "For example: agencies for dentists", examples: [] },
  { key: "industryRate", label: "Industry average rate", ask: "What is the industry average rate?", required: false, min: 0, max: LIMITS.industryRate, multiline: false, placeholder: "For example: INR 40,000 a year", examples: [] },
  { key: "usp", label: "USP", ask: "What is your USP, the thing that makes you different?", required: false, min: 0, max: LIMITS.usp, multiline: true, placeholder: "For example: live mentoring every week", examples: [] },
];

export type Answers = Record<AnswerKey, string>;
export const emptyAnswers = (): Answers => ({ businessName: "", offer: "", market: "", segment: "", bestCustomers: "", problem: "", hesitation: "", priceBand: "", goal: "", competitors: "", industry: "", niche: "", industryRate: "", usp: "" });

/** Plain words about why an answer is not enough, or "" when it is fine. */
export function problemWith(q: Question, raw: string): string {
  const v = raw.replace(/\s+/g, " ").trim();
  if (v && isNonAnswer(v)) return q.required ? "That does not tell me enough to write from. Say it in your own words, even roughly." : "";
  if (!v) return q.required ? "I need this one to write the persona." : "";
  if (v.length < q.min) return q.key === "offer" ? "Say a little more: what it sells and what that does for people (a sentence or two)." : "That is a little short. Add a few more words.";
  return "";
}

/** The first answers that stay the same when the next persona is for the same business. */
export const BUSINESS_KEYS: readonly AnswerKey[] = ["businessName", "offer", "market"];

/** Questions still to answer: the index to start from for a new persona, and a form made from the answers. */
export const firstOpenQuestion = (a: Answers): number => QUESTIONS.findIndex((q) => q.required && !a[q.key].trim());
export const toPayload = (a: Answers): Partial<PersonaInput> => ({ ...a });
