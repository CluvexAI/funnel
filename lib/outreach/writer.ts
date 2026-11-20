// The email writer and the opener ("icebreaker") writer. Both always work without AI, from the owner's own facts; the model
// only improves the wording. Whatever the model returns is cleaned (no links, emails, phone numbers, markup), may use only the
// known {{variables}}, may not introduce a number the facts don't have, and is linted for spam wording. A draft that fails
// any of that is replaced by the built-in one. The owner reads and edits every draft; nothing here sends anything.

import { WRITER_SYSTEM, askAgent, onlyKnown } from "@/lib/seo-geo/ai";
import { supported } from "@/lib/seo-geo/page-optimizer/ai";
import { lintEmail, type Report } from "./deliverability";
import { cleanText } from "./model";
import { VARIABLES } from "./template";

export const TONES = ["friendly", "direct", "formal"] as const;
export type Tone = (typeof TONES)[number];
export interface WriteInput { offer: string; audience: string; goal: string; tone: Tone; facts: string[]; senderName: string; useAi: boolean }
export interface Draft { subject: string; body: string; alternatives: string[]; engine: "claude" | "builtin"; why: string; lint: Report }

const OUTREACH_SYSTEM = [
  WRITER_SYSTEM.split(" Titles are")[0],
  "You write ONE cold email from a person to a person: plain, specific, under 120 words, one idea and one question, no hype, no urgency, no capitals, at most one exclamation mark.",
  "Keep these variables exactly as written where they fit: {{first_name|there}}, {{company_name|your company}}, {{icebreaker|}}, and end the body with {{unsubscribe}} on its own line.",
  'Reply with JSON only: {"subject": string (under 60 characters), "body": string, "alternatives": [up to 3 other subjects]}.',
].join(" ");

export function cleanInput(raw: Record<string, unknown>): WriteInput | { error: string } {
  const offer = cleanText(raw.offer, 240), audience = cleanText(raw.audience, 160), goal = cleanText(raw.goal, 160);
  const facts = (Array.isArray(raw.facts) ? raw.facts : typeof raw.facts === "string" ? raw.facts.split("\n") : []).map((f) => cleanText(f, 200)).filter(Boolean).slice(0, 8);
  if (!offer) return { error: "Say what you offer, in a sentence." };
  return { offer, audience, goal: goal || "a short call", tone: (TONES as readonly string[]).includes(raw.tone as string) ? (raw.tone as Tone) : "friendly", facts, senderName: cleanText(raw.senderName, 60), useAi: raw.useAi !== false };
}

const lc = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);

/** The built-in draft: only the owner's own words, slotted into a plain structure. */
export function builtinEmail(i: WriteInput): { subject: string; body: string; alternatives: string[] } {
  const hello = i.tone === "formal" ? "Dear {{first_name|there}}," : i.tone === "direct" ? "{{first_name|Hello}}," : "Hi {{first_name|there}},";
  const who = i.audience ? `I work with ${lc(i.audience)}` : "I wanted to reach out";
  const what = `${who} on ${lc(i.offer).replace(/[.]+$/, "")}.`;
  const extra = i.facts.length ? ` ${i.facts.slice(0, 2).map((f) => f.replace(/[.]+$/, "")).join(". ")}.` : "";
  const ask = `Would you be open to ${lc(i.goal).replace(/[?.]+$/, "")}?`;
  const sign = i.tone === "formal" ? "Kind regards," : "Thanks,";
  const body = [hello, "{{icebreaker|}}", `${what}${extra}`, ask, `${sign}\n{{sender_name}}`, "{{unsubscribe}}"].join("\n\n");
  return {
    subject: "A question for {{company_name|you}}",
    body,
    alternatives: ["Quick question, {{first_name|there}}", `${i.offer.split(/\s+/).slice(0, 4).join(" ")} for {{company_name|your team}}`, "Worth a short conversation?"].map((s) => s.slice(0, 60)),
  };
}

/** Model text kept as a plain multi-line message: no markup, links, emails or phone numbers; variables kept; unknown variables removed. */
export function cleanBody(v: unknown, max = 1400): string {
  let s = typeof v === "string" ? v : "";
  s = s.replace(/\r/g, "").replace(/<[^>]*>/g, " ").replace(/https?:\/\/\S+|www\.\S+/gi, "").replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "").replace(/\+?\d[\d\s().-]{6,}\d/g, "");
  s = s.replace(/[*_`#>]+/g, "").replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  s = s.replace(/\{\{\s*([a-z_]+)\s*(\|[^}]*)?\}\}/gi, (m, name: string) => ((VARIABLES as readonly string[]).includes(name.toLowerCase()) || name.toLowerCase() === "unsubscribe" ? m : ""));
  return s.slice(0, max).trim();
}

export async function writeEmail(i: WriteInput, run: (fn: () => Promise<Omit<Draft, "lint">>) => Promise<Omit<Draft, "lint">> = (fn) => fn()): Promise<Draft> {
  const base = builtinEmail(i);
  const done = (d: Omit<Draft, "lint">): Draft => ({ ...d, lint: lintEmail(d.subject, d.body) });
  if (!i.useAi) return done({ ...base, engine: "builtin", why: "" });
  const out = await run(async () => {
    const source = [i.offer, i.audience, i.goal, ...i.facts].join(" ");
    const r = await askAgent("outreach-writer", "write_email", `${OUTREACH_SYSTEM} Tone: ${i.tone}.`, JSON.stringify({ offer: i.offer, audience: i.audience, goal: i.goal, facts: i.facts, sender: i.senderName }), i.offer, 900);
    if (!r.json) return { ...base, engine: "builtin" as const, why: r.why };
    let body = cleanBody(r.json.body);
    const subject = cleanBody(r.json.subject, 80).replace(/\n/g, " ").slice(0, 70);
    if (!subject || !body) return { ...base, engine: "builtin" as const, why: "The AI draft was empty, so the built-in draft is shown." };
    if (!/\{\{\s*unsubscribe\s*\}\}/i.test(body)) body = `${body}\n\n{{unsubscribe}}`;
    const spoken = body.replace(/\{\{[^}]*\}\}/g, " ");
    if (spoken.split(/\s+/).filter(Boolean).length > 150) return { ...base, engine: "builtin" as const, why: "The AI draft was too long, so the built-in draft is shown." };
    if (onlyKnown(spoken, source) === "") return { ...base, engine: "builtin" as const, why: "The AI draft used a number you didn't give it, so the built-in draft is shown." };
    const claim = /\b(we|i|our team)\s+(have\s+)?(helped|increased|grew|doubled|tripled|saved|delivered|built|worked with)\b|\b(clients?|customers?)\s+(like|such as|including)\b|\b(award|certified|years of experience|trusted by|proven|guarantee)/i.exec(spoken);
    if (claim && !source.toLowerCase().includes((claim[0].toLowerCase().split(/\s+/).pop() ?? "").trim() || "\u0001")) return { ...base, engine: "builtin" as const, why: "The AI draft made a claim you didn't give it, so the built-in draft is shown." };
    const alts = (Array.isArray(r.json.alternatives) ? r.json.alternatives : []).map((a) => cleanBody(a, 80).replace(/\n/g, " ").slice(0, 70)).filter(Boolean).slice(0, 3);
    return { subject, body, alternatives: alts.length ? alts : base.alternatives, engine: "claude" as const, why: "" };
  });
  return done(out);
}

// ── Openers ──────────────────────────────────────────────────────────────────

export interface OpenerFacts { id: string; firstName: string; title: string; company: string; domain: string }

/** Built-in opener: a plain statement of what we know. Empty when we know too little to say anything true. */
export function builtinOpener(p: OpenerFacts): string {
  if (p.title && p.company) return `I saw that you're ${/^(the|a|an)\b/i.test(p.title) ? "" : "the "}${lc(p.title)} at ${p.company}.`;
  if (p.company) return `I came across ${p.company}.`;
  if (p.domain) return `I came across ${p.domain}.`;
  return "";
}

export async function writeOpeners(people: OpenerFacts[], facts: string[], useAi: boolean): Promise<{ lines: Record<string, string>; engine: "claude" | "builtin"; why: string }> {
  const lines: Record<string, string> = Object.fromEntries(people.map((p) => [p.id, builtinOpener(p)]));
  if (!useAi || !people.length) return { lines, engine: "builtin", why: "" };
  const r = await askAgent("outreach-writer", "write_openers", `${OUTREACH_SYSTEM.split(" You write ONE")[0]} For each person write ONE opener sentence (under 25 words) that uses only their own title, company and website, plus at most one of the owner's facts. Do not pretend you read their work. Reply with JSON only: {"openers": [{"id": string, "line": string}]}.`, JSON.stringify({ owner_facts: facts, people: people.map((p) => ({ id: p.id, title: p.title, company: p.company, website: p.domain })) }), "openers", 1200);
  if (!r.json) return { lines, engine: "builtin", why: r.why };
  let used = 0;
  for (const row of (Array.isArray(r.json.openers) ? r.json.openers : []) as Record<string, unknown>[]) {
    const p = people.find((x) => x.id === row.id);
    const line = cleanBody(row.line, 200).replace(/\n/g, " ");
    if (!p || !line || line.split(/\s+/).length > 30) continue;
    const source = [p.title, p.company, p.domain, ...facts].join(" ");
    if (onlyKnown(line, source) === "" || !supported(line.replace(/\b(i|saw|that|you|you're|your|the|at|and|is|a|an|of|for|to|with|came|across|noticed|work|on)\b/gi, " ").trim() || "x", source, 0.6)) continue;
    lines[p.id] = line; used++;
  }
  return { lines, engine: used ? "claude" : "builtin", why: used ? "" : "The AI openers went beyond what you know about these people, so plain ones were used." };
}
