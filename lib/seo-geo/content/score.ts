// How well a draft meets the citable-content standard (playbook 5.4). Deterministic, pure and quick enough to run on every keystroke in the editor. This is the
// content's own score: it is separate from the site's GEO, SEO and AEO scores, which it never changes.

import { scorePassage } from "../citability";
import { mentions, needsOf } from "./build";
import type { ContentCheck, ContentDraft, ContentInput } from "./types";

const words = (s: string): string[] => s.split(/\s+/).filter(Boolean);
const worth = (c: ContentCheck): number => (c.status === "pass" ? 1 : c.status === "warn" ? 0.5 : 0);

export interface ContentScore { score: number; checks: ContentCheck[]; needs: string[] }

export function scoreContent(d: ContentDraft, i: ContentInput): ContentScore {
  const checks: (ContentCheck & { w: number })[] = [];
  const add = (id: string, label: string, status: ContentCheck["status"], detail: string, fix: string, w = 1) => checks.push({ id, label, status, detail, fix: status === "pass" ? "" : fix, w });
  const kw = i.keyword;
  const first100 = words(`${d.intro} ${d.sections.map((s) => s.body).join(" ")}`).slice(0, 100).join(" ");
  const headings = d.sections.map((s) => s.heading);
  const needs = needsOf(d);

  // Keyword and entity placement
  add("kw-title", "Search phrase in the title", mentions(d.title, kw) ? "pass" : "fail", mentions(d.title, kw) ? "The title names what the page is about." : "The title does not contain the search phrase.", `Put "${kw}" in the title, near the start.`, 2);
  add("kw-h1", "Search phrase in the main heading", mentions(d.h1, kw) ? "pass" : "fail", mentions(d.h1, kw) ? "The H1 names the topic." : "The H1 does not contain the search phrase.", `Make the H1 say "${kw}".`, 2);
  add("kw-intro", "Search phrase in the first 100 words", mentions(first100, kw) ? "pass" : "fail", mentions(first100, kw) ? "The topic is named at the top." : "The first 100 words never name the topic.", "Name the topic in the first sentence.", 1);
  add("kw-h2", "Search phrase in a sub-heading", headings.some((h) => mentions(h, kw)) ? "pass" : "warn", headings.some((h) => mentions(h, kw)) ? "A sub-heading names the topic." : "No sub-heading names the topic.", "Use the search phrase in at least one H2.", 1);
  add("entity", "Business and place named at the top", mentions(d.intro, i.business) && (!i.city || mentions(d.intro, i.city)) ? "pass" : "warn", "The first paragraph should say who you are and where.", `Name ${i.business}${i.city ? ` and ${i.city}` : ""} in the first paragraph.`, 1);

  // Answer first
  const lead = (d.intro.split(/(?<=[.!?])\s+/)[0] ?? "").trim();
  const leadOk = lead.length > 0 && words(lead).length <= 40 && mentions(lead, kw);
  add("answer-first", "The answer comes first", leadOk ? "pass" : "fail", leadOk ? "The first sentence states the topic directly." : "The first sentence does not state the topic directly, or is too long.", "Open with one short sentence that says what this is and who it is for.", 3);

  // Passages that stand alone
  const bodies = d.sections.map((s) => s.body).filter((b) => b && !b.includes("[NEEDS:"));
  const scores = bodies.map((b) => scorePassage(b, null).total);
  const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
  add("passages", "Passages worth quoting", !scores.length ? "fail" : avg >= 55 ? "pass" : avg >= 38 ? "warn" : "fail", scores.length ? `Written sections average ${avg} out of 100 for being quotable.` : "No section is filled in yet.", "Add real specifics (numbers, prices, names) and write each section so it makes sense on its own.", 3);
  const sized = bodies.filter((b) => { const n = words(b).length; return n >= 40 && n <= 220; }).length;
  add("length", "Section length", !bodies.length ? "fail" : sized / bodies.length >= 0.6 ? "pass" : "warn", `${sized} of ${bodies.length} written sections are 40 to 220 words.`, "Aim for 80 to 170 words per section: enough to answer fully, short enough to quote.", 1);

  // Structure
  const q = headings.filter((h) => h.trim().endsWith("?")).length;
  add("q-headings", "Headings written as questions", q >= 2 ? "pass" : q === 1 ? "warn" : "fail", `${q} of ${headings.length} headings are questions.`, "Phrase headings as the question a customer would ask.", 2);
  const faqOk = d.faqs.filter((f) => !f.a.includes("[NEEDS:")).length;
  add("faq", "FAQ with real answers", faqOk >= 3 ? "pass" : faqOk >= 1 ? "warn" : "fail", `${faqOk} answered question${faqOk === 1 ? "" : "s"}.`, "Add at least three questions customers really ask, with answers from your own facts.", 2);
  add("takeaways", "Key takeaways", d.takeaways.length >= 3 ? "pass" : d.takeaways.length ? "warn" : "fail", `${d.takeaways.length} takeaway${d.takeaways.length === 1 ? "" : "s"}.`, "Add three to five short bullets that sum up the page.", 1);

  // Specifics and trust
  const numbers = (`${d.intro} ${d.sections.map((s) => s.body).join(" ")}`.match(/\d[\d,.]*/g) ?? []).length;
  add("specifics", "Real numbers and specifics", numbers >= 3 ? "pass" : numbers >= 1 ? "warn" : "fail", `${numbers} number${numbers === 1 ? "" : "s"} in the text.`, "Add the real figures you have: prices, timelines, years, counts.", 2);
  add("cta", "A clear next step", d.cta && !d.cta.includes("[NEEDS:") ? "pass" : "fail", d.cta && !d.cta.includes("[NEEDS:") ? "The page ends with a way to act." : "No call to action.", "Give a phone number or email so the reader can act.", 1);

  // Snippet text
  add("meta-title", "Title length", d.title.length >= 30 && d.title.length <= 60 ? "pass" : "warn", `${d.title.length} characters.`, "Keep the title between 30 and 60 characters.", 1);
  add("meta-desc", "Description length", d.description.length >= 70 && d.description.length <= 155 ? "pass" : "warn", `${d.description.length} characters.`, "Keep the description between 70 and 155 characters.", 1);

  // Honesty: nothing is left unfilled
  add("gaps", "Every gap filled", needs.length === 0 ? "pass" : "fail", needs.length === 0 ? "No missing facts." : `${needs.length} fact${needs.length === 1 ? "" : "s"} still missing.`, "Add the missing facts below, then write again, or type them straight into the page. Do not publish [NEEDS] text.", 4);

  const total = checks.reduce((a, c) => a + c.w, 0);
  return { score: Math.round((checks.reduce((a, c) => a + worth(c) * c.w, 0) / total) * 100), checks: checks.map(({ w: _w, ...c }) => c), needs };
}

// ---- AI search visibility readiness -----------------------------------------------------------------------------------------------------------------------

export interface VisibilityPart { id: "quotable" | "answerable" | "identifiable" | "provable"; label: string; text: string; score: number; weakest: ContentCheck[] }
export interface AiVisibility { score: number; parts: VisibilityPart[]; questions: string[]; nextFix: ContentCheck | null }

/** What each part of "AI search visibility" is made of: the checks above that decide whether an AI answer can find, understand, quote and trust the page. */
const PARTS: { id: VisibilityPart["id"]; label: string; text: string; weight: number; checks: string[] }[] = [
  { id: "quotable", label: "Quotable", text: "Passages an AI tool can lift whole: the right length, standing alone.", weight: 0.3, checks: ["passages", "length", "answer-first"] },
  { id: "answerable", label: "Answers the question", text: "Questions as headings, each answered; a FAQ and a summary.", weight: 0.3, checks: ["q-headings", "faq", "takeaways", "kw-intro"] },
  { id: "identifiable", label: "Names who and what", text: "The business, place and topic are named where they are read first.", weight: 0.2, checks: ["entity", "kw-title", "kw-h1", "kw-h2"] },
  { id: "provable", label: "Backed by facts", text: "Real numbers, no gaps, and a next step for the reader.", weight: 0.2, checks: ["specifics", "gaps", "cta"] },
];

/** The page's readiness to be picked up in AI answers (ChatGPT, Gemini, Perplexity, Google AI). It is a readiness score from the writing itself, not measured visibility:
 *  measure real visibility by asking the tracked questions and recording the answers in the AI visibility tracker. */
export function aiVisibility(d: ContentDraft, i: ContentInput): AiVisibility {
  const s = scoreContent(d, i);
  const by = new Map(s.checks.map((c) => [c.id, c]));
  const parts: VisibilityPart[] = PARTS.map((p) => {
    const cs = p.checks.map((id) => by.get(id)).filter((c): c is ContentCheck => !!c);
    const score = cs.length ? Math.round((cs.reduce((a, c) => a + worth(c), 0) / cs.length) * 100) : 0;
    return { id: p.id, label: p.label, text: p.text, score, weakest: cs.filter((c) => c.status !== "pass").sort((a, b) => worth(a) - worth(b)) };
  });
  const score = Math.round(PARTS.reduce((a, p, n) => a + p.weight * parts[n].score, 0));
  const questions = [...d.sections.map((x) => x.heading), ...d.faqs.map((f) => f.q)].map((q) => q.trim()).filter((q) => q.endsWith("?") && !q.includes("[NEEDS:")).filter((q, n, all) => all.indexOf(q) === n).slice(0, 12);
  const nextFix = parts.slice().sort((a, b) => a.score - b.score).flatMap((p) => p.weakest)[0] ?? null;
  return { score, parts, questions, nextFix };
}
