// The Fix kit: copy-ready replacements for what the checks found wrong, for any page (we cannot edit the site, so the reseller or the owner pastes these in).
// The wording comes from the same writer as Content Creation, so the same rule holds: only the facts the owner gave. The owner's facts form starts with
// sentences already on the page that state something specific, to be confirmed, never added silently. Anything not known is a [NEEDS: ...] gap.

import { scorePassage } from "../citability";
import { buildDraft, needsOf } from "../content/build";
import { jsonLdText } from "../content/render";
import { EMPTY_INPUT, type ContentKind } from "../content/types";
import type { PageFacts } from "./analyze";
import { coverageOf, type PageInput, type PageResult } from "./check";

export interface FixKit {
  title: { current: string; suggested: string; keep: boolean };
  description: { current: string; suggested: string; keep: boolean };
  h1: { current: string; suggested: string; keep: boolean };
  intro: { current: string; suggested: string; keep: boolean };
  questionHeadings: { from: string; to: string }[];
  /** Passages that are weak to quote (named by the built-in kit) and the model's rewrites of them (only with AI). Older saved kits have neither. */
  weak?: { heading: string; text: string; score: number }[];
  rewrites?: { heading: string; from: string; to: string }[];
  takeaways: string[];
  faq: { q: string; a: string }[];
  faqHtml: string;
  faqJsonLd: string;
  /** What to change and where, in the order to do it. */
  steps: { where: string; what: string }[];
  needs: string[];
  markdown: string;
}

const weakOf = (f: PageFacts) => f.passages.filter((p) => p.words >= 20 && p.words <= 400).map((p) => ({ heading: p.heading, text: p.text, score: scorePassage(p.text, p.heading).total })).filter((p) => p.score < 55).sort((a, b) => a.score - b.score).slice(0, 3);
const KIND: Record<PageInput["intent"], ContentKind> = { informational: "guide", commercial: "service", transactional: "service", local: "local", comparison: "comparison" };
const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A heading rewritten as the question it already answers. A suggestion to read, not a fact. */
export function questionFor(heading: string, input: PageInput): string {
  const h = heading.trim().replace(/[.:!]+$/, ""), l = h.toLowerCase(), kw = input.keyword, biz = input.business || "us";
  if (/\?$/.test(heading)) return heading;
  if (/\b(pricing|prices?|cost|costs|fees?|rates?|packages?)\b/.test(l)) return `How much does ${kw} cost${input.city ? ` in ${input.city}` : ""}?`;
  if (/\b(process|steps?|how it works|how we work|procedure)\b/.test(l)) return `How does ${kw} work?`;
  if (/\b(about|who we are|our story|team)\b/.test(l)) return `Who is ${biz === "us" ? "behind this" : biz}?`;
  if (/\b(services?|what we (do|offer)|offerings?|solutions?)\b/.test(l)) return `What does ${input.business || "the business"} offer?`;
  if (/\b(contact|get in touch|reach us|book|appointments?)\b/.test(l)) return `How do I ${/book|appointment/.test(l) ? "book" : "contact"} ${input.business || "the business"}?`;
  if (/\b(why|benefits?|advantages?|why choose)\b/.test(l)) return `Why choose ${input.business || "us"} for ${kw}?`;
  if (/\b(areas?|locations?|where|service area)\b/.test(l)) return `Where does ${input.business || "the business"} work?`;
  return `What should you know about ${h.charAt(0).toLowerCase()}${h.slice(1)}?`;
}

export function buildKit(f: PageFacts, input: PageInput, result: PageResult, ownerFacts: string[], ai?: { intro?: string; takeaways?: string[]; faq?: { q: string; a: string }[]; rewrites?: { heading: string; from: string; to: string }[] }): FixKit {
  const status = (id: string) => result.checks.find((c) => c.id === id)?.status;
  const coverage = coverageOf(f, input.longtail);
  const missing = coverage.filter((x) => x.status === "missing").map((x) => x.q);
  const draft = buildDraft({ ...EMPTY_INPUT, kind: KIND[input.intent], keyword: input.keyword, business: input.business || "Your business", city: input.city, facts: ownerFacts, questions: missing });

  // Improved wording from the model (already checked against the page and the owner's facts): swapped in before the kit is assembled.
  if (ai?.intro) draft.intro = ai.intro;
  if (ai?.takeaways?.length) draft.takeaways = ai.takeaways;
  if (ai?.faq) draft.faqs = draft.faqs.map((x) => ai.faq!.find((y) => y.q === x.q) ?? x);
  const faqAll = draft.faqs;
  const needFaq = status("faq-visible") !== "pass" || missing.length > 0;
  const faq = needFaq ? (missing.length ? faqAll.slice(0, missing.length) : faqAll.filter((x) => !x.a.includes("[NEEDS:")).slice(0, 5)) : [];
  const answered = faq.filter((x) => !x.a.includes("[NEEDS:"));
  const faqHtml = faq.length ? `<h2>Frequently asked questions</h2>\n${faq.map((x) => `<h3>${esc(x.q)}</h3>\n<p>${esc(x.a)}</p>`).join("\n")}` : "";
  const faqJsonLd = answered.length ? `<script type="application/ld+json">${jsonLdText({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: answered.map((x) => ({ "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: x.a } })) })}</script>` : "";

  const questionHeadings = f.headings.filter((h) => h.level >= 2 && h.level <= 4 && !/\?\s*$/.test(h.text)).slice(0, 6).map((h) => ({ from: h.text, to: questionFor(h.text, input) }));
  const keepTitle = status("kw-title") === "pass" && status("title-len") === "pass";
  const keepDesc = status("kw-desc") === "pass" && f.description.length >= 70 && f.description.length <= 155;
  const keepH1 = status("kw-h1") === "pass" && status("one-h1") === "pass";
  const keepIntro = status("answer-first") === "pass" && status("lead-size") !== "fail";
  const takeaways = f.hasTakeaways ? [] : draft.takeaways;

  const steps: { where: string; what: string }[] = [];
  if (!keepTitle) steps.push({ where: "Page title (in the page head)", what: `Replace "${f.title || "(none)"}" with: ${draft.title}` });
  if (!keepDesc) steps.push({ where: "Meta description (in the page head)", what: `Use: ${draft.description}` });
  if (!keepH1) steps.push({ where: "Main heading (H1)", what: `${f.h1.length > 1 ? "Keep one H1 only. " : ""}Make it: ${draft.h1}` });
  if (!keepIntro) steps.push({ where: "First paragraph under the H1", what: `Replace the opening with: ${draft.intro}` });
  if (questionHeadings.length && status("q-headings") !== "pass") steps.push({ where: "Sub-headings (H2 to H4)", what: `Turn headings into questions, for example "${questionHeadings[0].from}" to "${questionHeadings[0].to}". Check each still matches the text under it.` });
  if ((ai?.rewrites ?? []).length) steps.push({ where: "Weak passages", what: `Replace ${(ai?.rewrites ?? []).length} passage${(ai?.rewrites ?? []).length === 1 ? "" : "s"} with the rewrites below.` });
  if (takeaways.length) steps.push({ where: "Just below the opening paragraph", what: `Add a "Key takeaways" list with: ${takeaways.join("; ")}` });
  if (faqHtml) steps.push({ where: "Near the end of the page, before the contact details", what: `Add the FAQ block (HTML below)${faqJsonLd ? " and the FAQ markup" : ""}. Keep the visible text and the markup identical.` });
  for (const c of result.checks) {
    if ((c.status === "fail" || c.status === "warn") && ["author", "dated", "sources", "contact", "internal", "alt", "canonical", "schema", "levels", "specifics"].includes(c.id)) steps.push({ where: c.label, what: c.fix });
  }

  const needs = needsOf({ ...draft, sections: [], faqs: faq, intro: keepIntro ? "" : draft.intro, takeaways, cta: "", title: keepTitle ? "" : draft.title, description: keepDesc ? "" : draft.description });
  const kit: FixKit = {
    title: { current: f.title, suggested: draft.title, keep: keepTitle }, description: { current: f.description, suggested: draft.description, keep: keepDesc },
    h1: { current: f.h1[0] ?? "", suggested: draft.h1, keep: keepH1 }, intro: { current: f.firstParagraph, suggested: draft.intro, keep: keepIntro },
    questionHeadings, weak: weakOf(f), rewrites: ai?.rewrites ?? [], takeaways, faq, faqHtml, faqJsonLd, steps, needs, markdown: "",
  };
  kit.markdown = kitMarkdown(f, input, result, kit);
  return kit;
}

export function kitMarkdown(f: PageFacts, input: PageInput, r: PageResult, k: FixKit): string {
  const lines = [`# Page fixes: ${f.url}`, "", `Target search: **${input.keyword}** (${input.intent}). Page score: **${r.score ?? "not measured"}/100**.`, ""];
  if (k.steps.length) { lines.push("## What to change and where", ""); k.steps.forEach((s, i) => lines.push(`${i + 1}. **${s.where}:** ${s.what}`)); lines.push(""); }
  const row = (label: string, x: { current: string; suggested: string; keep: boolean }) => lines.push(`### ${label}`, "", x.keep ? "Keep it: it already works." : `Now: ${x.current || "(none)"}`, ...(x.keep ? [] : ["", `Use: ${x.suggested}`]), "");
  row("Title", k.title); row("Description", k.description); row("Main heading", k.h1); row("Opening paragraph", k.intro);
  if (k.questionHeadings.length) { lines.push("### Headings as questions", "", ...k.questionHeadings.map((q) => `- ${q.from} → ${q.to}`), ""); }
  if (k.rewrites?.length) { lines.push("### Passage rewrites", ""); for (const r of k.rewrites) lines.push(`**${r.heading || "Passage"}**`, "", `Now: ${r.from}`, "", `Use: ${r.to}`, ""); }
  else if (k.weak?.length) { lines.push("### Weak passages", "", ...k.weak.map((w) => `- ${w.heading || "Passage"} (${w.score}/100): ${w.text.slice(0, 120)}…`), "", "Turn on the AI option to get rewrites of these.", ""); }
  if (k.takeaways.length) lines.push("### Key takeaways", "", ...k.takeaways.map((t) => `- ${t}`), "");
  if (k.faqHtml) lines.push("### FAQ block (HTML)", "", "```html", k.faqHtml, "```", "");
  if (k.faqJsonLd) lines.push("### FAQ markup", "", "```html", k.faqJsonLd, "```", "");
  if (k.needs.length) lines.push("### Facts still needed", "", ...k.needs.map((n) => `- ${n}`), "", "Fill these in before publishing. Never publish [NEEDS] text.", "");
  return `${lines.join("\n").trim()}\n`;
}

