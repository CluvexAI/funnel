// Ideal Customer Persona: why the AI writer could not give an answer, in a form the page can show. The messages never repeat a key, a
// request or what OpenAI sent back; they say only what the person (or their admin) can act on.

export type GenerationCode = "not_configured" | "bad_answer" | "rejected" | "model_missing" | "busy" | "upstream" | "paused";

export class GenerationError extends Error {
  constructor(message: string, readonly code: GenerationCode) { super(message); }
}
