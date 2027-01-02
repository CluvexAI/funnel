// Ideal Customer Persona: the deep analysis of ONE persona (demographics, psychographics, market size, competitors, go-to-market copy).
// It comes from the AI writer, so it is untrusted: every field is clamped and plain text. The market figures are the writer's ESTIMATES,
// not researched data, and the screens say so.

import { checkCompetition, type Competition } from "./competition-shape";
import { clean, list, obj } from "./text";

export interface Share { label: string; pct: number }
export interface MarketLevel { size: string; note: string; location: Share[]; gender: Share[]; age: Share[]; profession: Share[] }
export interface Competitor { name: string; /** "named" = the owner named them; "type" = a kind of competitor, not a brand. */ kind: "named" | "type"; target: string; strength: string; gap: string; pricing: string }

export interface Demographics { ageRange: string; gender: string; income: string; education: string; jobTitles: string[]; maritalStatus: string; interests: string[] }
export interface Psychographics {
  goals: string[]; motivations: string[]; aspirations: string[]; fears: string[]; frustrations: string[]; beliefs: string[]; values: string[]; attitudes: string[];
  buyingTriggers: string[]; riskTolerance: string; trustFactors: string[]; purchaseObjections: string[]; decisionStyle: string;
}
export interface Market { basis: string; tam: MarketLevel; sam: MarketLevel; som: MarketLevel; cagr: { value: string; period: string; note: string } }
export interface Gtm {
  usps: string[];
  landingPage: { headline: string; subheadline: string; bullets: string[]; proof: string[]; cta: string };
  vsl: { title: string; scenes: { label: string; script: string }[] };
}
/** The idea evaluation: the entrepreneur's framework, eight sections of bullet points plus a five-year projection. */
export const EVAL_SECTIONS = [
  { key: "problem", title: "The problem people face without this solution" },
  { key: "icp", title: "The ideal customer who has this exact problem" },
  { key: "demographics", title: "Demographics and psychographics of the ideal customer" },
  { key: "market", title: "Total addressable market for this problem" },
  { key: "competition", title: "Direct and indirect competition" },
  { key: "usp", title: "How to build a unique selling point" },
  { key: "revenue", title: "Revenue models to consider" },
  { key: "pricing", title: "What to charge" },
] as const;
/** The customer speaking: seven questions answered in the first person. */
export const VOICE_SECTIONS = [
  { key: "problem", title: "Problem" },
  { key: "fears", title: "Fears" },
  { key: "objections", title: "Objections" },
  { key: "challenges", title: "Challenges to solve the problem" },
  { key: "dreamOutcomes", title: "Dream outcomes" },
  { key: "feelings", title: "Feelings about solving the problem" },
  { key: "importance", title: "How important solving the problem is" },
] as const;

export interface BulletSection { key: string; title: string; bullets: string[] }
export interface Projection { currency: string; assumptions: string[]; years: { year: number; customers: number; revenue: number; costs: number }[] }
export interface Evaluation { sections: BulletSection[]; projection: Projection | null }
export interface IcpVoice { sections: BulletSection[] }

export interface Core { demographics: Demographics; psychographics: Psychographics; market: Market; competitors: Competitor[] }
/** A report the AI wrote in Markdown from the owner's prompt, the way ChatGPT answers it: the idea evaluation or the customer in their own words. */
export interface Report {
  markdown: string;
  /** The evaluation only: competitors found by live searches (absent when no search data is connected). */
  competition?: Competition;
  /** Web pages the answer cites (only when the writer searched the web). */
  sources: { title: string; url: string }[];
  /** True when the writer searched the web for this report. False means it was written from the model's own knowledge. */
  searched: boolean;
  provider: string;
  model: string;
  createdAt: number;
}
export interface Reports { evaluation?: Report; voice?: Report; /** TAM / SAM / SOM / CAGR: market growth and industry trends. */ market?: Report }

/** Newer analyses hold the two reports as Markdown; older ones hold the structured `evaluation` and `voice` instead, and still show. */
export interface Analysis extends Core { createdAt: number; provider: string; gtm: Gtm; reports?: Reports; /** Older analyses were written without these two. */ evaluation?: Evaluation; voice?: IcpVoice }

const MAX_MD = 150_000;
const markdownOf = (v: unknown): string => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, MAX_MD) : "");

/** A stored report, or undefined when it is not usable. Sources keep only web addresses (http or https). */
export function checkReport(raw: unknown): Report | undefined {
  const r = obj(raw);
  const markdown = markdownOf(r.markdown);
  if (markdown.length < 200) return undefined;
  const seen = new Set<string>();
  const sources = (Array.isArray(r.sources) ? r.sources : []).map((s) => ({ title: clean(obj(s).title, 200), url: clean(obj(s).url, 600) }))
    .filter((s) => /^https?:\/\/[^\s]+$/i.test(s.url) && !seen.has(s.url) && seen.add(s.url)).slice(0, 40)
    .map((s) => ({ title: s.title || s.url.replace(/^https?:\/\/(www\.)?/i, "").split("/")[0], url: s.url }));
  const competition = checkCompetition(r.competition);
  return { markdown, sources, searched: r.searched === true, provider: clean(r.provider, 40), model: clean(r.model, 80), createdAt: Number(r.createdAt) || 0, ...(competition ? { competition } : {}) };
}

/** Percent shares that add up to about 100, rescaled to exactly 100. Anything else is not a breakdown, so it is dropped (never padded). */
export function checkShares(v: unknown, max = 6): Share[] {
  const rows = (Array.isArray(v) ? v : []).map((r) => ({ label: clean(obj(r).label, 40), pct: Number(obj(r).pct) }))
    .filter((r) => r.label && Number.isFinite(r.pct) && r.pct > 0 && r.pct <= 100).slice(0, max);
  const total = rows.reduce((s, r) => s + r.pct, 0);
  if (rows.length < 2 || total < 85 || total > 115) return [];
  const out = rows.map((r) => ({ label: r.label, pct: Math.round((r.pct * 100) / total) }));
  const off = 100 - out.reduce((s, r) => s + r.pct, 0);
  if (off) out.reduce((a, b) => (b.pct > a.pct ? b : a)).pct += off; // rounding goes to the biggest share
  return out;
}

const level = (v: unknown): MarketLevel => {
  const r = obj(v);
  return { size: clean(r.size, 60), note: clean(r.note, 200), location: checkShares(r.location), gender: checkShares(r.gender), age: checkShares(r.age), profession: checkShares(r.profession) };
};

/** What the first writer call returns, or null when it is not usable. */
export function checkCore(raw: unknown): Core | null {
  const r = obj(raw);
  const d = obj(r.demographics), p = obj(r.psychographics), m = obj(r.market), c = obj(m.cagr);
  const demographics: Demographics = {
    ageRange: clean(d.ageRange, 60), gender: clean(d.gender, 80), income: clean(d.income, 80), education: clean(d.education, 100),
    jobTitles: list(d.jobTitles, 6, 80), maritalStatus: clean(d.maritalStatus, 100), interests: list(d.interests, 8, 80),
  };
  const psychographics: Psychographics = {
    goals: list(p.goals, 4, 180), motivations: list(p.motivations, 4, 180), aspirations: list(p.aspirations, 4, 180), fears: list(p.fears, 4, 180),
    frustrations: list(p.frustrations, 4, 180), beliefs: list(p.beliefs, 4, 180), values: list(p.values, 4, 180), attitudes: list(p.attitudes, 4, 180),
    buyingTriggers: list(p.buyingTriggers, 4, 180), riskTolerance: clean(p.riskTolerance, 200), trustFactors: list(p.trustFactors, 4, 180),
    purchaseObjections: list(p.purchaseObjections, 4, 180), decisionStyle: clean(p.decisionStyle, 200),
  };
  const competitors: Competitor[] = (Array.isArray(r.competitors) ? r.competitors : []).map((x) => {
    const o = obj(x);
    return { name: clean(o.name, 80), kind: o.kind === "named" ? "named" as const : "type" as const, target: clean(o.target, 100), strength: clean(o.strength, 160), gap: clean(o.gap, 160), pricing: clean(o.pricing, 80) };
  }).filter((x) => x.name).slice(0, 5);
  // Without who they are and what moves them there is no analysis to show
  if (!demographics.ageRange && !demographics.jobTitles.length) return null;
  if (!psychographics.goals.length && !psychographics.fears.length && !psychographics.frustrations.length) return null;
  return {
    demographics, psychographics, competitors,
    market: { basis: clean(m.basis, 400), tam: level(m.tam), sam: level(m.sam), som: level(m.som), cagr: { value: clean(c.value, 60), period: clean(c.period, 40), note: clean(c.note, 200) } },
  };
}

/** What the second writer call returns (or what was stored under `gtm`), or null when it is not usable. */
export function checkGtm(raw: unknown): Gtm | null {
  const r = obj(raw);
  const lp = obj(r.landingPage), vsl = obj(r.vsl);
  const gtm: Gtm = {
    usps: list(r.usps, 4, 200),
    landingPage: { headline: clean(lp.headline, 160), subheadline: clean(lp.subheadline, 240), bullets: list(lp.bullets, 5, 160), proof: list(lp.proof, 4, 160), cta: clean(lp.cta, 60) },
    vsl: {
      title: clean(vsl.title, 120),
      scenes: (Array.isArray(vsl.scenes) ? vsl.scenes : []).map((s) => ({ label: clean(obj(s).label, 40), script: clean(obj(s).script, 500) })).filter((s) => s.label && s.script).slice(0, 8),
    },
  };
  return gtm.usps.length && gtm.landingPage.headline ? gtm : null;
}

const MIN_BULLETS = 3; // a section with fewer is not shown: it is better missing than thin

function bulletSections(raw: unknown, defs: readonly { key: string; title: string }[]): BulletSection[] {
  const r = obj(raw);
  return defs.map((d) => ({ key: d.key, title: d.title, bullets: list(r[d.key], 14, 240) })).filter((s) => s.bullets.length >= MIN_BULLETS);
}

/** Five years of customers, revenue and costs, all numbers. Anything else is dropped (a projection is never filled in). */
export function checkProjection(raw: unknown): Projection | null {
  const r = obj(raw);
  const years = (Array.isArray(r.years) ? r.years : []).slice(0, 5).map((y, i) => {
    const o = obj(y);
    return { year: i + 1, customers: Number(o.customers), revenue: Number(o.revenue), costs: Number(o.costs) };
  });
  const ok = (n: number) => Number.isFinite(n) && n >= 0 && n <= 1e15;
  if (years.length !== 5 || !years.every((y) => ok(y.customers) && ok(y.revenue) && ok(y.costs))) return null;
  return { currency: clean(r.currency, 12), assumptions: list(r.assumptions, 8, 240), years };
}

/** What the idea-evaluation call returns, or null when fewer than half of its sections are usable. */
export function checkEvaluation(raw: unknown): Evaluation | null {
  const r = obj(raw);
  const sections = bulletSections(r.sections, EVAL_SECTIONS);
  return sections.length >= EVAL_SECTIONS.length / 2 ? { sections, projection: checkProjection(r.projection) } : null;
}

/** What the customer-voice call returns, or null when fewer than half of its sections are usable. */
export function checkVoice(raw: unknown): IcpVoice | null {
  const sections = bulletSections(obj(raw).sections, VOICE_SECTIONS);
  return sections.length >= VOICE_SECTIONS.length / 2 ? { sections } : null;
}

/** A stored analysis, or undefined when it is missing or damaged. */
export function checkAnalysis(raw: unknown): Analysis | undefined {
  const r = obj(raw);
  const core = checkCore(r), gtm = checkGtm(r.gtm);
  if (!core || !gtm) return undefined;
  const evaluation = checkEvaluation(r.evaluation), voice = checkVoice(r.voice);
  const rep = obj(r.reports), repEval = checkReport(rep.evaluation), repVoice = checkReport(rep.voice), repMarket = checkReport(rep.market);
  const reports: Reports = { ...(repEval ? { evaluation: repEval } : {}), ...(repVoice ? { voice: repVoice } : {}), ...(repMarket ? { market: repMarket } : {}) };
  return { ...core, gtm, createdAt: Number(r.createdAt) || 0, provider: clean(r.provider, 60), ...(Object.keys(reports).length ? { reports } : {}), ...(evaluation ? { evaluation } : {}), ...(voice ? { voice } : {}) };
}

const lines = (title: string, items: string[]): string => (items.length ? `${title}\n${items.map((i) => `- ${i}`).join("\n")}\n\n` : "");
const one = (label: string, v: string): string => (v ? `${label}: ${v}\n` : "");
/** A long report cut to a size that is fine to send back to the AI as context. */
const briefPart = (md: string): string => (md.length > 2500 ? `${md.slice(0, 2500).trimEnd()} ...` : md);

function projectionText(p: Projection): string {
  const n = (v: number) => Math.round(v).toLocaleString("en");
  return `FIVE-YEAR PROJECTION (ESTIMATE${p.currency ? `, ${p.currency}` : ""})\n` + p.years.map((y) => `Year ${y.year}: ${n(y.customers)} customers, revenue ${n(y.revenue)}, costs ${n(y.costs)}, profit ${n(y.revenue - y.costs)}`).join("\n") + "\n" + lines("Assumptions", p.assumptions);
}

/** The analysis as plain text to paste into a document or a brief. Market figures are marked as estimates. `short` cuts each long report, for use as AI context. */
export function analysisBrief(a: Analysis, { short = false }: { short?: boolean } = {}): string {
  const report = (md: string) => (short ? briefPart(md) : md);
  const d = a.demographics, p = a.psychographics, m = a.market;
  const share = (title: string, rows: Share[]) => (rows.length ? `  ${title}: ${rows.map((r) => `${r.label} ${r.pct}%`).join(", ")}\n` : "");
  const level = (name: string, l: MarketLevel) => (l.size || l.location.length ? `${name}: ${l.size || "not estimated"}${l.note ? ` (${l.note})` : ""}\n${share("Location", l.location)}${share("Gender", l.gender)}${share("Age", l.age)}${share("Profession", l.profession)}` : "");
  return "DEMOGRAPHICS\n" + one("Age range", d.ageRange) + one("Gender", d.gender) + one("Income level", d.income) + one("Minimum education", d.education)
    + one("Job titles", d.jobTitles.join(", ")) + one("Marital status", d.maritalStatus) + one("Interests and hobbies", d.interests.join(", ")) + "\n"
    + "PSYCHOGRAPHICS\n\n" + lines("Goals", p.goals) + lines("Motivations", p.motivations) + lines("Aspirations", p.aspirations) + lines("Fears", p.fears)
    + lines("Frustrations", p.frustrations) + lines("Beliefs", p.beliefs) + lines("Values", p.values) + lines("Attitudes", p.attitudes) + lines("Buying triggers", p.buyingTriggers)
    + one("Risk tolerance", p.riskTolerance) + lines("Trust factors", p.trustFactors) + lines("Purchase objections", p.purchaseObjections) + one("Decision-making style", p.decisionStyle) + "\n"
    + "MARKET (AI ESTIMATES, NOT RESEARCHED DATA)\n" + level("TAM", m.tam) + level("SAM", m.sam) + level("SOM", m.som)
    + one("CAGR", [m.cagr.value, m.cagr.period].filter(Boolean).join(", ")) + one("How it was estimated", m.basis) + "\n"
    + (a.competitors.length ? "COMPETITORS\n" + a.competitors.map((c) => `- ${c.name}${c.kind === "type" ? " (a type, not a brand)" : ""}: target ${c.target || "not known"}; strength ${c.strength || "not known"}; gap ${c.gap || "not known"}; pricing ${c.pricing || "not known"}`).join("\n") + "\n\n" : "")
    + (a.reports?.evaluation ? `IDEA EVALUATION (REPORT${a.reports.evaluation.searched ? ", WRITTEN WITH WEB SEARCH" : ", FROM GENERAL KNOWLEDGE"})\n\n${report(a.reports.evaluation.markdown)}\n\n` : "")
    + (a.reports?.market ? `MARKET GROWTH AND INDUSTRY TRENDS (REPORT)\n\n${report(a.reports.market.markdown)}\n\n` : "")
    + (a.reports?.voice ? `THE CUSTOMER IN THEIR OWN WORDS (REPORT)\n\n${report(a.reports.voice.markdown)}\n\n` : "")
    + (a.evaluation ? "IDEA EVALUATION (AI OPINION FROM GENERAL KNOWLEDGE, NOT LIVE RESEARCH)\n\n" + a.evaluation.sections.map((s) => lines(s.title, s.bullets)).join("") + (a.evaluation.projection ? projectionText(a.evaluation.projection) : "") : "")
    + (a.voice ? "THE CUSTOMER IN THEIR OWN WORDS\n\n" + a.voice.sections.map((s) => lines(s.title, s.bullets)).join("") : "")
    + lines("UNIQUE SELLING PROPOSITIONS", a.gtm.usps)
    + `LANDING PAGE\n${a.gtm.landingPage.headline}\n${a.gtm.landingPage.subheadline ? a.gtm.landingPage.subheadline + "\n" : ""}\n` + lines("Bullets", a.gtm.landingPage.bullets) + lines("Proof", a.gtm.landingPage.proof) + (a.gtm.landingPage.cta ? `Button: ${a.gtm.landingPage.cta}\n\n` : "")
    + (a.gtm.vsl.scenes.length ? `VIDEO SALES LETTER SCRIPT${a.gtm.vsl.title ? `: ${a.gtm.vsl.title}` : ""}\n` + a.gtm.vsl.scenes.map((s) => `${s.label}: ${s.script}`).join("\n") + "\n\n" : "");
}
