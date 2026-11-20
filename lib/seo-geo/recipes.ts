// Which plan items the app can fix by itself (the rest are guided steps). Kept apart from the fix engine so the browser can import it.

/** Which plan items (check ids) each recipe clears. */
export const RECIPE_CHECKS: Record<string, string[]> = {
  "page-title": ["titles"], "page-description": ["descriptions"], "og-image": ["descriptions", "titles"], "alt-text": ["alt"], "faq-block": ["schema-faq", "question-headings"],
  "site-profile": ["schema-org", "schema-any", "ai-crawlers"], "answer-block": ["citability", "answer-length"],
};

/** Plan item ids (act-<check id>) that "Fix with AI" can propose a change for. */
export const FIXABLE_ACTIONS: ReadonlySet<string> = new Set(Object.values(RECIPE_CHECKS).flat().map((c) => `act-${c}`));
