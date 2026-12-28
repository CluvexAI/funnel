// VSL: the ids the public audit page puts on its sections and findings, so the video can point at exactly one of them.
// Pure (no I/O): shared by the page (src/app/audit/[slug]/page.tsx) and by lib/vsl/issues.ts, so the two can never disagree.

export const ANCHOR_SCORE = "sec-score";
export const ANCHOR_PROOF = "sec-proof";
export const ANCHOR_NUMBERS = "sec-numbers";
export const ANCHOR_COMPARE = "sec-compare";
export const ANCHOR_PLAN = "sec-plan";
export const ANCHOR_PROPOSAL = "sec-proposal";

/** A finding from the "local" list (the first cards of the report). `i` is its position in the report's `findings`. */
export const anchorLocal = (i: number): string => `finding-local-${i}`;
/** A whole section of the full audit (technical, structure, seo, aeo, gmb, social). */
export const anchorDeepSection = (key: string): string => `sec-deep-${key}`;
/** One check of a section of the full audit. `i` is its position in that section's checks as the public report lists them. */
export const anchorDeepCheck = (key: string, i: number): string => `finding-deep-${key}-${i}`;
/** One rival in the proof of the gap. */
export const anchorRival = (i: number): string => `rival-${i}`;

/** Only ids this module makes are ever used as a selector: letters, digits, dash. */
export const isAnchor = (s: string): boolean => /^(sec|finding|rival)-[a-z0-9-]{1,60}$/.test(s);
