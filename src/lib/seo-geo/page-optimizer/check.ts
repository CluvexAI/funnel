// The Page Optimizer's checks: one page, one target search. Deterministic: no model and no network. The result is the page's own score and checklist; it never
// changes the site's GEO, SEO or AEO scores. Long-tail coverage uses word overlap, not AI.

import { scorePassage } from "../citability";
import { mentions, tokens } from "../content/build";
import type { PageFacts } from "./analyze";

export type Intent = "informational" | "commercial" | "transactional" | "local" | "comparison";
export const INTENTS: readonly Intent[] = ["informational", "commercial", "transactional", "local", "comparison"];
export const INTENT_LABEL: Record<Intent, string> = { informational: "Information: how to, what is", commercial: "Research before buying", transactional: "Ready to buy or book", local: "Local: near me, in a city", comparison: "Comparing options" };

export type Group = "placement" | "answer" | "structure" | "longtail" | "faq" | "trust" | "links" | "conversion" | "consistency";
export const GROUP_LABEL: Record<Group, string> = { placement: "Search phrase and entity", answer: "Answer first", structure: "Structure", longtail: "Long-tail questions", faq: "FAQ and structured data", trust: "Trust", links: "Links", conversion: "Next step and conversion", consistency: "Business details" };

export interface PageCheck { id: string; group: Group; label: string; status: "pass" | "warn" | "fail" | "unknown"; detail: string; fix: string; weight: number }
export type Coverage = "heading" | "faq" | "body" | "missing";

export interface PageInput { keyword: string; intent: Intent; longtail: string[]; business: string; city: string }
export interface PageResult { score: number | null; checks: PageCheck[]; coverage: { q: string; status: Coverage }[] }

const worth = (c: PageCheck): number => (c.status === "pass" ? 1 : c.status === "warn" ? 0.5 : 0);
const words = (s: string): number => s.split(/\s+/).filter(Boolean).length;

/** Share of the question's content words that appear in the text (0 to 1). */
export function overlap(text: string, phrase: string): number {
  const want = tokens(phrase);
  if (!want.length) return 0;
  return want.filter((t) => mentions(text, t)).length / want.length;
}

export function coverageOf(f: PageFacts, longtail: string[]): { q: string; status: Coverage }[] {
  const headingText = f.headings.map((h) => h.text);
  const faqQs = [...f.faq.questions, ...f.faq.schemaQuestions];
  return longtail.map((q) => {
    if (headingText.some((h) => overlap(h, q) >= 0.7)) return { q, status: "heading" as const };
    if (faqQs.some((h) => overlap(h, q) >= 0.7)) return { q, status: "faq" as const };
    if (f.passages.some((p) => overlap(p.text, q) >= 0.7)) return { q, status: "body" as const };
    return { q, status: "missing" as const };
  });
}

export function checkPage(f: PageFacts, input: PageInput): PageResult {
  const c: PageCheck[] = [];
  const add = (id: string, group: Group, label: string, status: PageCheck["status"], detail: string, fix: string, weight = 1) => c.push({ id, group, label, status, detail, fix: status === "pass" || status === "unknown" ? "" : fix, weight });
  const kw = input.keyword;
  const slugText = f.path.replace(/[-_/]+/g, " ");
  const h2s = f.headings.filter((h) => h.level === 2);
  const first100 = f.text.split(/\s+/).slice(0, 100).join(" ");

  // Search phrase and entity
  add("kw-title", "placement", "Search phrase in the title", mentions(f.title, kw) ? "pass" : "fail", f.title ? `Title: "${f.title}".` : "The page has no title.", `Put "${kw}" in the title, near the start.`, 3);
  add("kw-h1", "placement", "Search phrase in the main heading", !f.h1.length ? "fail" : mentions(f.h1.join(" "), kw) ? "pass" : "fail", f.h1.length ? `H1: "${f.h1[0]}".` : "The page has no H1.", `Make the H1 say "${kw}".`, 3);
  add("kw-first", "placement", "Search phrase in the first 100 words", mentions(first100, kw) ? "pass" : "fail", "Where the topic is first named.", "Name the topic in the first sentence.", 2);
  add("kw-h2", "placement", "Search phrase in a sub-heading", h2s.some((h) => mentions(h.text, kw)) ? "pass" : "warn", `${h2s.length} sub-headings (H2).`, "Use the search phrase, or a close variant, in one H2.", 1);
  add("kw-slug", "placement", "Search phrase in the address", mentions(slugText, kw) ? "pass" : "warn", `Address: ${f.path}`, "Use a short, readable address that names the topic. Change it only on a new page, or add a redirect.", 1);
  add("kw-desc", "placement", "Search phrase in the description", !f.description ? "fail" : mentions(f.description, kw) ? "pass" : "warn", f.description ? `${f.description.length} characters.` : "The page has no meta description.", `Write a 120 to 155 character description that says "${kw}" and what the visitor gets.`, 1);
  add("title-len", "placement", "Title length", !f.title ? "fail" : f.title.length >= 30 && f.title.length <= 60 ? "pass" : "warn", `${f.title.length} characters.`, "Keep the title between 30 and 60 characters.", 1);
  const t = input.business, city = input.city;
  add("entity-top", "placement", "Business and place named near the top", !t ? "unknown" : mentions(`${f.h1.join(" ")} ${first100}`, t) && (!city || mentions(`${f.h1.join(" ")} ${first100}`, city)) ? "pass" : "warn", t ? "Who you are and where, in the first lines." : "Enter the business name to check this.", `Name ${t || "the business"}${city ? ` and ${city}` : ""} in the first paragraph.`, 1);

  // Answer first
  const lead = f.firstParagraph;
  const leadWords = words(lead);
  const leadSentence = (lead.split(/(?<=[.!?])\s+/)[0] ?? "").trim();
  add("answer-first", "answer", "The answer comes first", !lead ? "fail" : mentions(leadSentence, kw) && words(leadSentence) <= 40 ? "pass" : mentions(lead, kw) ? "warn" : "fail", lead ? `First paragraph: ${leadWords} words.` : "There is no opening paragraph under the heading.", "Open with one short sentence that says what this is and who it is for, then give context.", 4);
  add("lead-size", "answer", "Opening paragraph is short", !lead ? "unknown" : leadWords <= 60 ? "pass" : leadWords <= 90 ? "warn" : "fail", `${leadWords} words.`, "Keep the opening answer to 40 to 60 words, and move the background below it.", 1);
  const defn = /\b\w+\s+(is|are|means|refers to|helps|offers|provides)\s/i.test(lead);
  add("definition", "answer", "A plain statement of what it is", !lead ? "unknown" : defn ? "pass" : "warn", "A definition-style sentence is easy to quote.", `Add a sentence like "${t || "Your business"} is a ... that ... for ... in ...".`, 1);

  // Structure
  add("one-h1", "structure", "Exactly one H1", f.h1.length === 1 ? "pass" : "fail", `${f.h1.length} H1 heading${f.h1.length === 1 ? "" : "s"}.`, f.h1.length ? "Keep one H1 and turn the others into H2." : "Add one H1 that names the topic.", 2);
  let skipped = 0, prev = 0;
  for (const h of f.headings) { if (prev && h.level > prev + 1) skipped++; prev = h.level; }
  add("levels", "structure", "No skipped heading levels", !f.headings.length ? "fail" : skipped === 0 ? "pass" : "warn", skipped ? `${skipped} jump${skipped === 1 ? "" : "s"} (for example H2 to H4).` : "Headings go in order.", "Do not skip levels: an H3 sits under an H2.", 1);
  const qh = f.headings.filter((h) => h.level >= 2 && /\?\s*$/.test(h.text)).length;
  add("q-headings", "structure", "Headings written as questions", qh >= 3 ? "pass" : qh >= 1 ? "warn" : "fail", `${qh} of ${h2s.length + f.headings.filter((h) => h.level > 2).length} sub-headings are questions.`, "Phrase headings as the question a customer would ask, and answer it in the first sentence below.", 3);
  const wantsList = input.intent === "informational" || input.intent === "commercial" || input.intent === "comparison";
  add("lists", "structure", "Lists where steps or options are described", f.lists > 0 ? "pass" : wantsList ? "warn" : "unknown", `${f.lists} list${f.lists === 1 ? "" : "s"}.`, "Use a numbered list for steps and a bulleted list for options or what is included.", 1);
  add("table", "structure", "A table for a comparison", input.intent !== "comparison" ? "unknown" : f.tables > 0 ? "pass" : "warn", `${f.tables} table${f.tables === 1 ? "" : "s"}.`, "Compare the options side by side in a table.", 1);
  add("takeaways", "structure", "Key takeaways block", f.hasTakeaways ? "pass" : "warn", f.hasTakeaways ? "A summary block is present." : "No summary block.", "Add a short 'Key takeaways' list of three to five bullets near the top.", 1);
  const sized = f.passages.filter((p) => p.words >= 40 && p.words <= 220).length;
  add("passage-size", "structure", "Passages the right size to quote", !f.passages.length ? "fail" : sized / f.passages.length >= 0.6 ? "pass" : "warn", `${sized} of ${f.passages.length} passages are 40 to 220 words (best: 80 to 170).`, "Write each section as one focused passage of 80 to 170 words that makes sense on its own.", 2);
  const scores = f.passages.map((p) => scorePassage(p.text, p.heading).total);
  const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
  add("quotable", "structure", "Passages worth quoting", avg === null ? "fail" : avg >= 55 ? "pass" : avg >= 38 ? "warn" : "fail", avg === null ? "No passages found." : `The passages average ${avg} out of 100 for being quotable.`, "Add real specifics (numbers, prices, names, timelines) and write each section so it stands alone.", 3);
  add("specifics", "structure", "Real numbers and specifics", (f.text.match(/\d[\d,.]*/g) ?? []).length >= 4 ? "pass" : (f.text.match(/\d[\d,.]*/g) ?? []).length >= 1 ? "warn" : "fail", `${(f.text.match(/\d[\d,.]*/g) ?? []).length} numbers on the page.`, "Add the real figures you have: prices, timelines, years in business, counts.", 2);
  add("alt", "structure", "Image descriptions", f.images === 0 ? "unknown" : f.imagesNoAlt / f.images <= 0.1 ? "pass" : f.imagesNoAlt / f.images <= 0.4 ? "warn" : "fail", f.images ? `${f.imagesNoAlt} of ${f.images} images have no alt text.` : "No images.", "Describe each meaningful image in a short alt text.", 1);

  // Long-tail coverage
  const cov = coverageOf(f, input.longtail);
  if (cov.length) {
    const have = cov.filter((x) => x.status !== "missing").length;
    add("longtail", "longtail", "Customer questions are answered", have / cov.length >= 0.8 ? "pass" : have / cov.length >= 0.4 ? "warn" : "fail", `${have} of ${cov.length} questions are covered on the page.`, "Add a heading or an FAQ entry for each missing question, answered from facts you know.", 3);
  } else add("longtail", "longtail", "Customer questions are answered", "unknown", "Add the questions customers ask to check coverage.", "", 3);

  // FAQ and structured data
  const visibleQs = f.faq.questions.length + (f.faq.hasDetails ? 1 : 0);
  add("faq-visible", "faq", "A visible FAQ", visibleQs >= 3 || f.faq.schemaQuestions.length >= 3 ? "pass" : visibleQs >= 1 ? "warn" : "fail", `${f.faq.questions.length} question heading${f.faq.questions.length === 1 ? "" : "s"}${f.faq.hasDetails ? " and an expandable list" : ""}.`, "Add three or more real questions with short answers.", 2);
  const shown = f.faq.questions.map((q) => q.toLowerCase());
  const mirrors = f.faq.schemaQuestions.length === 0 || f.faq.schemaQuestions.every((q) => shown.some((s) => overlap(s, q) >= 0.7) || f.text.toLowerCase().includes(q.toLowerCase().slice(0, 40)));
  add("faq-schema", "faq", "FAQ markup matches the page", f.faq.hasSchema ? (mirrors ? "pass" : "fail") : visibleQs ? "warn" : "unknown", f.faq.hasSchema ? (mirrors ? "The FAQ markup repeats the visible questions." : "The FAQ markup has questions that are not on the page.") : "There are questions but no FAQ markup.", "Mark the FAQ up as FAQPage, repeating exactly the questions and answers shown on the page. Do not mark up text that is not visible.", 1);
  const expected = input.intent === "local" ? ["LocalBusiness", "Organization"] : ["Organization", "WebPage", "Article", "Service", "Product"];
  add("schema", "faq", "Structured data for this kind of page", f.schemaTypes.length === 0 ? "fail" : f.schemaTypes.some((x) => expected.some((e) => x.toLowerCase().includes(e.toLowerCase()))) ? "pass" : "warn", f.schemaTypes.length ? `Found: ${f.schemaTypes.slice(0, 6).join(", ")}.` : "No structured data.", `Add ${input.intent === "local" ? "LocalBusiness" : "Organization and a page type (Service, Product or Article)"} markup.`, 2);

  // Trust
  add("author", "trust", "A named author or owner", f.author ? "pass" : "warn", f.author ? "A byline or author markup is present." : "No named author.", "Show who wrote or owns the page, with a line about their experience.", 2);
  add("reviewer", "trust", "A named reviewer (where it matters)", f.reviewer ? "pass" : "unknown", f.reviewer ? "A reviewer is named." : "Not detected. For health, money, legal or safety topics, add a qualified reviewer.", "", 1);
  add("dated", "trust", "Published or updated date", f.dated ? "pass" : "warn", f.dated ? "A date is shown." : "No date found.", "Show when the page was published or last updated.", 1);
  add("sources", "trust", "Links to trusted sources", f.links.sources >= 2 ? "pass" : f.links.sources === 1 ? "warn" : "fail", `${f.links.sources} outbound link${f.links.sources === 1 ? "" : "s"} to other sites.`, "Link to authoritative sources for facts that are not your own.", 1);
  const route = f.links.tel || f.links.whatsapp || f.links.mailto;
  add("contact", "trust", "A way to get in touch", route ? "pass" : "fail", route ? "A phone, WhatsApp or email link is present." : "No phone, WhatsApp or email link.", "Add a tap-to-call or WhatsApp link and an email.", 2);

  // Links
  add("internal", "links", "Links to related pages", f.links.internal >= 3 ? "pass" : f.links.internal >= 1 ? "warn" : "fail", `${f.links.internal} internal link${f.links.internal === 1 ? "" : "s"} in the content.`, "Link to two or three related pages from the text, with descriptive link wording.", 2);
  add("canonical", "links", "Canonical address and indexing", f.noindex ? "fail" : f.canonical ? "pass" : "warn", f.noindex ? "The page tells search engines not to index it." : f.canonical ? "A canonical address is set." : "No canonical address.", f.noindex ? "Remove the noindex tag if the page should appear in search." : "Add a canonical link tag.", 2);

  // Conversion: a visit that came from an answer needs somewhere to go
  add("cta", "conversion", "A clear next step", f.cta.present ? "pass" : "fail", f.cta.present ? "A call, booking, quote or contact action is on the page." : "No call, booking, quote or contact action found.", "Add one main action (call, book, get a quote) as a button, worded as the action.", 2);
  add("cta-early", "conversion", "The next step is near the top", !f.cta.present ? "unknown" : f.cta.first <= 0.35 ? "pass" : "warn", f.cta.present ? `The first action is ${Math.round(f.cta.first * 100)}% of the way down the page.` : "No action found.", "Put the main button in the first screen, and again after the answer or FAQ.", 1);
  add("tap-call", "conversion", "Tap to call or WhatsApp", f.links.tel || f.links.whatsapp ? "pass" : input.intent === "local" || input.intent === "transactional" ? "warn" : "unknown", f.links.tel || f.links.whatsapp ? "A tap-to-call or WhatsApp link is present." : "No tel: or WhatsApp link.", "Add a tel: link and a WhatsApp link so phone visitors can reach you in one tap.", 1);
  add("form-short", "conversion", "A short form", f.forms.count === 0 ? "unknown" : f.forms.maxFields <= 5 ? "pass" : f.forms.maxFields <= 8 ? "warn" : "fail", f.forms.count ? `The longest form has ${f.forms.maxFields} fields.` : "No form on the page.", "Ask only what you need to reply: name, a phone or email, and one question. Every extra field loses enquiries.", 1);

  // Business details
  const nameOk = !t ? "unknown" : mentions(f.text, t) ? "pass" : "fail";
  add("name-on-page", "consistency", "Business name on the page", nameOk, t ? `Looking for "${t}".` : "Enter the business name to check this.", "Use the business name the same way on the page, in the markup and on your profiles.", 1);
  add("city-on-page", "consistency", "Place named on the page", !city ? "unknown" : mentions(f.text, city) ? "pass" : "warn", city ? `Looking for "${city}".` : "Enter the city to check this.", `Say where you work: name ${city || "the place"} in the text.`, 1);

  const measured = c.filter((x) => x.status !== "unknown");
  const total = measured.reduce((a, x) => a + x.weight, 0);
  return { score: total ? Math.round((measured.reduce((a, x) => a + worth(x) * x.weight, 0) / total) * 100) : null, checks: c, coverage: cov };
}
