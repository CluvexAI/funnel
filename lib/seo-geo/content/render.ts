// A draft as Markdown, as HTML to paste into a page, and as JSON-LD. Pure. Nothing here adds a fact: dates, authors and ratings are never made up.

import type { ContentDraft, ContentInput } from "./types";

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Markdown body text (lists and numbered steps already use Markdown) as HTML paragraphs and lists. */
function bodyHtml(body: string): string {
  const out: string[] = [];
  let list: { tag: "ul" | "ol"; items: string[] } | null = null;
  const flush = () => { if (list) { out.push(`<${list.tag}>${list.items.map((x) => `<li>${esc(x)}</li>`).join("")}</${list.tag}>`); list = null; } };
  for (const line of body.split("\n")) {
    const t = line.trim();
    const bullet = /^-\s+(.*)$/.exec(t), num = /^\d+\.\s+(.*)$/.exec(t);
    if (bullet || num) { const tag = bullet ? "ul" : "ol"; if (!list || list.tag !== tag) { flush(); list = { tag, items: [] }; } list.items.push((bullet ?? num)![1]); continue; }
    flush();
    if (t) out.push(`<p>${esc(t)}</p>`);
  }
  flush();
  return out.join("\n");
}

export function toMarkdown(d: ContentDraft): string {
  const lines = [`# ${d.h1}`, "", d.intro, ""];
  if (d.takeaways.length) lines.push("## Key takeaways", "", ...d.takeaways.map((t) => `- ${t}`), "");
  for (const s of d.sections) lines.push(`## ${s.heading}`, "", s.body, "");
  if (d.faqs.length) { lines.push("## Frequently asked questions", ""); for (const f of d.faqs) lines.push(`### ${f.q}`, "", f.a, ""); }
  if (d.cta) lines.push(d.cta, "");
  return `${lines.join("\n").trim()}\n`;
}

export function toHtml(d: ContentDraft): string {
  const parts = [`<h1>${esc(d.h1)}</h1>`, bodyHtml(d.intro)];
  if (d.takeaways.length) parts.push("<h2>Key takeaways</h2>", `<ul>${d.takeaways.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`);
  for (const s of d.sections) parts.push(`<h2>${esc(s.heading)}</h2>`, bodyHtml(s.body));
  if (d.faqs.length) { parts.push("<h2>Frequently asked questions</h2>"); for (const f of d.faqs) parts.push(`<h3>${esc(f.q)}</h3>`, bodyHtml(f.a)); }
  if (d.cta) parts.push(`<p><strong>${esc(d.cta)}</strong></p>`);
  return parts.filter(Boolean).join("\n");
}

/** The head tags for the page: title, description and the structured data, ready to paste. */
export function toHead(d: ContentDraft, i: ContentInput): string {
  return `<title>${esc(d.title)}</title>\n<meta name="description" content="${esc(d.description)}">\n<script type="application/ld+json">${jsonLdText(toJsonLd(d, i))}</script>`;
}

type Json = Record<string, unknown>;

/** WebPage (or Article for a guide) and FAQPage. The FAQ mirrors the visible questions and answers exactly. A page with a missing fact has no FAQ markup for that answer. */
export function toJsonLd(d: ContentDraft, i: ContentInput): Json {
  const graph: Json[] = [{ "@type": i.kind === "guide" ? "Article" : "WebPage", name: d.title, headline: d.h1, description: d.description, ...(i.kind === "guide" ? { about: i.keyword } : {}), publisher: { "@type": "Organization", name: i.business } }];
  const faqs = d.faqs.filter((f) => f.a && !f.a.includes("[NEEDS:"));
  if (faqs.length) graph.push({ "@type": "FAQPage", mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) });
  return { "@context": "https://schema.org", "@graph": graph };
}

/** For a <script type="application/ld+json"> tag: "<" is escaped so nothing in the text can close the tag. */
export const jsonLdText = (data: Json): string => JSON.stringify(data).replace(/</g, "\\u003c");
