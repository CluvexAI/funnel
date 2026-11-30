// Citability: how likely a passage is to be quoted by an AI answer. A faithful port of `score_passage` and the block extraction of
// scripts/citability_scorer.py in the GEO-SEO skill (CluvexAI/geo-seo-claude, MIT, commit d553534; see NOTICE.md). A page is cut into passages at its
// headings, each passage is scored 0-100 on five dimensions (answer block 30, self-containment 25, structural readability 20, statistical density 15,
// uniqueness 10), and the page score is the mean of its best five passages, as the skill's AI-visibility agent defines it. Pure, no network.
//
// The skill reads text with BeautifulSoup's get_text(strip=True), which joins the pieces of a paragraph with nothing between them. To score the same
// as the skill, scoring uses that same text; the text shown to people and used to find a passage again keeps normal spacing.

import type { Passage } from "./types";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", hellip: "…", copy: "©" };
const decode = (s: string): string => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => (e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENTITIES[e.toLowerCase()] ?? m));
const words = (t: string): string[] => t.split(/\s+/).filter(Boolean);

/** The text pieces inside a fragment, each trimmed: joined with "" for the skill's scoring text, with " " for display. */
function pieces(inner: string): string[] {
  return inner.split(/<[^>]*>/).map((x) => decode(x).trim()).filter(Boolean);
}

export interface Block { heading: string; /** Normal spacing: shown to people. */ text: string; /** The skill's get_text(strip=True) text: what is scored. */ scoreText: string; list: boolean }

/** Cuts a page into passages at its h1-h4: the skill's rules (paragraphs of five words or more, passages of twenty words or more, "Introduction" before the first heading). */
export function extractBlocks(html: string): Block[] {
  const body = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|nav|footer|header|aside|form)\b[\s\S]*?<\/\1\s*>/gi, " ");
  const blocks: Block[] = [];
  let heading = "Introduction", shown: string[] = [], scored: string[] = [], list = false;
  const flush = () => {
    if (scored.length && words(scored.join(" ")).length >= 20) blocks.push({ heading, text: shown.join(" ").replace(/\s+/g, " ").trim(), scoreText: scored.join(" "), list });
    shown = []; scored = []; list = false;
  };
  // Every h1-h4, p, ul, ol and table, nested ones included and in document order, as the skill's find_all does: a paragraph inside a table is
  // counted once as part of the table and once by itself.
  const open: Record<string, { tag: string; start: number; end: number }[]> = {};
  const found: { tag: string; start: number; inner: string }[] = [];
  for (const m of body.matchAll(/<(\/?)(h[1-4]|p|ul|ol|table)\b[^>]*>/gi)) {
    const tag = m[2].toLowerCase(), at = m.index ?? 0;
    if (!m[1]) { (open[tag] ??= []).push({ tag, start: at, end: at + m[0].length }); continue; }
    const o = open[tag]?.pop();
    if (o) found.push({ tag, start: o.start, inner: body.slice(o.end, at) });
  }
  found.sort((a, b) => a.start - b.start);
  for (const el of found) {
    const p = pieces(el.inner);
    if (el.tag.startsWith("h")) { flush(); heading = p.join("") || heading; continue; }
    const scoreText = p.join("");
    if (scoreText && words(scoreText).length >= 5) { scored.push(scoreText); shown.push(p.join(" ")); if (el.tag === "ul" || el.tag === "ol") list = true; }
  }
  flush();
  return blocks;
}

export interface PassageScore { answer: number; selfContained: number; structure: number; statistics: number; unique: number; total: number }

/** `score_passage` of the skill, line for line. */
export function scorePassage(text: string, heading: string | null = null): PassageScore {
  const w = words(text), n = w.length;

  // 1. Answer block quality (30)
  let abq = 0;
  const definition = [/\b\w+\s+is\s+(?:a|an|the)\s/i, /\b\w+\s+refers?\s+to\s/i, /\b\w+\s+means?\s/i, /\b\w+\s+(?:can be |are )?defined\s+as\s/i, /\bin\s+(?:simple|other)\s+(?:terms|words)\s*,/i];
  if (definition.some((r) => r.test(text))) abq += 15;
  const first60 = w.slice(0, 60).join(" ");
  if ([/\b(?:is|are|was|were|means?|refers?)\b/i, /\d+%/i, /\$[\d,]+/i, /\d+\s+(?:million|billion|thousand)/i].some((r) => r.test(first60))) abq += 15;
  if (heading && heading.endsWith("?")) abq += 10;
  const sentences = text.split(/[.!?]+/);
  const clear = sentences.filter((s) => { const c = words(s).length; return c >= 5 && c <= 25; }).length;
  if (sentences.length) abq += Math.floor((clear / sentences.length) * 10);
  if (/(?:according to|research shows|studies? (?:show|indicate|suggest|found)|data (?:shows|indicates|suggests))/i.test(text)) abq += 10;
  const answer = Math.min(abq, 30);

  // 2. Self-containment (25)
  let sc = 0;
  if (n >= 134 && n <= 167) sc += 10;
  else if (n >= 100 && n <= 200) sc += 7;
  else if (n >= 80 && n <= 250) sc += 4;
  else if (n < 30 || n > 400) sc += 0;
  else sc += 2;
  const pronouns = (text.match(/\b(?:it|they|them|their|this|that|these|those|he|she|his|her)\b/gi) ?? []).length;
  if (n > 0) { const r = pronouns / n; if (r < 0.02) sc += 8; else if (r < 0.04) sc += 5; else if (r < 0.06) sc += 3; }
  const proper = (text.match(/\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*\b/g) ?? []).length;
  if (proper >= 3) sc += 7; else if (proper >= 1) sc += 4;
  const selfContained = Math.min(sc, 25);

  // 3. Structural readability (20)
  let sr = 0;
  if (sentences.length) { const avg = n / sentences.length; if (avg >= 10 && avg <= 20) sr += 8; else if (avg >= 8 && avg <= 25) sr += 5; else sr += 2; }
  if (/(?:first|second|third|finally|additionally|moreover|furthermore)/i.test(text)) sr += 4;
  if (/(?:\d+[.)]\s|\b(?:step|tip|point)\s+\d+)/i.test(text)) sr += 4;
  if (text.includes("\n")) sr += 4;
  const structure = Math.min(sr, 20);

  // 4. Statistical density (15)
  let sd = 0;
  sd += Math.min((text.match(/\d+(?:\.\d+)?%/g) ?? []).length * 3, 6);
  sd += Math.min((text.match(/\$[\d,]+(?:\.\d+)?(?:\s*(?:million|billion|M|B|K))?/g) ?? []).length * 3, 5);
  sd += Math.min((text.match(/\b\d+(?:,\d{3})*(?:\.\d+)?\s+(?:users|customers|pages|sites|companies|businesses|people|percent|times|x\b)/gi) ?? []).length * 2, 4);
  if (/\b20(?:2[3-6]|1\d)\b/.test(text)) sd += 2;
  for (const r of [/(?:according to|per|from|by)\s+[A-Z]/, /(?:Gartner|Forrester|McKinsey|Harvard|Stanford|MIT|Google|Microsoft|OpenAI|Anthropic)/, /\([A-Z][a-z]+(?:\s+\d{4})?\)/]) if (r.test(text)) sd += 2;
  const statistics = Math.min(sd, 15);

  // 5. Uniqueness signals (10)
  let us = 0;
  if (/(?:our (?:research|study|data|analysis|survey|findings)|we (?:found|discovered|analyzed|surveyed|measured))/i.test(text)) us += 5;
  if (/(?:case study|for example|for instance|in practice|real-world|hands-on)/i.test(text)) us += 3;
  if (/(?:using|with|via|through)\s+[A-Z][a-z]+/.test(text)) us += 2;
  const unique = Math.min(us, 10);

  return { answer, selfContained, structure, statistics, unique, total: answer + selfContained + structure + statistics + unique };
}

/** Grade letters of the skill, for the report: A 80+, B 65+, C 50+, D 35+, F below. */
export const gradeOf = (score: number): "A" | "B" | "C" | "D" | "F" => (score >= 80 ? "A" : score >= 65 ? "B" : score >= 50 ? "C" : score >= 35 ? "D" : "F");

export function scorePage(html: string, path: string): { score: number | null; average: number | null; passages: Passage[] } {
  const passages = extractBlocks(html).map((b): Passage => {
    const s = scorePassage(b.scoreText, b.heading);
    return { path, heading: b.heading, words: words(b.scoreText).length, score: s.total, dims: { answer: s.answer, selfContained: s.selfContained, structure: s.structure, statistics: s.statistics, unique: s.unique }, text: b.text.slice(0, 300) };
  });
  if (!passages.length) return { score: null, average: null, passages };
  const top = [...passages].sort((a, b) => b.score - a.score).slice(0, 5);
  return { score: Math.round((top.reduce((s, p) => s + p.score, 0) / top.length) * 10) / 10, average: Math.round((passages.reduce((s, p) => s + p.score, 0) / passages.length) * 10) / 10, passages };
}
