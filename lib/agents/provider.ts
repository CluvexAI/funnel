// The model call every agent makes goes through `modelFetch(slug)`. For an agent on Claude it is the normal fetch, untouched. For an agent
// switched to LM Studio it turns the Anthropic-style request the agent already builds (system, messages, max_tokens) into LM Studio's
// OpenAI-compatible chat request, and turns the answer back into the shape the agent already reads (content[].text and usage), so the
// agent's own prompt, parsing and limits do not change. The agent's key is sent as a Bearer token, except LM Studio's "no key" stand-in.
//
// Server only.

import { agentApiKey, lmSettings, LM_DEFAULT_MODEL, LM_NO_KEY, providerFor } from "./keys";

type Block = { type?: string; text?: string; source?: { type?: string; url?: string; media_type?: string; data?: string } };
type Part = { type: string; text?: string; image_url?: { url: string } };

const textOf = (v: unknown): string =>
  typeof v === "string" ? v : Array.isArray(v) ? (v as Block[]).map((b) => (typeof b === "string" ? b : b?.type === "text" ? b.text ?? "" : "")).filter(Boolean).join("\n") : "";

/** Anthropic message content (text and image blocks) as OpenAI-style content. */
function content(v: unknown): string | Part[] {
  if (!Array.isArray(v)) return textOf(v);
  const parts: Part[] = [];
  for (const b of v as Block[]) {
    if (b?.type === "text") parts.push({ type: "text", text: b.text ?? "" });
    else if (b?.type === "image" && b.source?.type === "url" && b.source.url) parts.push({ type: "image_url", image_url: { url: b.source.url } });
    else if (b?.type === "image" && b.source?.type === "base64" && b.source.data) parts.push({ type: "image_url", image_url: { url: `data:${b.source.media_type ?? "image/png"};base64,${b.source.data}` } });
  }
  return parts.every((p) => p.type === "text") ? parts.map((p) => p.text).join("\n") : parts;
}

export function toChatRequest(anthropicBody: Record<string, unknown>, model: string) {
  const messages: { role: string; content: unknown }[] = [];
  const system = textOf(anthropicBody.system);
  if (system) messages.push({ role: "system", content: system });
  for (const m of (anthropicBody.messages as { role?: string; content?: unknown }[] | undefined) ?? []) messages.push({ role: m.role === "assistant" ? "assistant" : "user", content: content(m.content) });
  return { model, messages, max_tokens: anthropicBody.max_tokens, temperature: typeof anthropicBody.temperature === "number" ? anthropicBody.temperature : 0.2, stream: false };
}

/** The model name to ask LM Studio for: a name the admin chose, else the connector's, never a Claude model name. */
export function lmModel(requested: unknown, connectorModel: string): string {
  const r = typeof requested === "string" ? requested.trim() : "";
  return r && !/^claude/i.test(r) && r !== LM_DEFAULT_MODEL ? r : connectorModel;
}

export function modelFetch(slug: string): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    if (providerFor(slug) !== "lmstudio") return fetch(input, init);
    const lm = lmSettings();
    let body: Record<string, unknown> = {};
    try { body = JSON.parse(String(init?.body ?? "{}")); } catch { /* an empty request */ }
    const key = agentApiKey(slug);
    const res = await fetch(`${lm.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(key && key !== LM_NO_KEY ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify(toChatRequest(body, lmModel(body.model, lm.model))),
      signal: init?.signal,
    });
    if (!res.ok) return new Response(await res.text().catch(() => ""), { status: res.status });
    const j = (await res.json().catch(() => ({}))) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
    return new Response(
      JSON.stringify({ content: [{ type: "text", text: String(j.choices?.[0]?.message?.content ?? "") }], usage: { input_tokens: Number(j.usage?.prompt_tokens) || 0, output_tokens: Number(j.usage?.completion_tokens) || 0 }, stop_reason: "end_turn" }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;
}
