// The LM Studio search agent: reads a sentence such as "VPs of sales at US SaaS companies" and returns the Search filters of Outreach.
// It runs on a model served by LM Studio (its OpenAI-compatible local server), not on a paid API. The server address and default model are
// set on the "LM Studio" connector in the Shared connector library (Admin > AI Agents); the temperature and time limit, the model name
// for this agent, its key and the usual pause switch, guardrails and extra instructions are set on the agent itself.
// It never throws: no server, a paused agent or an unusable answer gives { json: null } and the built-in reader takes over.
// The server running this code must be able to reach the address, so "localhost" only works when LM Studio runs on that same machine.

import { openAgentCall } from "@/lib/agents/use";
import { agentApiKey, lmBaseUrl, lmSettings, LM_DEFAULT_MODEL, LM_NO_KEY } from "@/lib/agents/keys";
import { liveParams } from "@/lib/agents/params-live";
import { extractJson } from "@/lib/content-studio/llm";

export const LMSTUDIO_SLUG = "outreach-search-lmstudio";
export const LMSTUDIO_DEFAULT_MODEL = LM_DEFAULT_MODEL;
export { lmBaseUrl };

export interface LmAsked { json: Record<string, unknown> | null; engine: "lmstudio" | "builtin"; why: string }

export async function askLmStudio(system: string, sentence: string, maxTokens = 500, payload?: unknown): Promise<LmAsked> {
  const lm = lmSettings();
  const call = openAgentCall(LMSTUDIO_SLUG, { model: lm.model, maxTokens }, { task: sentence, action: "parse_search" });
  if (call.stopped) return { json: null, engine: "builtin", why: "The LM Studio search agent is paused or has reached its limit." };
  const p = liveParams(LMSTUDIO_SLUG);
  const url = `${lm.baseUrl}/chat/completions`;
  const timeout = Math.min(120, Math.max(5, Number(p.timeout_s) || 30)) * 1000;
  const key = agentApiKey(LMSTUDIO_SLUG); // its own key, the library's, or LMSTUDIO_API_KEY; never logged
  const started = Date.now();
  const fail = (why: string, output: string) => { call.log({ input: sentence, output, ok: false, engine: "fallback", fallback: true, latencyMs: Date.now() - started, costUsd: 0 }); return { json: null, engine: "builtin" as const, why }; };
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...(key && key !== LM_NO_KEY ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({ model: call.model, temperature: Number(p.temperature), max_tokens: call.maxTokens, stream: false, messages: [{ role: "system", content: call.system(system) }, { role: "user", content: JSON.stringify(payload ?? { sentence }) }] }),
      signal: AbortSignal.timeout(timeout),
    });
    if (res.status === 401 || res.status === 403) return fail("LM Studio refused the API key. Check the key on the agent (Connectors tab) or in the Shared connector library.", `HTTP ${res.status}`);
    if (!res.ok) return fail(`LM Studio answered ${res.status}. Check the model name in AI Agents.`, `HTTP ${res.status}`);
    const answer = (await res.json()) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
    const text = String(answer.choices?.[0]?.message?.content ?? "");
    const parsed = extractJson(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return fail("LM Studio's answer could not be used.", text.slice(0, 300));
    call.log({ input: sentence, output: text.slice(0, 300), ok: true, engine: "local", fallback: false, outcome: "parse_search", tokensIn: Number(answer.usage?.prompt_tokens) || 0, tokensOut: Number(answer.usage?.completion_tokens) || 0, latencyMs: Date.now() - started, costUsd: 0 });
    return { json: parsed as Record<string, unknown>, engine: "lmstudio", why: "" };
  } catch {
    return fail("LM Studio could not be reached. Is its server running and is the address in the Shared connector library right?", "Request failed");
  }
}
