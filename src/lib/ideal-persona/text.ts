// Ideal Customer Persona: cleaning of text that comes from a person or from the AI writer. Plain text only, nothing is rendered as markup.

/** Plain text only: no angle brackets, no control characters, one space between words. */
export const clean = (v: unknown, max: number): string =>
  typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";

/** Same, but keeps line breaks (the longer free-text boxes). */
export const cleanLines = (v: unknown, max: number): string =>
  typeof v === "string" ? v.replace(/\r/g, "").replace(/[\u0000-\u0009\u000b-\u001f\u007f<>]/g, " ").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max) : "";

/** A short list of clean lines. */
export const list = (v: unknown, items: number, each: number): string[] =>
  Array.isArray(v) ? v.map((x) => clean(x, each)).filter(Boolean).slice(0, items) : [];

export const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

const NON_ANSWERS = new Set(["dont know", "do not know", "i dont know", "i do not know", "dk", "idk", "no idea", "not sure", "unsure", "unknown", "na", "n a", "not applicable", "none", "nothing", "nil", "no", "nope", "no clue", "cant say", "cannot say", "skip", "dont know yet"]);

/** "don't know", "no idea", "n/a" and the like: not an answer, so it is never sent to the writer as if it were a fact about the business. */
export const isNonAnswer = (v: unknown): boolean => typeof v === "string" && NON_ANSWERS.has(v.toLowerCase().replace(/['’‘`]/g, "").replace(/[^a-z]+/g, " ").trim());
