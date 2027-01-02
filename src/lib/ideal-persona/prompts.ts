// Ideal Customer Persona: the two prompts the owner's answers fill in. The Q&A screen shows them exactly as written here, and the analysis
// sends exactly this text to the AI writer (plus the persona's details and the format it must answer in). One source, so what the person
// sees is what is sent. A blank answer is a "hole": the screen shows its placeholder, highlighted, until it is answered.

import { FRAMEWORKS } from "./calendar-shape";

export interface Part { text: string; hole?: boolean }

const fill = (value: string, token: string): Part => (value.trim() ? { text: value.trim() } : { text: token, hole: true });
export const partsText = (parts: Part[]): string => parts.map((p) => p.text).join("");

export const IDEA_STEPS = [
  "The problem people are facing without the solution that the idea is providing.",
  "The ideal customer persona (ICP) who has this exact problem.",
  "The demographics and psychographics of the ICP.",
  "The total addressable market size for this problem.",
  "Who the direct and indirect competitors are.",
  "How to build a unique selling point (USP) for the solution when compared to the competition.",
  "The revenue models that can be considered to deliver this solution.",
  "How much to charge the customers, with financial projections for the next 5 years.",
] as const;

export const VOICE_STEPS = ["Problem", "Fears", "Objections", "Challenges to solve the problem", "Dream outcomes", "Feelings regarding solving the problem", "How important is solving the problem"] as const;

/** Prompt 1: a seasoned entrepreneur evaluates the idea. */
const SOURCED = " which is based on real-time data. Read at least 5 recent, relevant articles or reports before you answer, name the real competitors with their websites, and cite your sources";

/** `search` false: the writer cannot browse, so the request for real-time data and sources is left out. */
export function ideaPromptParts(idea: string, problem: string, search = true): Part[] {
  return [
    { text: `You are a seasoned serial entrepreneur who has started multiple companies. Now you are helping other entrepreneurs to establish their businesses and startups. Your job is to evaluate the idea below under this framework and provide an unbiased opinion${search ? SOURCED : ""}. Always provide at least 10 bullet points under each section.\n\nThe idea: ` },
    fill(idea, "[idea]"),
    { text: "\nThe problem it solves: " },
    fill(problem, "<problem statement>"),
    { text: `\n\nThe framework:\n${IDEA_STEPS.map((s, i) => `${i + 1}. ${s}`).join("\n")}` },
  ];
}

export const MARKET_QUESTIONS = [
  "How big is the TAM (Total Addressable Market)?",
  "Is the market growing or shrinking?",
  "What is the Compound Annual Growth Rate (CAGR) of the growing market?",
  "What are the demographics of the TAM",
  "What are the psychographics of the TAM",
  "How many competitors do we have in this market",
  "What is the amount of revenue we can expect in the next 5 years?",
  "What are some emerging trends in this market?",
  "How can we take advantage of these emerging trends?",
] as const;

/** Prompt 3 (TAM / SAM / SOM / CAGR): the market growth and industry trends report. `search` false leaves out the request to research online. */
export function marketPromptParts(industry: string, search = true): Part[] {
  return [
    { text: "Help me understand the market growth and industry trends for " },
    fill(industry, "(domain or industry)"),
    { text: `\n\nPlease give me the comprehensive report on the following lines:\n${MARKET_QUESTIONS.map((q) => `- ${q}`).join("\n")}\n\nPlease answer in the same framework that i provided and use markdown for better readability.${search ? "\nPlease research on the internet and read at least 10 articles and try to get the latest industry reports before starting to answer me. I need all the questions asked above answered by your research." : ""}` },
  ];
}

/** Prompt 2: the ideal customer answers as themselves. */
export function voicePromptParts(product: string, problem: string): Part[] {
  return [
    { text: "I am selling " },
    fill(product, "<product>"),
    { text: ". Please answer these questions as my ideal customer persona who is suffering from the problem of " },
    fill(problem, "<problem statement>"),
    { text: `. Please give at least 10 bullet points for every point. Use markdown for better readability:\n${VOICE_STEPS.map((s) => `- ${s}`).join("\n")}` },
  ];
}

/** Feedback analysis: the owner's business and their generated customer, judged from the customer's side and by a fellow entrepreneur.
 * `search` false: the writer cannot browse, so the request for real-time data is left out. */
export function feedbackPromptParts(a: { product: string; location: string; industry: string; niche: string; industryRate: string; pricing: string; usp: string }, profile: string, search = true, holes = false): Part[] {
  const rows: [string, string, string][] = [["Product/services", a.product, "<product or services>"], ["Location", a.location, "<location>"], ["Industry", a.industry, "<industry>"], ["Niche (if any)", a.niche.trim() || (holes ? "" : "None"), "<niche>"], ["Industry average rate", a.industryRate.trim() || (holes ? "" : "Not known to me, please tell me what it is"), "<industry average rate>"], ["My pricing range", a.pricing, "<pricing range>"], ["USP", a.usp, "<USP>"]];
  return [
    { text: `You are a seasoned serial entrepreneur who has started multiple companies. Now you are helping other entrepreneurs to establish their businesses and startups. Your job is to give feedback on my business and provide an unbiased opinion${search ? " which is based on real-time data" : ""}. Please understand and provide me feedback from 2 perspectives: the first one is my ideal customer's perspective and the second is as a fellow serial entrepreneur.\n` },
    ...rows.flatMap(([label, value, token]) => [{ text: `\n${label}: ` }, fill(value, token)]),
    { text: "\n\nHere is my ideal customer persona:\n" },
    fill(profile, "<your generated customer persona: demographic analysis, psychographic analysis, problem, fears, dream outcomes, objections, challenges, feelings and importance of solving it>"),
  ];
}

/** Rewrite a viral post: the owner's post, the framework they chose, and (when written) the persona's psychographics as context. */
export function rewritePromptParts(a: { framework: string; post: string }, psychographics: string): Part[] {
  const steps = FRAMEWORKS.find((f) => f.key === a.framework);
  return [
    fill(a.post, "<post content>"),
    { text: " - Rewrite using " },
    fill(steps ? `${steps.key} (${steps.steps})` : "", "<AIDA / PAS / BAB / FAB>"),
    ...(psychographics.trim() ? [{ text: "\n\nHere are my ICP psychographics, so the rewrite speaks to them:\n" }, fill(psychographics, "<your generated psychographic analysis>")] : []),
  ];
}

/** Content calendar: the owner's chosen copywriting framework, their company details and the persona's psychographics. */
export function calendarPromptParts(a: { framework: string; service: string; location: string; industry: string }, psychographics: string): Part[] {
  const steps = FRAMEWORKS.find((f) => f.key === a.framework);
  return [
    { text: "Create a Social media content based on the following framework, " },
    fill(steps ? `${steps.key} (${steps.steps})` : "", "<AIDA / PAS / BAB / FAB>"),
    { text: ".\nMake it for Instagram, Twitter & LinkedIn if I am posting everyday.\nGive me topics and content of the topics in a table format.\n\nBtw here are my company details:\n- Service: " },
    fill(a.service, "<service>"),
    { text: "\n- Location: " },
    fill(a.location, "<location>"),
    { text: "\n- Industry: " },
    fill(a.industry, "<industry>"),
    { text: "\n\nHere are my ICP psychographics:\n" },
    fill(psychographics, "<your generated psychographic analysis>"),
  ];
}
