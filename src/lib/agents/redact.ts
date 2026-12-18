// Personal details and secrets are removed before text goes to a model or into an agent's memory.

/** Removes what must never reach the improvement model: emails, phone numbers, keys / tokens, card-like numbers, long ids and URLs with tokens. */
export function redact(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]")
    .replace(/\b(?:sk|pk|rk|key|tok|token|secret|bearer)[-_ ]?[A-Za-z0-9_\-]{16,}\b/gi, "[secret]")
    .replace(/\b[A-Za-z0-9_\-]{32,}\b/g, "[id]")
    .replace(/https?:\/\/[^\s"']*[?&](?:token|key|secret|sig|signature|access_token)=[^\s"']*/gi, "[url]")
    .replace(/\b(?:\d[ -]?){13,19}\b/g, "[number]")
    .replace(/(?:\+?\d[\d\s().-]{8,}\d)/g, "[phone]");
}
