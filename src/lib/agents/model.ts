// One small, testable way to call Claude for the Configuration Center itself (test runs, the improvement job). The agents'
// own calls keep their own fetch code; they only borrow the prompt, model and limits from their config (lib/agents/runtime.ts).

import { MODEL_PRICE } from "./defs";

export const CLAUDE_API_URL = "https://api.anthropic.com/v1/messages";

export interface ModelCall { system: string; user: string; model: string; maxTokens: number; apiKey?: string; fetchImpl?: typeof fetch; timeoutMs?: number; /** Go on with no key: the caller's fetch (modelFetch) is able to answer from OmniRoute alone. */ keyless?: boolean; /** Ask the model not to think first. Some models spend the whole token budget on thinking and return no text. */ noThinking?: boolean; /** A picture for the model to look at (a JPEG, base64), sent with the text. */ image?: { mediaType: "image/jpeg"; data: string } }
export interface ModelResult { text: string; tokensIn: number; tokensOut: number; latencyMs: number }

export const anthropicKey = (): string => (process.env.ANTHROPIC_API_KEY ?? "").trim();

/** Estimated cost in US dollars; a model we don't know is priced as Sonnet. */
export function costUsd(model: string, tokensIn: number, tokensOut: number): number {
  const p = MODEL_PRICE[model] ?? MODEL_PRICE["claude-sonnet-4-5"];
  return Math.round(((tokensIn * p.in + tokensOut * p.out) / 1_000_000) * 1_000_000) / 1_000_000;
}

/** Returns null when there is no key or the call fails (callers fall back / skip). Never throws. */
export async function callClaude(c: ModelCall): Promise<ModelResult | null> {
  const apiKey = (c.apiKey ?? anthropicKey()).trim();
  if (!apiKey && !c.keyless) return null;
  const started = Date.now();
  try {
    const res = await (c.fetchImpl ?? fetch)(CLAUDE_API_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: c.model, max_tokens: Math.max(64, c.maxTokens), ...(c.noThinking ? { thinking: { type: "disabled" } } : {}), system: c.system, messages: [{ role: "user", content: c.image ? [{ type: "image", source: { type: "base64", media_type: c.image.mediaType, data: c.image.data } }, { type: "text", text: c.user }] : c.user }] }),
      signal: AbortSignal.timeout(c.timeoutMs ?? 45_000),
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
    const text = (payload.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
    return { text, tokensIn: Number(payload.usage?.input_tokens) || 0, tokensOut: Number(payload.usage?.output_tokens) || 0, latencyMs: Date.now() - started };
  } catch {
    return null;
  }
}
