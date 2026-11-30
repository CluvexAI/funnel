// Content Creation: pages and articles written to the citable-content standard (guided optimization playbook, section 5.4): the answer first, passages that
// stand alone, headings that are questions, real specifics, FAQ that mirrors visible text. The tool never invents a fact: anything it was not told shows as
// "[NEEDS: ...]" until the owner fills it in.

export type ContentKind = "service" | "local" | "guide" | "comparison" | "faq";
export const CONTENT_KINDS: readonly ContentKind[] = ["service", "local", "guide", "comparison", "faq"];
export const CONTENT_KIND_LABEL: Record<ContentKind, { name: string; text: string }> = {
  service: { name: "Service or product page", text: "What it is, what is included, cost, how it works, why you." },
  local: { name: "Local landing page", text: "A service in one place: areas, hours, how to reach you." },
  guide: { name: "Guide or blog article", text: "Explains a topic step by step and answers the questions people ask." },
  comparison: { name: "Comparison page", text: "The options compared, and how to choose." },
  faq: { name: "FAQ page", text: "Each question answered in a short, quotable passage." },
};

export type Tone = "friendly" | "professional" | "plain";
export const TONES: readonly Tone[] = ["friendly", "professional", "plain"];

export interface ContentInput {
  kind: ContentKind;
  /** The search the page is for, e.g. "root canal treatment". */
  keyword: string;
  business: string;
  city: string;
  audience: string;
  tone: Tone;
  phone: string;
  email: string;
  /** One fact per line, written by the owner. A line may start with price:, step:, proof:, area:, hours:, include:, definition:, mistake: or about:. */
  facts: string[];
  /** Questions customers ask (long-tail), one per line. */
  questions: string[];
}

export interface ContentSection { heading: string; body: string }
export interface ContentFaq { q: string; a: string }

export interface ContentDraft {
  title: string;
  description: string;
  slug: string;
  h1: string;
  intro: string;
  takeaways: string[];
  sections: ContentSection[];
  faqs: ContentFaq[];
  cta: string;
}

export interface ContentCheck { id: string; label: string; status: "pass" | "warn" | "fail"; detail: string; fix: string }

export interface SavedContent {
  id: string;
  createdAt: number;
  updatedAt: number;
  input: ContentInput;
  draft: ContentDraft;
  engine: "built-in" | "claude";
}

export const EMPTY_INPUT: ContentInput = { kind: "service", keyword: "", business: "", city: "", audience: "", tone: "friendly", phone: "", email: "", facts: [], questions: [] };

/** The marker for a fact the owner has not given yet. */
export const NEEDS = (what: string): string => `[NEEDS: ${what}]`;
export const NEEDS_RE = /\[NEEDS:[^\]]*\]/g;
