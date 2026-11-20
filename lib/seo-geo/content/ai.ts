// The optional model pass. The built-in writer (build.ts) always runs first; the model only improves the wording inside the same facts. Every field it returns is
// cleaned (no markup, links, or phone numbers and emails that are not the owner's), and any text that states a number the owner never gave is thrown away and
// replaced by the built-in text for that field. A [NEEDS: ...] placeholder can never be removed by the model: if a field had one, the model must keep it.

import { WRITER_SYSTEM, askAgent, cleanAiText, onlyKnown } from "../ai";
import { buildDraft } from "./build";
import { CONTENT_KIND_LABEL, type ContentDraft, type ContentFaq, type ContentInput, type ContentSection } from "./types";

const TONE: Record<ContentInput["tone"], string> = { friendly: "warm and friendly", professional: "professional and precise", plain: "plain and simple" };

const hasNeed = (s: string): boolean => s.includes("[NEEDS:");

/** A field the model rewrote, or the built-in text when the rewrite is unusable, drops a placeholder, or states a number that is not in the facts. */
function pick(model: unknown, base: string, max: number, source: string, own: { phone?: string; email?: string }): string {
  if (typeof model !== "string") return base;
  const t = cleanAiText(model, max, own);
  if (!t || (hasNeed(base) && !hasNeed(t))) return base;
  return onlyKnown(t, source) || base;
}

export async function writeDraft(input: ContentInput, useAi: boolean): Promise<{ draft: ContentDraft; engine: "built-in" | "claude"; why: string }> {
  const base = buildDraft(input);
  if (!useAi) return { draft: base, engine: "built-in", why: "" };
  const source = [input.keyword, input.business, input.city, input.audience, input.phone, input.email, ...input.facts, ...input.questions].join(" ");
  const own = { phone: input.phone, email: input.email };
  const ask = JSON.stringify({
    page: CONTENT_KIND_LABEL[input.kind].name, tone: TONE[input.tone], keyword: input.keyword, business: input.business, city: input.city, audience: input.audience,
    facts: input.facts, draft: { intro: base.intro, takeaways: base.takeaways, sections: base.sections, faqs: base.faqs, cta: base.cta },
  });
  const r = await askAgent(
    "seo-geo-fix-writer", "write_content",
    `${WRITER_SYSTEM} You are improving a draft page. Keep every heading. Rewrite each section body so it makes sense when quoted alone, in the first person plural, ${TONE[input.tone]}, using ONLY the facts listed. Keep any "[NEEDS: ...]" text exactly as it is. Keep list and numbered-step line breaks. Shape: {"intro": string, "takeaways": string[], "sections": [{"heading": string, "body": string}], "faqs": [{"q": string, "a": string}], "cta": string}.`,
    ask, input.business, 3500,
  );
  const j = r.json;
  if (!j) return { draft: base, engine: "built-in", why: r.why };
  const rs = Array.isArray(j.sections) ? (j.sections as Record<string, unknown>[]) : [];
  const sections: ContentSection[] = base.sections.map((s, n) => ({ heading: s.heading, body: pick(rs[n]?.body, s.body, 1500, source, own) }));
  const rf = Array.isArray(j.faqs) ? (j.faqs as Record<string, unknown>[]) : [];
  const faqs: ContentFaq[] = base.faqs.map((f, n) => ({ q: f.q, a: pick(rf[n]?.a, f.a, 600, source, own) }));
  const rt = Array.isArray(j.takeaways) ? j.takeaways : [];
  const takeaways = base.takeaways.map((t, n) => pick(rt[n], t, 200, source, own));
  const draft: ContentDraft = { ...base, intro: pick(j.intro, base.intro, 900, source, own), takeaways, sections, faqs, cta: pick(j.cta, base.cta, 200, source, own) };
  return { draft, engine: "claude", why: "" };
}
