// Ideal Customer Persona: the shape of a persona, how what the person typed is cleaned, how the model's answer is checked (it is
// untrusted text: every field is clamped, nothing is rendered as markup), and the plain-text brief the person can copy.

export interface PersonaInput {
  businessName: string;
  /** What the business sells, and what it does for people. */
  offer: string;
  /** Who already buys from them and likes it (optional, but it makes the persona far more accurate). */
  bestCustomers: string;
  /** Where the customers are: a city, region or country. */
  market: string;
  priceBand: string;
  goal: string;
  extra: string;
}

export interface Persona {
  name: string;
  tagline: string;
  whoTheyAre: string;
  demographics: { age: string; role: string; income: string; location: string; household: string };
  goals: string[];
  pains: string[];
  /** What happens in their life that makes them look for this, now. */
  triggers: string[];
  objections: string[];
  /** Where they spend time and look for answers. */
  channels: string[];
  messaging: { headline: string; hooks: string[]; proof: string[]; avoid: string[] };
  /** Who looks similar but is NOT a good customer. */
  notAFit: string[];
}

export interface PersonaSet {
  id: string;
  createdAt: number;
  input: PersonaInput;
  personas: Persona[];
  /** What the writer had to assume because the person did not say. */
  assumptions: string[];
}

export const LIMITS = { businessName: 80, offer: 700, bestCustomers: 700, market: 120, priceBand: 60, goal: 200, extra: 700 } as const;
export const MAX_PERSONAS = 3;

/** Plain text only: no angle brackets, no control characters, one space between words. */
export const clean = (v: unknown, max: number): string =>
  typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";

/** Same, but keeps line breaks (the longer free-text boxes). */
const cleanLines = (v: unknown, max: number): string =>
  typeof v === "string" ? v.replace(/\r/g, "").replace(/[\u0000-\u0009\u000b-\u001f\u007f<>]/g, " ").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max) : "";

export type Checked = { ok: true; input: PersonaInput; count: number } | { ok: false; error: string };

export function checkInput(raw: Record<string, unknown>): Checked {
  const input: PersonaInput = {
    businessName: clean(raw.businessName, LIMITS.businessName),
    offer: cleanLines(raw.offer, LIMITS.offer),
    bestCustomers: cleanLines(raw.bestCustomers, LIMITS.bestCustomers),
    market: clean(raw.market, LIMITS.market),
    priceBand: clean(raw.priceBand, LIMITS.priceBand),
    goal: clean(raw.goal, LIMITS.goal),
    extra: cleanLines(raw.extra, LIMITS.extra),
  };
  if (input.businessName.length < 2) return { ok: false, error: "Enter the business name." };
  if (input.offer.length < 15) return { ok: false, error: "Say what the business sells and what it does for people (a sentence or two)." };
  if (input.market.length < 2) return { ok: false, error: "Say where the customers are: a city, region or country." };
  const n = raw.count === undefined ? 2 : Number(raw.count);
  if (!Number.isInteger(n) || n < 1 || n > MAX_PERSONAS) return { ok: false, error: `Ask for 1 to ${MAX_PERSONAS} personas.` };
  return { ok: true, input, count: n };
}

const list = (v: unknown, items: number, each: number): string[] => (Array.isArray(v) ? v.map((x) => clean(x, each)).filter(Boolean).slice(0, items) : []);

/** One persona from the model's answer, or null when it is not usable. */
export function checkPersona(raw: unknown): Persona | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const d = (r.demographics && typeof r.demographics === "object" ? r.demographics : {}) as Record<string, unknown>;
  const m = (r.messaging && typeof r.messaging === "object" ? r.messaging : {}) as Record<string, unknown>;
  const p: Persona = {
    name: clean(r.name, 60),
    tagline: clean(r.tagline, 140),
    whoTheyAre: clean(r.whoTheyAre, 600),
    demographics: { age: clean(d.age, 40), role: clean(d.role, 80), income: clean(d.income, 60), location: clean(d.location, 80), household: clean(d.household, 80) },
    goals: list(r.goals, 5, 200),
    pains: list(r.pains, 5, 200),
    triggers: list(r.triggers, 4, 200),
    objections: list(r.objections, 5, 200),
    channels: list(r.channels, 6, 80),
    messaging: { headline: clean(m.headline, 160), hooks: list(m.hooks, 4, 160), proof: list(m.proof, 4, 160), avoid: list(m.avoid, 4, 160) },
    notAFit: list(r.notAFit, 4, 200),
  };
  // A persona with no name, or nothing about what they want or what hurts, is not worth keeping
  return p.name && p.whoTheyAre && p.goals.length && p.pains.length ? p : null;
}

export function checkAnswer(raw: unknown, wanted: number): { personas: Persona[]; assumptions: string[] } | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const personas = (Array.isArray(r.personas) ? r.personas : []).map(checkPersona).filter((p): p is Persona => p !== null).slice(0, wanted);
  return personas.length ? { personas, assumptions: list(r.assumptions, 8, 240) } : null;
}

const bullets = (title: string, items: string[]): string => (items.length ? `${title}\n${items.map((i) => `- ${i}`).join("\n")}\n\n` : "");

/** The persona set as plain text to paste into a document, an ad brief or a message to a team. */
export function personaBrief(set: Pick<PersonaSet, "input" | "personas" | "assumptions">): string {
  const head = `IDEAL CUSTOMER PERSONAS: ${set.input.businessName}\nMarket: ${set.input.market}\nOffer: ${set.input.offer.replace(/\s*\n\s*/g, " ")}\n\n`;
  const body = set.personas.map((p, i) => {
    const demo = Object.entries({ Age: p.demographics.age, Role: p.demographics.role, Income: p.demographics.income, Location: p.demographics.location, Household: p.demographics.household })
      .filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(" | ");
    return `PERSONA ${i + 1}: ${p.name}\n"${p.tagline}"\n\n${p.whoTheyAre}\n${demo ? `${demo}\n` : ""}\n`
      + bullets("What they want", p.goals) + bullets("What frustrates them", p.pains) + bullets("What makes them look now", p.triggers)
      + bullets("What holds them back", p.objections) + bullets("Where to reach them", p.channels)
      + (p.messaging.headline ? `Headline to try: ${p.messaging.headline}\n\n` : "")
      + bullets("Message angles", p.messaging.hooks) + bullets("Proof they need to see", p.messaging.proof) + bullets("Do not say", p.messaging.avoid)
      + bullets("Not a good fit", p.notAFit);
  }).join("\n----------\n\n");
  return `${head}${body}${bullets("ASSUMPTIONS (check these against your real customers)", set.assumptions)}`.trimEnd() + "\n";
}
