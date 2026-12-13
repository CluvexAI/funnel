// AI Meeting: slide decks the agent presents by sharing its screen. Pure checks (no I/O): the store keeps the decks, the stage page shows a slide.
// Everything a deck holds is plain text or an https picture address: the stage page renders it as text, never as HTML.

import { MAX_DECK_CHARS, MAX_SLIDES, clip, newId, type Deck, type Slide } from "./types";

const https = (v: unknown): string | undefined => {
  const s = clip(v, 500);
  if (!s) return undefined;
  try { const u = new URL(s); return u.protocol === "https:" && !u.username && !u.password ? u.toString() : undefined; } catch { return undefined; }
};

export type DeckInput = { id?: unknown; title?: unknown; slides?: unknown };
type Clean = { ok: true; title: string; slides: Slide[] } | { ok: false; error: string };

/** The title and slides of a deck as saved: trimmed, limited, empty slides dropped, ids kept or made. */
export function cleanDeck(b: DeckInput): Clean {
  const title = clip(b.title, 120);
  if (!title) return { ok: false, error: "Give the deck a name." };
  if (!Array.isArray(b.slides)) return { ok: false, error: "Add at least one slide." };
  const slides: Slide[] = [];
  let chars = 0;
  for (const raw of b.slides as Record<string, unknown>[]) {
    if (!raw || typeof raw !== "object") continue;
    const bullets = (Array.isArray(raw.bullets) ? raw.bullets : typeof raw.bullets === "string" ? raw.bullets.split("\n") : []).map((x) => clip(x, 200)).filter(Boolean).slice(0, 8);
    const slide: Slide = { id: typeof raw.id === "string" && /^sld_[a-z0-9]{6,30}$/.test(raw.id) ? raw.id : newId("sld"), title: clip(raw.title, 120), bullets, notes: clip(raw.notes, 1500) };
    const image = https(raw.image);
    if (image) slide.image = image;
    const secs = Number(raw.seconds);
    if (Number.isFinite(secs) && secs > 0) slide.seconds = Math.max(10, Math.min(600, Math.round(secs)));
    const question = clip(raw.question, 300);
    if (question) slide.question = question;
    const answer = clip(raw.answer, 600);
    if (question && answer) slide.answer = answer; // an answer key only means something next to its question
    if (!slide.title && !slide.bullets.length && !slide.image && !slide.notes) continue;
    chars += slide.title.length + slide.notes.length + (slide.question?.length ?? 0) + (slide.answer?.length ?? 0) + bullets.join("").length;
    slides.push(slide);
  }
  if (!slides.length) return { ok: false, error: "Add at least one slide with a title, bullets or notes." };
  if (slides.length > MAX_SLIDES) return { ok: false, error: `A deck can have up to ${MAX_SLIDES} slides.` };
  if (chars > MAX_DECK_CHARS) return { ok: false, error: "This deck has too much text. Shorten the notes." };
  return { ok: true, title, slides };
}

export const newDeckId = (): string => newId("dck");
export const clampSlide = (deck: Pick<Deck, "slides">, index: number): number => Math.max(0, Math.min(deck.slides.length - 1, Math.floor(Number.isFinite(index) ? index : 0)));
/** What the stage page shows for one slide (nothing from notes: those are only for the agent to say). */
export const stageSlide = (deck: Deck, index: number): { index: number; total: number; title: string; bullets: string[]; image?: string; deck: string } => {
  const i = clampSlide(deck, index);
  const s = deck.slides[i];
  return { index: i, total: deck.slides.length, title: s.title, bullets: s.bullets, ...(s.image ? { image: s.image } : {}), deck: deck.title };
};

/**
 * Did an attendee ask to go back to a slide? Returns the slide to show (from 0) or null. This only reads the wish: the engine decides, and it only ever
 * allows a slide that was already shown (`furthest`), never one ahead, so what attendees say can replay the deck but never skip or reorder it.
 * "go back", "previous slide", "back to slide 3", "show slide 2 again", "the first slide", and the same in Hindi.
 */
export function slideRequest(text: string, current: number, furthest: number): number | null {
  const t = text.toLowerCase().replace(/\s+/g, " ").trim();
  if (t.length < 4 || t.length > 200) return null;
  const back = /\b(go back|back to|previous slide|last slide you showed|show .* again|previous one|one back)\b|पिछली स्लाइड|वापस|पीछे|pichli slide|wapas|peeche/.test(t);
  const n = /\b(?:slide|page|स्लाइड)\s*(?:number|no\.?|#)?\s*(\d{1,2})\b/.exec(t) ?? /\b(\d{1,2})(?:st|nd|rd|th)?\s*(?:slide|स्लाइड)\b/.exec(t);
  const ordinal = /\b(first|1st|beginning|start)\b.*\bslide\b|\bslide\b.*\b(first|beginning)\b/.test(t);
  let target: number | null = null;
  if (ordinal) target = 0;
  else if (n && (back || /\b(show|open|see|display|repeat|again|revisit|return)\b|दिखाओ|दिखाइए|dikhao/.test(t))) target = Number(n[1]) - 1;
  else if (back && /\b(previous|go back|one back)\b|पिछली|pichli|peeche/.test(t)) target = current - 1;
  if (target === null || !Number.isFinite(target)) return null;
  if (target < 0 || target > furthest || target === current) return null; // only slides already shown, and only a real move
  return target;
}
