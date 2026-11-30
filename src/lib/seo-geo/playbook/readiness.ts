// E-E-A-T (experience, expertise, authoritativeness, trust) and the other parameters to optimize, as one readiness picture. Pure. Every line comes from a scan
// check or from data the owner entered in the toolkit, and says which: nothing is guessed. A line that cannot be measured is "unknown" and left out of the score.

import type { Check } from "../types";
import type { StepView } from "./derive";
import { briefComplete, type Extras } from "./extras";

export type Dimension = "experience" | "expertise" | "authority" | "trust";
export interface Line { id: string; label: string; status: "pass" | "warn" | "fail" | "unknown"; detail: string; fix: string; step?: string; from: "scan" | "data" }
export interface EeatResult { score: number | null; dimensions: { id: Dimension; label: string; blurb: string; score: number | null; lines: Line[] }[]; ymyl: boolean; weakest: Line[] }

/** Topics judged on credentials (health, money, legal, safety). A guess from the words used, so the guide asks rather than assumes. */
export const YMYL_RE = /\b(dent(al|ist|istry)|doctor|clinic|medical|medicine|health|hospital|therap(y|ist)|physio|surgery|surgeon|skin|cosmetic|pharmac|diet|nutrition|mental|treatment|insurance|loan|mortgage|invest(ment|ing)?|tax|accountant|financ(e|ial)|credit|legal|lawyer|attorney|advocate|solicitor|visa|immigration|safety|electrician|gas|fire|child ?care|baby)\b/i;
export const isYmyl = (...texts: string[]): boolean => YMYL_RE.test(texts.join(" "));

export const DIM_LABEL: Record<Dimension, { label: string; blurb: string }> = {
  experience: { label: "Experience", blurb: "First-hand proof: real numbers, real customers, real results." },
  expertise: { label: "Expertise", blurb: "Named people with real knowledge, and credentials where they matter." },
  authority: { label: "Authoritativeness", blurb: "Others vouch for you: profiles, sources, mentions." },
  trust: { label: "Trust", blurb: "A real, reachable business with honest, current pages." },
};

const worth = (s: Line["status"]): number => (s === "pass" ? 1 : s === "warn" ? 0.5 : 0);
const avg = (lines: Line[]): number | null => { const m = lines.filter((l) => l.status !== "unknown"); return m.length ? Math.round((m.reduce((a, l) => a + worth(l.status), 0) / m.length) * 100) : null; };

export function eeat(checks: Check[], data: Extras, extra: { ymylText?: string } = {}): EeatResult {
  const by = new Map(checks.map((c) => [c.id, c]));
  const scan = (id: string, label: string, step?: string): Line => {
    const c = by.get(id);
    return c ? { id, label, status: c.status, detail: c.detail, fix: c.status === "pass" ? "" : c.fix, step, from: "scan" } : { id, label, status: "unknown", detail: "Scan the website to measure this.", fix: "", step, from: "scan" };
  };
  const mk = (id: string, label: string, status: Line["status"], detail: string, fix: string, step?: string): Line => ({ id, label, status, detail, fix: status === "pass" ? "" : fix, step, from: "data" });
  const proofs = data.brief.differentiators.filter((d) => d.proof).length;
  const people = data.people;
  const ymyl = isYmyl(extra.ymylText ?? "", data.brief.category, data.brief.name, ...data.keywords.map((k) => k.term));
  const reviewer = people.some((p) => p.reviewer);
  const credited = people.filter((p) => p.credentials).length;
  const linkedMentions = data.links.mentions.filter((m) => m.linked).length;

  const dims: Record<Dimension, Line[]> = {
    experience: [
      scan("numbers", "Real numbers and specifics", "facts"),
      scan("reviews", "Customer reviews shown", "reviews"),
      mk("proof", "Proof behind what sets you apart", data.brief.differentiators.length === 0 ? "unknown" : proofs >= 3 ? "pass" : proofs >= 1 ? "warn" : "fail", data.brief.differentiators.length ? `${proofs} of ${data.brief.differentiators.length} differentiators have proof.` : "No differentiators entered in the brand brief.", "Give each thing that sets you apart a proof: a number, a certificate, a client.", "brand-brief"),
    ],
    expertise: [
      scan("author", "A named author or owner on key pages", "experts"),
      mk("people", "Named people with a bio", people.length === 0 ? "fail" : people.every((p) => p.bio) ? "pass" : "warn", people.length ? `${people.length} ${people.length === 1 ? "person" : "people"} entered.` : "No people entered.", "Add the owner and key specialists with a short true bio and a photo.", "experts"),
      mk("credentials", "Credentials stated and checkable", people.length === 0 ? "unknown" : credited > 0 ? "pass" : "warn", credited ? `${credited} with credentials entered.` : "No credentials entered.", "State only credentials you can show (a licence number, a degree, a membership).", "experts"),
      mk("reviewer", ymyl ? "A qualified reviewer (your topic is judged on credentials)" : "A named reviewer (optional for your topic)", reviewer ? "pass" : ymyl ? "fail" : "unknown", reviewer ? "A reviewer is named." : ymyl ? "Health, money, legal and safety topics are judged on credentials, and no reviewer is named." : "Not needed unless you cover health, money, legal or safety topics.", "Add a qualified reviewer, show their credentials, and never state a credential that cannot be shown.", "experts"),
      mk("person-links", "Profile links for each person", people.length === 0 ? "unknown" : people.every((p) => p.sameAs.length) ? "pass" : "warn", people.length ? `${people.filter((p) => p.sameAs.length).length} of ${people.length} have profile links.` : "No people entered.", "Add each person's LinkedIn or professional profile so their Person markup links to a real identity.", "people-schema"),
    ],
    authority: [
      scan("same-as", "Official profiles linked from the site", "profiles"),
      scan("sources", "Links to trusted sources", "sources"),
      scan("wikidata", "Knowledge-base entry (only if you are notable)", "entity"),
      mk("mentions", "Mentions elsewhere that link to you", data.links.mentions.length === 0 ? "unknown" : linkedMentions >= 3 ? "pass" : linkedMentions >= 1 ? "warn" : "fail", data.links.mentions.length ? `${linkedMentions} of ${data.links.mentions.length} mentions link to you.` : "No mentions recorded yet.", "Record where you are mentioned; ask politely for a link where there is none.", "mentions"),
    ],
    trust: [
      scan("about", "An About page", "trust-pages"),
      scan("contact", "A way to get in touch", "trust-pages"),
      scan("policies", "Privacy and terms pages", "trust-pages"),
      scan("https", "Secure connection (HTTPS)", "speed"),
      scan("dates", "Pages show when they were updated", "dates"),
      mk("brief", "One clear definition of the business", briefComplete(data.brief) ? "pass" : data.brief.name || data.brief.category ? "warn" : "fail", briefComplete(data.brief) ? "The brand brief is complete." : "The brand brief is incomplete.", "Fill in the brand brief so every page and profile describes you the same way.", "brand-brief"),
    ],
  };
  const dimensions = (Object.keys(dims) as Dimension[]).map((id) => ({ id, ...DIM_LABEL[id], score: avg(dims[id]), lines: dims[id] }));
  const all = dimensions.flatMap((d) => d.lines);
  const weakest = all.filter((l) => l.status === "fail" || l.status === "warn").sort((a, b) => worth(a.status) - worth(b.status)).slice(0, 5);
  return { score: avg(all), dimensions, ymyl, weakest };
}

export interface ParamGroup { id: string; label: string; blurb: string; steps: string[] }
export const PARAMETERS: readonly ParamGroup[] = [
  { id: "keywords", label: "Money keywords", blurb: "The searches that bring buyers, one page each.", steps: ["market", "money-keywords", "map-keywords", "longtail", "prompts", "new-pages"] },
  { id: "eeat", label: "E-E-A-T", blurb: "Proof, named experts, outside vouching and trust pages.", steps: ["brand-brief", "experts", "bios", "trust-pages", "reviews", "sources", "dates", "people-schema"] },
  { id: "crawl", label: "AI and search access", blurb: "Bots can reach and read the site.", steps: ["crawler-policy", "bot-access", "readable", "llms", "speed"] },
  { id: "content", label: "Answer-ready content", blurb: "Answer first, quotable, specific.", steps: ["titles", "answer-first", "questions", "faq", "facts", "internal"] },
  { id: "schema", label: "Structured data", blurb: "Facts stated in a form machines read.", steps: ["profiles", "org-schema", "page-schema", "validate"] },
  { id: "offsite", label: "Off-site authority", blurb: "What others say about you.", steps: ["directories", "review-sites", "pr", "guest-posts", "mentions", "community", "entity"] },
  { id: "conversion", label: "Conversion", blurb: "A visit becomes an enquiry.", steps: ["primary-action", "tap-to-call", "short-form", "proof-near-action", "tracking"] },
  { id: "measure", label: "Measurement", blurb: "Baseline, monthly checks and a roadmap.", steps: ["run-scan", "baseline-ai", "monthly-ai", "rescan", "source-map", "refresh", "roadmap", "key-pages"] },
];

export interface ParamResult { id: string; label: string; blurb: string; done: number; total: number; percent: number; next: string | null }
/** How far each parameter group is, counting skipped steps out. `next` is the first open step of the group that is not waiting on another. */
export function parameterProgress(views: StepView[]): ParamResult[] {
  const v = new Map(views.map((s) => [s.id, s]));
  return PARAMETERS.map((g) => {
    const mine = g.steps.map((id) => v.get(id)).filter((s): s is StepView => !!s && s.state !== "skipped");
    const done = mine.filter((s) => s.state === "done").length;
    const next = mine.filter((s) => s.state !== "done" && s.blockedBy.length === 0).sort((a, b) => a.rank - b.rank)[0]?.id ?? null;
    return { id: g.id, label: g.label, blurb: g.blurb, done, total: mine.length, percent: mine.length ? Math.round((done / mine.length) * 100) : 100, next };
  });
}
