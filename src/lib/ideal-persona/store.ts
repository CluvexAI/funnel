// Saved Ideal Customer Persona sets, per reseller workspace (ambientDoc), so one reseller never sees another's.

import { randomBytes } from "node:crypto";
import { ambientDoc } from "@/lib/workspace-context";
import type { Analysis } from "./analysis-shape";
import { MAX_REWRITES, type Calendar, type Rewrite } from "./calendar-shape";
import type { Feedback } from "./feedback-shape";
import { checkPersona, clean, LIMITS, type Persona, type PersonaInput, type PersonaSet } from "./persona";

const io = ambientDoc("ideal-persona", "IDEAL_PERSONA_STORE_PATH", "ideal-persona.json");
export const MAX_SETS = 30;
export const SET_ID = /^ip_[a-f0-9]{10}$/;

export interface SetSummary { id: string; businessName: string; market: string; createdAt: number; personas: string[]; /** What the thumbnail needs, per persona. */ cards: { name: string; tagline: string; role: string; age: string; summary: string; channels: string[] }[] }

const readInput = (v: unknown): PersonaInput => {
  const r = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return { businessName: clean(r.businessName, LIMITS.businessName), offer: clean(r.offer, LIMITS.offer), bestCustomers: clean(r.bestCustomers, LIMITS.bestCustomers), market: clean(r.market, LIMITS.market), priceBand: clean(r.priceBand, LIMITS.priceBand), goal: clean(r.goal, LIMITS.goal), extra: clean(r.extra, LIMITS.extra), segment: clean(r.segment, LIMITS.segment), problem: clean(r.problem, LIMITS.problem), hesitation: clean(r.hesitation, LIMITS.hesitation), competitors: clean(r.competitors, LIMITS.competitors), industry: clean(r.industry, LIMITS.industry), niche: clean(r.niche, LIMITS.niche), industryRate: clean(r.industryRate, LIMITS.industryRate), usp: clean(r.usp, LIMITS.usp) };
};

const read = (): PersonaSet[] => {
  const raw = io.read() as { sets?: unknown } | null;
  if (!Array.isArray(raw?.sets)) return [];
  const out: PersonaSet[] = [];
  for (const s of raw!.sets as Partial<PersonaSet>[]) {
    if (!s || typeof s.id !== "string" || !SET_ID.test(s.id)) continue;
    const personas = (Array.isArray(s.personas) ? s.personas : []).map(checkPersona).filter((p): p is Persona => p !== null);
    if (!personas.length) continue;
    out.push({ id: s.id, createdAt: Number(s.createdAt) || 0, input: readInput(s.input), personas, assumptions: Array.isArray(s.assumptions) ? s.assumptions.map((a) => clean(a, 240)).filter(Boolean).slice(0, 8) : [] });
  }
  return out;
};
const write = (sets: PersonaSet[]) => io.write({ version: 1, sets });

export const listSets = (): SetSummary[] =>
  read().sort((a, b) => b.createdAt - a.createdAt).map((s) => ({ id: s.id, businessName: s.input.businessName, market: s.input.market, createdAt: s.createdAt, personas: s.personas.map((p) => p.name), cards: s.personas.map((p) => ({ name: p.name, tagline: p.tagline, role: p.demographics.role, age: p.demographics.age, summary: p.whoTheyAre.slice(0, 170), channels: p.channels.slice(0, 2) })) }));
export const getSet = (id: string): PersonaSet | null => (SET_ID.test(id) ? read().find((s) => s.id === id) ?? null : null);

/** Save a set. The oldest ones go when there are more than MAX_SETS. */
export function addSet(input: PersonaInput, answer: { personas: Persona[]; assumptions: string[] }, now = Date.now()): PersonaSet {
  const set: PersonaSet = { id: `ip_${randomBytes(5).toString("hex")}`, createdAt: now, input, personas: answer.personas, assumptions: answer.assumptions };
  write([...read(), set].sort((a, b) => a.createdAt - b.createdAt).slice(-MAX_SETS));
  return set;
}

/** Keep the deep analysis with one persona of a saved set. Returns the updated set, or null when the set or persona is gone. */
export function setAnalysis(id: string, index: number, analysis: Analysis): PersonaSet | null {
  const all = read();
  const set = all.find((s) => s.id === id);
  if (!set || !Number.isInteger(index) || index < 0 || index >= set.personas.length) return null;
  set.personas[index] = { ...set.personas[index], analysis };
  write(all);
  return set;
}

/** Keep the feedback analysis with one persona of a saved set. Returns the updated set, or null when the set or persona is gone. */
export function setFeedback(id: string, index: number, feedback: Feedback): PersonaSet | null {
  const all = read();
  const set = all.find((s) => s.id === id);
  if (!set || !Number.isInteger(index) || index < 0 || index >= set.personas.length) return null;
  set.personas[index] = { ...set.personas[index], feedback };
  write(all);
  return set;
}

/** Keep the content calendar with one persona of a saved set. Returns the updated set, or null when the set or persona is gone. */
export function setCalendar(id: string, index: number, calendar: Calendar): PersonaSet | null {
  const all = read();
  const set = all.find((s) => s.id === id);
  if (!set || !Number.isInteger(index) || index < 0 || index >= set.personas.length) return null;
  set.personas[index] = { ...set.personas[index], calendar };
  write(all);
  return set;
}

/** Keep a rewritten viral post at the top of one persona's list (only the newest ones are kept). Returns the updated set, or null when the set or persona is gone. */
export function addRewrite(id: string, index: number, rewrite: Rewrite): PersonaSet | null {
  const all = read();
  const set = all.find((s) => s.id === id);
  if (!set || !Number.isInteger(index) || index < 0 || index >= set.personas.length) return null;
  set.personas[index] = { ...set.personas[index], rewrites: [rewrite, ...(set.personas[index].rewrites ?? [])].slice(0, MAX_REWRITES) };
  write(all);
  return set;
}

export function removeSet(id: string): boolean {
  const all = read();
  const next = all.filter((s) => s.id !== id);
  if (next.length === all.length) return false;
  write(next);
  return true;
}
