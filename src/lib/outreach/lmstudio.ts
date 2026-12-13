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
import { backupAnswer } from "@/lib/agents/provider";

export const LMSTUDIO_SLUG = "outreach-search-lmstudio";
export const LMSTUDIO_DEFAULT_MODEL = LM_DEFAULT_MODEL;
export { lmBaseUrl };

export interface LmAsked { json: Record<string, unknown> | null; engine: "lmstudio" | "omniroute" | "builtin"; why: string }

// After LM Studio could not be reached, it is not asked again for a minute: a search reads many pages, and each would otherwise wait for the same failure.
let down: { url: string; until: number } | null = null;
const DOWN_MS = 60_000;
/** Forgets that LM Studio was unreachable (the next question tries it again). */
export const lmForgetDown = (): void => { down = null; };

export async function askLmStudio(system: string, sentence: string, maxTokens = 500, payload?: unknown): Promise<LmAsked> {
  const lm = lmSettings();
  const call = openAgentCall(LMSTUDIO_SLUG, { model: lm.model, maxTokens }, { task: sentence, action: "parse_search" });
  if (call.stopped) return { json: null, engine: "builtin", why: "The LM Studio search agent is paused or has reached its limit." };
  const p = liveParams(LMSTUDIO_SLUG);
  const url = `${lm.baseUrl}/chat/completions`;
  const timeout = Math.min(120, Math.max(5, Number(p.timeout_s) || 30)) * 1000;
  const key = agentApiKey(LMSTUDIO_SLUG); // its own key, the library's, or LMSTUDIO_API_KEY; never logged
  const started = Date.now();
  // When LM Studio cannot answer, the OmniRoute backup (Admin > OmniRoute) gets one try before the built-in reader takes over.
  const rescue = async (reason: string): Promise<LmAsked | null> => {
    const r = await backupAnswer(LMSTUDIO_SLUG, { system: call.system(system), user: JSON.stringify(payload ?? { sentence }), maxTokens: call.maxTokens, temperature: Number(p.temperature) }, reason, timeout);
    const parsed = r ? extractJson(r.text) : null;
    if (!r || !parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    call.log({ input: sentence, output: r.text.slice(0, 300), ok: true, engine: "omniroute-backup", backupModel: r.model, failoverReason: r.reason, fallback: false, outcome: "parse_search", tokensIn: r.tokensIn, tokensOut: r.tokensOut, latencyMs: Date.now() - started, costUsd: 0 });
    return { json: parsed as Record<string, unknown>, engine: "omniroute", why: "" };
  };
  const fail = async (why: string, output: string, reason = "failed") => {
    const saved = await rescue(reason);
    if (saved) return saved;
    call.log({ input: sentence, output, ok: false, engine: "fallback", fallback: true, latencyMs: Date.now() - started, costUsd: 0 }); return { json: null, engine: "builtin" as const, why }; };
  const notReached = (): string => `LM Studio could not be reached at ${lm.baseUrl}. Start LM Studio, load a model and turn on its local server (Developer tab > Start Server), or set the right address on the LM Studio connector in AI Agents.`;
  if (down && down.url === url && Date.now() < down.until) return await fail(notReached(), "LM Studio was not reached a moment ago", "unreachable");
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...(key && key !== LM_NO_KEY ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({ model: call.model, temperature: Number(p.temperature), max_tokens: call.maxTokens, stream: false, messages: [{ role: "system", content: call.system(system) }, { role: "user", content: JSON.stringify(payload ?? { sentence }) }] }),
      signal: AbortSignal.timeout(timeout),
    });
    if (res.status === 401 || res.status === 403) return await fail("LM Studio refused the API key. Check the key on the agent (Connectors tab) or in the Shared connector library.", `HTTP ${res.status}`, String(res.status));
    if (!res.ok) return await fail(`LM Studio answered ${res.status}. Check the model name in AI Agents.`, `HTTP ${res.status}`, String(res.status));
    const answer = (await res.json()) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
    const text = String(answer.choices?.[0]?.message?.content ?? "");
    const parsed = extractJson(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return await fail("LM Studio's answer could not be used.", text.slice(0, 300));
    call.log({ input: sentence, output: text.slice(0, 300), ok: true, engine: "local", fallback: false, outcome: "parse_search", tokensIn: Number(answer.usage?.prompt_tokens) || 0, tokensOut: Number(answer.usage?.completion_tokens) || 0, latencyMs: Date.now() - started, costUsd: 0 });
    return { json: parsed as Record<string, unknown>, engine: "lmstudio", why: "" };
  } catch {
    down = { url, until: Date.now() + DOWN_MS };
    return await fail(notReached(), "Request failed");
  }
}
