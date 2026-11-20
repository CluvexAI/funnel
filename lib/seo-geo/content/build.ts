// The built-in writer: turns what the owner told us into a page, with no model and no invention. Every sentence comes from the keyword, the business, the
// city, the audience or a fact the owner typed. Where a section needs a fact that was not given, the section says so with [NEEDS: ...] instead of filling the
// gap. A model (ai.ts) can improve the wording, but only inside the same facts.

import { NEEDS, NEEDS_RE, type ContentDraft, type ContentFaq, type ContentInput, type ContentSection } from "./types";

const STOP = new Set(["the", "and", "for", "with", "from", "that", "this", "your", "you", "are", "our", "can", "how", "what", "why", "does", "best", "near", "into", "about", "have", "has", "was", "were", "will", "not", "but", "all", "any", "get"]);
/** Content words of a phrase, lower case. */
export const tokens = (s: string): string[] => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w));
/** Does the text mention every content word of the phrase (allowing plurals and endings)? */
export function mentions(textIn: string, phrase: string): boolean {
  const words = tokens(textIn);
  const need = tokens(phrase);
  return need.length > 0 && need.every((t) => { const stem = t.slice(0, Math.max(4, t.length - 2)); return words.some((w) => w.startsWith(stem) || t.startsWith(w.slice(0, Math.max(4, w.length - 2)))); });
}

const cap = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);
const sentence = (s: string): string => { const t = s.trim().replace(/[.!?;:,\s]+$/, ""); return t ? `${cap(t)}.` : ""; };
const cut = (s: string, max: number): string => (s.length <= max ? s : `${s.slice(0, max - 1).replace(/\s+\S*$/, "")}…`);
const bullets = (xs: string[]): string => xs.map((x) => `- ${cap(x.replace(/[.\s]+$/, ""))}`).join("\n");
const steps = (xs: string[]): string => xs.map((x, i) => `${i + 1}. ${cap(x.replace(/^(step\s*\d+\s*[:.)-]?|\d+\s*[.)]\s*)/i, "").replace(/[.\s]+$/, ""))}`).join("\n");

export type FactTag = "definition" | "include" | "price" | "step" | "proof" | "area" | "hours" | "mistake" | "about";
export type Facts = Record<FactTag, string[]>;

/** Sorts the owner's fact lines. A leading tag ("price: from 4,500") decides; otherwise the line is recognised by what it says. */
export function parseFacts(lines: string[]): Facts {
  const out: Facts = { definition: [], include: [], price: [], step: [], proof: [], area: [], hours: [], mistake: [], about: [] };
  for (const raw of lines) {
    const m = /^(definition|include|price|step|proof|area|hours|mistake|about)\s*:\s*(.+)$/i.exec(raw.trim());
    if (m) { out[m[1].toLowerCase() as FactTag].push(m[2].trim()); continue; }
    const l = raw.trim();
    if (/^step\s*\d|^\d+\s*[.)]\s/i.test(l)) out.step.push(l);
    else if (/(₹|\brs\.?\s*\d|\$\s*\d|€\s*\d|£\s*\d|\b(usd|inr|eur)\b|\bprice\b|\bcosts?\b|\bfrom\s+\d)/i.test(l)) out.price.push(l);
    else if (/(\bopen\b|\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b).*\d|\d\s*(am|pm)\b/i.test(l)) out.hours.push(l);
    else if (/(\d[\d,.]*\s*\+?\s*(years?|clients?|customers?|projects?|patients?|students?|reviews?)|\baward|\bcertified|\blicensed|\baccredited|\bsince\s+\d{4}|\bestablished\b)/i.test(l)) out.proof.push(l);
    else if (/\b(areas?|serve|serving|across|within\s+\d|km|miles)\b/i.test(l)) out.area.push(l);
    else out.about.push(l);
  }
  return out;
}

const inCity = (i: ContentInput): string => (i.city ? ` in ${i.city}` : "");
const firstSentence = (s: string): string => (s.split(/(?<=[.!?])\s+/)[0] ?? s).trim();

/** The page's sections for this kind of page, each from the facts that belong to it. */
function sectionsFor(i: ContentInput, f: Facts): ContentSection[] {
  const kw = i.keyword, biz = i.business;
  const body = (parts: string[], what: string): string => (parts.length ? parts.join("\n\n") : NEEDS(what));
  const list = (xs: string[], what: string): string => (xs.length ? bullets(xs) : NEEDS(what));
  const contact = [i.phone && `Call ${i.business} on ${i.phone}.`, i.email && `Email ${i.email}.`].filter(Boolean) as string[];
  switch (i.kind) {
    case "local": return [
      { heading: `${cap(kw)}${inCity(i)}`, body: body([...f.definition, ...f.about.slice(0, 2)].map(sentence), `what ${biz} does${inCity(i)}, in one or two sentences`) },
      { heading: `Which areas does ${biz} serve?`, body: body(f.area.map(sentence), "the areas or localities you serve") },
      { heading: `How much does ${kw} cost${inCity(i)}?`, body: body(f.price.map(sentence), "your prices, or a 'from' price") },
      { heading: `When is ${biz} open, and how do I reach you?`, body: body([...f.hours.map(sentence), ...contact], "opening hours and a phone number or email") },
      { heading: `Why do customers${inCity(i)} choose ${biz}?`, body: body(f.proof.map(sentence), "proof points: years in business, number of customers, certifications") },
    ];
    case "guide": return [
      { heading: `What is ${kw}?`, body: body(f.definition.length ? f.definition.map(sentence) : f.about.slice(0, 2).map(sentence), `a one or two sentence definition of ${kw}`) },
      { heading: `Why does ${kw} matter${i.audience ? ` for ${i.audience}` : ""}?`, body: body([...f.about.slice(2, 4), ...f.proof.slice(0, 1)].map(sentence), `why ${kw} matters, with one real number or example`) },
      { heading: `How do you do ${kw}, step by step?`, body: f.step.length ? steps(f.step) : NEEDS("the steps, one per line starting with step:") },
      { heading: "What mistakes should you avoid?", body: list(f.mistake.map((x) => x), "common mistakes, one per line starting with mistake:") },
      { heading: `How can ${biz} help?`, body: body([...f.include.map(sentence), ...f.price.map(sentence)], `how ${biz} helps, and what it costs`) },
    ];
    case "comparison": return [
      { heading: `What are the ${kw} options?`, body: list(f.include, `the options you are comparing, one per line starting with include:`) },
      { heading: `How do you choose between them?`, body: body(f.about.map(sentence), "how to choose: the questions that decide it") },
      { heading: `How much does ${kw} cost?`, body: body(f.price.map(sentence), "prices for each option") },
      { heading: `Why choose ${biz}?`, body: body(f.proof.map(sentence), "proof points: years in business, number of customers, certifications") },
    ];
    case "faq": return [
      { heading: `What is ${kw}?`, body: body([...f.definition, ...f.about.slice(0, 2)].map(sentence), `a one or two sentence definition of ${kw}`) },
      { heading: `How much does ${kw} cost${inCity(i)}?`, body: body(f.price.map(sentence), "your prices, or a 'from' price") },
    ];
    default: return [
      { heading: `What is ${kw}?`, body: body(f.definition.length ? f.definition.map(sentence) : f.about.slice(0, 2).map(sentence), `a one or two sentence definition of ${kw} in your words`) },
      { heading: `What does ${kw} include at ${biz}?`, body: list([...f.include, ...f.about.slice(2)], "what is included, one item per line starting with include:") },
      { heading: `How much does ${kw} cost${inCity(i)}?`, body: body(f.price.map(sentence), "your prices, or a 'from' price") },
      { heading: `How does ${kw} work, step by step?`, body: f.step.length ? steps(f.step) : NEEDS("the steps a customer goes through, one per line starting with step:") },
      { heading: `Why choose ${biz}${inCity(i)}?`, body: body(f.proof.map(sentence), "proof points: years in business, number of customers, certifications") },
    ];
  }
}

/**
 * The fact that answers a customer's question, or nothing. Questions about cost, hours, areas and steps go to the facts of that kind. Any other question is
 * answered only by a fact that carries nearly all of its words (so "does it hurt?" is never answered with a definition that merely shares the topic).
 */
export function answerFor(q: string, f: Facts): string {
  const l = q.toLowerCase();
  const join = (xs: string[], n = 2): string => xs.slice(0, n).map(sentence).join(" ");
  if (/\b(cost|price|prices|fee|fees|charge|charges|how much|rate|rates)\b/.test(l) && f.price.length) return join(f.price);
  if (/\b(open|opening|hours|timing|timings|when are you)\b/.test(l) && f.hours.length) return join(f.hours, 1);
  if (/\b(where|area|areas|serve|location|locations|deliver)\b/.test(l) && f.area.length) return join(f.area, 1);
  if (/\b(steps?|process|how does|how do i|how to)\b/.test(l) && f.step.length) return f.step.map((x, i) => `${i + 1}. ${cap(x.replace(/^(step\s*\d+\s*[:.)-]?|\d+\s*[.)]\s*)/i, "").replace(/[.\s]+$/, ""))}`).join(" ");
  if (/\b(include|included|includes|what do i get)\b/.test(l) && f.include.length) return join(f.include, 3);
  const want = tokens(q);
  const need = Math.max(2, Math.ceil(want.length * 0.7));
  const pool = [...f.include, ...f.proof, ...f.about, ...f.mistake, ...f.definition];
  const hit = pool.find((p) => want.filter((t) => mentions(p, t)).length >= need);
  return hit ? sentence(hit) : "";
}

/** FAQ: the owner's own questions, answered from the facts or left as a gap. Plus one question per section that has an answer. */
function faqsFor(i: ContentInput, f: Facts, sections: ContentSection[]): ContentFaq[] {
  const out: ContentFaq[] = [];
  for (const q of i.questions) {
    const a = answerFor(q, f);
    out.push({ q: q.endsWith("?") ? q : `${q}?`, a: a || NEEDS(`the answer to "${q}"`) });
  }
  for (const s of sections) {
    if (out.length >= 10) break;
    if (!s.heading.endsWith("?") || s.body.includes("[NEEDS:")) continue;
    if (out.some((x) => x.q === s.heading)) continue;
    out.push({ q: s.heading, a: sentence(firstSentence(s.body.replace(/^[-\d.\s]+/, ""))) });
  }
  return out;
}

export function slugOf(i: ContentInput): string {
  return `${i.keyword} ${i.city}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70);
}

/** The whole draft from the owner's inputs. Pure and deterministic. */
export function buildDraft(i: ContentInput): ContentDraft {
  const f = parseFacts(i.facts);
  const sections = sectionsFor(i, f);
  const aud = i.audience ? ` for ${i.audience}` : "";
  const lead = `${i.business} offers ${i.keyword}${aud}${inCity(i)}.`;
  const lead2 = f.definition[0] ? sentence(f.definition[0]) : f.about[0] ? sentence(f.about[0]) : "";
  const lead3 = f.proof[0] ? sentence(f.proof[0]) : "";
  const intro = [lead, lead2, lead3].filter(Boolean).join(" ");
  const takeaways = [f.price[0], f.proof[0], f.include[0], f.hours[0], f.area[0], f.step.length ? `${f.step.length} clear steps from start to finish` : ""].filter((x): x is string => !!x).slice(0, 5).map((x) => cap(x.replace(/[.\s]+$/, "")));
  const cta = i.phone ? `Call ${i.business} on ${i.phone}${i.email ? ` or email ${i.email}` : ""}.` : i.email ? `Email ${i.business} at ${i.email}.` : NEEDS("a phone number or email for the call to action");
  const h1 = `${cap(i.keyword)}${inCity(i)}`;
  return {
    title: cut(`${h1} | ${i.business}`, 60), description: cut(intro, 155), slug: slugOf(i), h1, intro, takeaways, sections, faqs: faqsFor(i, f, sections), cta,
  };
}

/** Every [NEEDS: ...] left in a draft, in page order. */
export function needsOf(d: ContentDraft): string[] {
  const all = [d.intro, ...d.takeaways, ...d.sections.flatMap((s) => [s.heading, s.body]), ...d.faqs.flatMap((q) => [q.q, q.a]), d.cta, d.title, d.description].join("\n");
  return [...all.matchAll(NEEDS_RE)].map((m) => m[0].replace(/^\[NEEDS:\s*|\]$/g, "").trim());
}
