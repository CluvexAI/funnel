// Cleaning what comes from the browser: plain text only, clamped lengths, known kinds. Used by the API and by the generator.

import { CONTENT_KINDS, TONES, EMPTY_INPUT, type ContentDraft, type ContentInput, type ContentKind, type Tone } from "./types";

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "");
/** Multi-line text keeps its line breaks (bullet lists and numbered steps live in section bodies). */
const block = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[<>]/g, "").replace(/\r/g, "").split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max) : "");
const lines = (v: unknown, n: number, max: number): string[] => (Array.isArray(v) ? v : typeof v === "string" ? v.split("\n") : []).map((x) => text(x, max)).filter(Boolean).slice(0, n);

export function cleanInput(raw: unknown): { ok: true; input: ContentInput } | { ok: false; error: string } {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const input: ContentInput = {
    ...EMPTY_INPUT,
    kind: CONTENT_KINDS.includes(o.kind as ContentKind) ? (o.kind as ContentKind) : "service",
    keyword: text(o.keyword, 80), business: text(o.business, 80), city: text(o.city, 60), audience: text(o.audience, 80),
    tone: TONES.includes(o.tone as Tone) ? (o.tone as Tone) : "friendly",
    phone: text(o.phone, 30).replace(/[^\d+()\-\s.]/g, ""), email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text(o.email, 120)) ? text(o.email, 120) : "",
    facts: lines(o.facts, 40, 260), questions: lines(o.questions, 12, 140),
  };
  if (input.keyword.length < 3) return { ok: false, error: "Enter the search this page is for (for example: root canal treatment)." };
  if (input.business.length < 2) return { ok: false, error: "Enter the business name." };
  return { ok: true, input };
}

export function cleanDraft(raw: unknown): ContentDraft | null {
  const o = (raw && typeof raw === "object" ? raw : null) as Record<string, unknown> | null;
  if (!o) return null;
  const sections = (Array.isArray(o.sections) ? o.sections : []).slice(0, 12).map((s) => { const r = (s ?? {}) as Record<string, unknown>; return { heading: text(r.heading, 140), body: block(r.body, 2500) }; }).filter((s) => s.heading);
  const faqs = (Array.isArray(o.faqs) ? o.faqs : []).slice(0, 20).map((s) => { const r = (s ?? {}) as Record<string, unknown>; return { q: text(r.q, 180), a: block(r.a, 900) }; }).filter((s) => s.q);
  const draft: ContentDraft = {
    title: text(o.title, 90), description: text(o.description, 200), slug: text(o.slug, 90).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, ""),
    h1: text(o.h1, 140), intro: block(o.intro, 1500), takeaways: lines(o.takeaways, 8, 220), sections, faqs, cta: text(o.cta, 220),
  };
  return draft.h1 && draft.sections.length ? draft : null;
}
