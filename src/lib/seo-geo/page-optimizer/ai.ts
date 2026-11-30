// The optional model pass for the fix kit (the intro-answer, key-takeaways and longtail-faq recipes). The built-in kit is always built first; the model may only
// improve the wording of the opening answer, the takeaways and the FAQ answers, and may only use what the page text and the owner's facts say. Every field it
// returns is cleaned, and then must be SUPPORTED: nearly all of its content words have to occur in the page text or the facts, and any number has to appear
// there too. A field that fails the test keeps its built-in text. A [NEEDS: ...] answer is filled in only when the page itself states the answer.

import { WRITER_SYSTEM, askAgent, cleanAiText, onlyKnown } from "../ai";
import { scorePassage } from "../citability";
import { tokens } from "../content/build";
import type { PageFacts } from "./analyze";
import type { PageInput } from "./check";
import type { FixKit } from "./kit";

export interface KitOverrides { intro?: string; takeaways?: string[]; faq?: { q: string; a: string }[]; rewrites?: { heading: string; from: string; to: string }[] }

/** Does the source carry this text? At least `min` of its content words occur in the source, and no number is new. */
export function supported(text: string, source: string, min = 0.7): boolean {
  const want = tokens(text);
  if (!want.length) return false;
  const have = new Set(tokens(source));
  const stems = [...have];
  const hit = want.filter((t) => have.has(t) || stems.some((h) => h.startsWith(t.slice(0, Math.max(4, t.length - 2))) || t.startsWith(h.slice(0, Math.max(4, h.length - 2))))).length;
  return hit / want.length >= min && onlyKnown(text, source) !== "";
}

const hasGap = (s: string): boolean => s.includes("[NEEDS:");

export async function improveKit(f: PageFacts, input: PageInput, ownerFacts: string[], kit: FixKit, own: { phone?: string; email?: string } = {}): Promise<{ over: KitOverrides | null; why: string }> {
  const wantsIntro = !kit.intro.keep, wantsTake = kit.takeaways.length > 0, wantsFaq = kit.faq.length > 0;
  if (!wantsIntro && !wantsTake && !wantsFaq) return { over: null, why: "" };
  const source = [f.text.slice(0, 12000), ...ownerFacts, input.keyword, input.business, input.city].join(" ");
  const ask = JSON.stringify({
    keyword: input.keyword, intent: input.intent, business: input.business, city: input.city, owner_facts: ownerFacts,
    page: { title: f.title, h1: f.h1[0] ?? "", headings: f.headings.slice(0, 14).map((h) => h.text), opening: f.firstParagraph, passages: f.passages.slice(0, 6).map((p) => ({ heading: p.heading, text: p.text.slice(0, 500) })) },
    draft: { intro: wantsIntro ? kit.intro.suggested : null, takeaways: kit.takeaways, faq: kit.faq },
  });
  const r = await askAgent(
    "seo-geo-fix-writer", "write_fix",
    `${WRITER_SYSTEM} Improve the wording of a fix for ONE web page. Write: "intro" (a 40 to 60 word direct answer for the search, first sentence says what it is and who it is for), "takeaways" (3 to 5 short bullets), and "faq" (the same questions, each answered in one or two sentences). Use ONLY what the page text and owner_facts state. If the page and facts do not state the answer to a question, return that answer exactly as it was given (the "[NEEDS: ...]" text). Do not add claims, numbers, prices, years or awards that are not in the page text or facts. Shape: {"intro": string, "takeaways": string[], "faq": [{"q": string, "a": string}]}.`,
    ask, f.url, 2200,
  );
  const j = r.json;
  if (!j) return { over: null, why: r.why };
  const over: KitOverrides = {};
  const intro = typeof j.intro === "string" ? cleanAiText(j.intro, 600, own) : "";
  // A built-in intro that still has a gap closes only when the page itself states the answer (a stricter test).
  if (wantsIntro && intro && supported(intro, source, hasGap(kit.intro.suggested) ? 0.75 : 0.6)) over.intro = intro;
  const tk = (Array.isArray(j.takeaways) ? j.takeaways : []).map((x) => cleanAiText(x, 200, own)).filter((x) => x && supported(x, source, 0.7));
  if (wantsTake && tk.length >= 3) over.takeaways = tk.slice(0, 5);
  const faqIn = Array.isArray(j.faq) ? (j.faq as Record<string, unknown>[]) : [];
  const faq = kit.faq.map((cur) => {
    const row = faqIn.find((x) => typeof x.q === "string" && x.q.trim() === cur.q.trim());
    const a = row ? cleanAiText(row.a, 500, own) : "";
    if (!a || hasGap(a)) return cur;
    return supported(a, source, hasGap(cur.a) ? 0.8 : 0.6) ? { q: cur.q, a } : cur;
  });
  if (wantsFaq && faq.some((x, i) => x.a !== kit.faq[i].a)) over.faq = faq;
  return { over: Object.keys(over).length ? over : null, why: Object.keys(over).length ? "" : "The AI wording could not be used as written (it went beyond the facts), so the built-in text was kept." };
}

export interface Rewrite { heading: string; from: string; to: string }
export interface WeakPassage { heading: string; text: string; score: number }

/** The passages most worth rewriting: long enough to matter, and the lowest in quotability. The built-in kit only names them; rewriting needs the model. */
export function weakPassages(f: PageFacts, max = 3): WeakPassage[] {
  return f.passages
    .filter((p) => p.words >= 20 && p.words <= 400)
    .map((p) => ({ heading: p.heading, text: p.text, score: scorePassage(p.text, p.heading).total }))
    .filter((p) => p.score < 55)
    .sort((a, b) => a.score - b.score)
    .slice(0, max);
}

/**
 * The model rewrites each weak passage so it stands alone, names its subject and opens with its answer. It may only reorder and re-word what that passage and the
 * owner's facts already say: a rewrite is kept only when it is supported by them (most of its words, and every number, come from them), is not a copy,
 * and is not much longer than the original. Anything else is dropped, and the passage stays as it is.
 */
export async function rewritePassages(f: PageFacts, input: PageInput, ownerFacts: string[], weak: WeakPassage[], own: { phone?: string; email?: string } = {}): Promise<{ rewrites: Rewrite[]; why: string }> {
  if (!weak.length) return { rewrites: [], why: "" };
  const r = await askAgent(
    "seo-geo-fix-writer", "rewrite_passage",
    `${WRITER_SYSTEM} Rewrite weak passages of ONE web page so each can be quoted on its own. For each passage: name the subject in the first sentence (no "it", "this", "we" as the first word), state the answer first, keep 80 to 170 words at most, and keep the meaning. Use ONLY what that passage and owner_facts say. Do not add claims, numbers, prices, years or awards that are not there. Shape: {"rewrites": [{"i": number, "text": string}]} where i is the passage number given.`,
    JSON.stringify({ keyword: input.keyword, business: input.business, city: input.city, owner_facts: ownerFacts, passages: weak.map((p, i) => ({ i, heading: p.heading, text: p.text })) }),
    f.url, 2400,
  );
  const j = r.json;
  if (!j) return { rewrites: [], why: r.why };
  const out: Rewrite[] = [];
  for (const row of Array.isArray(j.rewrites) ? (j.rewrites as Record<string, unknown>[]) : []) {
    const p = typeof row.i === "number" ? weak[row.i] : undefined;
    if (!p) continue;
    const to = cleanAiText(row.text, 1400, own);
    if (!to || hasGap(to) || to === p.text) continue;
    const n = to.split(/\s+/).length, was = p.text.split(/\s+/).length;
    if (n > Math.max(60, was * 1.3) || n > 190) continue;
    if (!supported(to, `${p.text} ${p.heading} ${ownerFacts.join(" ")} ${input.business} ${input.city} ${input.keyword}`, 0.8)) continue;
    if (scorePassage(to, p.heading).total <= p.score) continue; // not an improvement
    out.push({ heading: p.heading, from: p.text, to });
  }
  return { rewrites: out, why: out.length ? "" : "The AI rewrites could not be used as written (they went beyond the passage and your facts, or did not score better), so the passages were left as they are." };
}
