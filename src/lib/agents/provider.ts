// The model call every agent makes goes through `modelFetch(slug)`. For an agent on Claude it is the normal fetch, untouched. For an agent
// switched to LM Studio it turns the Anthropic-style request the agent already builds (system, messages, max_tokens) into LM Studio's
// OpenAI-compatible chat request, and turns the answer back into the shape the agent already reads (content[].text and usage), so the
// agent's own prompt, parsing and limits do not change. The agent's key is sent as a Bearer token, except LM Studio's "no key" stand-in.
//
// OmniRoute is the backup route (Admin > OmniRoute). It speaks the same OpenAI-compatible chat protocol, so it shares `chatCompletions` with LM Studio:
//   - the main call fails (network error, timeout, 401, 403, 408, 429 or 5xx): the SAME request is sent once through OmniRoute;
//   - the agent has no main key: OmniRoute answers by itself, when "use when no key" is on;
//   - OmniRoute fails too: the caller gets the original response or error, so the agent uses its built-in fallback exactly as before.
// The Decision model (decision.ts) goes first: the agent's own chain of other models (Claude, OpenAI, LM Studio) is tried in order, each once, and a model
// that just failed rests for a few minutes so the next calls skip it. OmniRoute stays the last route after the chain.
// A 400, 404, 413 or 422 is a bug in the request itself, so it is not retried elsewhere. One retry only per model, never a loop.
//
// Server only.

import { decisionSteps, isCoolingDown, noteFailure, type ResolvedStep } from "./decision";
import { guardRequestInit, guardResponse } from "./guard-http";
import { agentApiKey, backupFor, lmSettings, LM_DEFAULT_MODEL, LM_NO_KEY, openaiModel, openaiSettings, providerFor } from "./keys";
import { CLAUDE_API_URL } from "./model";
import { getBackup, getDecision } from "./store";
import type { AgentRun } from "./types";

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

export function toChatRequest(anthropicBody: Record<string, unknown>, model: string, openai = false) {
  const messages: { role: string; content: unknown }[] = [];
  const system = textOf(anthropicBody.system);
  if (system) messages.push({ role: "system", content: system });
  for (const m of (anthropicBody.messages as { role?: string; content?: unknown }[] | undefined) ?? []) messages.push({ role: m.role === "assistant" ? "assistant" : "user", content: content(m.content) });
  // OpenAI's reasoning and GPT-5 models take max_completion_tokens and refuse a temperature; the others take the classic fields.
  if (openai && /^(o\d|gpt-5)/i.test(model)) return { model, messages, max_completion_tokens: anthropicBody.max_tokens, stream: false };
  return { model, messages, max_tokens: anthropicBody.max_tokens, temperature: typeof anthropicBody.temperature === "number" ? anthropicBody.temperature : 0.2, stream: false };
}

/** The model name to ask LM Studio for: a name the admin chose, else the connector's, never a Claude model name. */
export function lmModel(requested: unknown, connectorModel: string): string {
  const r = typeof requested === "string" ? requested.trim() : "";
  return r && !/^claude/i.test(r) && r !== LM_DEFAULT_MODEL ? r : connectorModel;
}

/** One OpenAI-compatible chat call (LM Studio, OmniRoute), answered in the shape the agents read: content[].text, usage and stop_reason. A refusal keeps its status. */
export async function chatCompletions(c: { baseUrl: string; key: string; body: Record<string, unknown>; model: string; signal?: AbortSignal; openai?: boolean }): Promise<Response> {
  const res = await fetch(`${c.baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(c.key && c.key !== LM_NO_KEY ? { authorization: `Bearer ${c.key}` } : {}) },
    body: JSON.stringify(toChatRequest(c.body, c.model, c.openai === true)),
    signal: c.signal,
  });
  if (!res.ok) return new Response(await res.text().catch(() => ""), { status: res.status });
  const j = (await res.json().catch(() => ({}))) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
  return new Response(
    JSON.stringify({ content: [{ type: "text", text: String(j.choices?.[0]?.message?.content ?? "") }], usage: { input_tokens: Number(j.usage?.prompt_tokens) || 0, output_tokens: Number(j.usage?.completion_tokens) || 0 }, stop_reason: "end_turn" }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

// ─── The OmniRoute backup ─────────────────────────────────────────────────────────────────────────────────────────────

/** Statuses that mean "the main model could not answer": try the backup. A 400, 404, 413 or 422 is a request bug: the backup would fail the same way. */
export function shouldFailOver(status: number): boolean {
  return status === 401 || status === 403 || status === 408 || status === 429 || (status >= 500 && status <= 599);
}

/** How long one agent call may take in all (main call plus backup) when the caller does not say: most agents give themselves 20 to 45 seconds. */
export const DEFAULT_BUDGET_MS = 30_000;
/** The main call gets this share of the budget, so the backup still has time left. */
export const PRIMARY_SHARE = 0.6;
const MIN_BACKUP_MS = 5_000;

export const ENGINE_HEADER = "x-agent-engine";
export const MODEL_HEADER = "x-agent-backup-model";
export const REASON_HEADER = "x-agent-failover-reason";
/** The engine tag of an answer that came from the agent's Decision chain (another provider's model), as against "omniroute-backup". */
export const PROVIDER_ENGINE = "provider-backup";

const reasonOf = (err: unknown): string => {
  const name = (err as { name?: string } | null)?.name;
  return name === "TimeoutError" || name === "AbortError" ? "timeout" : "network";
};

const STEP_MS = 30_000;
const cooldownMinutes = (slug: string): number => { try { return getDecision(slug).cooldownMin; } catch { return 10; } };

/** One model of the Decision chain, answered in the Anthropic shape. A failure rests that model and returns null. */
async function callStep(slug: string, s: ResolvedStep, body: Record<string, unknown>, signal: AbortSignal): Promise<Response | null> {
  try {
    let res: Response;
    if (s.provider === "claude") {
      res = await fetch(CLAUDE_API_URL, { method: "POST", headers: { "content-type": "application/json", "x-api-key": s.key, "anthropic-version": "2023-06-01" }, body: JSON.stringify({ ...body, model: s.model }), signal });
    } else if (s.provider === "openai") {
      res = await chatCompletions({ baseUrl: openaiSettings().baseUrl, key: s.key, body, model: s.model, signal, openai: true });
    } else {
      res = await chatCompletions({ baseUrl: lmSettings().baseUrl, key: s.key, body, model: s.model, signal });
    }
    if (!res.ok) { noteFailure(s.provider, s.model, String(res.status), cooldownMinutes(slug)); return null; }
    return res;
  } catch (err) {
    noteFailure(s.provider, s.model, reasonOf(err), cooldownMinutes(slug));
    return null;
  }
}

/** The same request through the agent's Decision chain: each model in order until one answers. Tagged so the run log says which model answered and why. Null when the chain is off, empty or every model failed. */
async function callChain(slug: string, body: Record<string, unknown>, signal: AbortSignal | undefined, reason: string, timeoutMs: number, mainModel: string): Promise<Response | null> {
  const deadline = Date.now() + Math.max(MIN_BACKUP_MS, timeoutMs);
  for (const s of decisionSteps(slug, mainModel)) {
    const left = deadline - Date.now();
    if (left < 1_000) break;
    const res = await callStep(slug, s, body, AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(Math.min(left, STEP_MS))]));
    if (!res) continue;
    const text = await res.text().catch(() => "");
    if (!text) continue;
    return new Response(text, { status: 200, headers: { "content-type": "application/json", [ENGINE_HEADER]: PROVIDER_ENGINE, [MODEL_HEADER]: s.model, [REASON_HEADER]: reason, "x-agent-backup-provider": s.provider } });
  }
  return null;
}

/** The same request through OmniRoute, answered in the Anthropic shape and tagged so the run log can say who answered. Null when it is not set up or it fails too. */
async function callBackup(slug: string, body: Record<string, unknown>, signal: AbortSignal | undefined, reason: string, timeoutMs: number): Promise<Response | null> {
  const b = backupFor(slug);
  if (!b) return null;
  try {
    const res = await chatCompletions({ baseUrl: b.baseUrl, key: b.key, body, model: b.model, signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(Math.max(MIN_BACKUP_MS, timeoutMs))]) });
    if (!res.ok) return null;
    const text = await res.text();
    return new Response(text, { status: 200, headers: { "content-type": "application/json", [ENGINE_HEADER]: "omniroute-backup", [MODEL_HEADER]: b.model, [REASON_HEADER]: reason } });
  } catch {
    return null;
  }
}

/** A plain text answer from OmniRoute for a caller that is not on `modelFetch` (the shared JSON helper, the LM Studio agent). Null when backup is off or not set up for this
 *  agent, when it is `missing-key` and the agent does not allow OmniRoute to run alone, or when OmniRoute fails. */
export async function backupAnswer(
  slug: string,
  body: { system?: string; user: string; maxTokens?: number; temperature?: number },
  reason: string,
  budgetMs = DEFAULT_BUDGET_MS,
  mainModel = "",
): Promise<{ text: string; model: string; reason: string; tokensIn: number; tokensOut: number; /** Who answered: a provider of the Decision chain, or OmniRoute. */ via: "claude" | "openai" | "lmstudio" | "omniroute" } | null> {
  const asked = { system: body.system ?? "", messages: [{ role: "user", content: body.user }], max_tokens: body.maxTokens ?? 2048, ...(body.temperature !== undefined ? { temperature: body.temperature } : {}) };
  const chained = await callChain(slug, asked, undefined, reason, budgetMs, mainModel);
  if (chained) {
    try {
      const j = (await chained.json()) as { content?: { text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
      const text = String(j.content?.[0]?.text ?? "");
      if (text) return { text, model: chained.headers.get(MODEL_HEADER) ?? "", reason, tokensIn: Number(j.usage?.input_tokens) || 0, tokensOut: Number(j.usage?.output_tokens) || 0, via: (chained.headers.get("x-agent-backup-provider") ?? "claude") as "claude" | "openai" | "lmstudio" };
    } catch { /* fall through to OmniRoute */ }
  }
  if (reason === "missing-key" && !getBackup(slug).onMissingKey) return null;
  const res = await callBackup(slug, { system: body.system ?? "", messages: [{ role: "user", content: body.user }], max_tokens: body.maxTokens ?? 2048, ...(body.temperature !== undefined ? { temperature: body.temperature } : {}) }, undefined, reason, budgetMs);
  if (!res) return null;
  try {
    const j = (await res.json()) as { content?: { text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
    const text = String(j.content?.[0]?.text ?? "");
    return { text, model: res.headers.get(MODEL_HEADER) ?? "", reason, tokensIn: Number(j.usage?.input_tokens) || 0, tokensOut: Number(j.usage?.output_tokens) || 0, via: "omniroute" };
  } catch {
    return null;
  }
}

/** What a finished call tells the run log: the engine, and for a backup answer the model and why the main call was not used. Spread it into `call.log({ ... })`. */
export function runTags(res: Response | undefined | null, base: "claude" | "local" = "claude"): { engine: AgentRun["engine"]; backupModel?: string; failoverReason?: string } {
  if (res?.headers?.get(ENGINE_HEADER) === PROVIDER_ENGINE) return { engine: PROVIDER_ENGINE, backupModel: res.headers.get(MODEL_HEADER) ?? "", failoverReason: res.headers.get(REASON_HEADER) ?? "" };
  if (res?.headers?.get(ENGINE_HEADER) === "omniroute-backup") return { engine: "omniroute-backup", backupModel: res.headers.get(MODEL_HEADER) ?? "", failoverReason: res.headers.get(REASON_HEADER) ?? "" };
  return { engine: base };
}

/** `noTools`: never add the agent's tools to this call (an agent that is being asked a question by another agent). */
export function modelFetch(slug: string, opts: { budgetMs?: number; noTools?: boolean; depth?: number; trail?: string[] } = {}): typeof fetch {
  const inner = modelFetchInner(slug, opts);
  // The safeguard (guard.ts): banking details and backend secrets are removed from what goes to the model and from what comes back, for every agent and every path.
  return (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => guardResponse(await inner(input, guardRequestInit(init)))) as typeof fetch;
}

function modelFetchInner(slug: string, opts: { budgetMs?: number; noTools?: boolean; depth?: number; trail?: string[] } = {}): typeof fetch {
  const budget = Math.max(2 * MIN_BACKUP_MS, opts.budgetMs ?? DEFAULT_BUDGET_MS);
  return (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const prov = providerFor(slug);
    const lm = prov === "lmstudio";
    const oa = prov === "openai";
    const key = agentApiKey(slug);
    const backup = backupFor(slug);
    let body: Record<string, unknown> = {};
    try { body = JSON.parse(String(init?.body ?? "{}")); } catch { /* an empty request */ }

    // No main key: OmniRoute answers by itself when the agent allows it, otherwise the call goes as it always did.
    if (!key) {
      if (backup && getBackup(slug).onMissingKey) return (await callBackup(slug, body, init?.signal ?? undefined, "missing-key", budget)) ?? new Response("", { status: 503 });
      return fetch(input, init);
    }

    const started = Date.now();
    // The model this call asks first, and the other models the agent may move to (its Decision chain) if this one cannot answer.
    const mainModel = oa ? openaiModel(body.model, openaiSettings().model) : lm ? lmModel(body.model, lmSettings().model) : String(body.model ?? "");
    const restMin = cooldownMinutes(slug);
    const hasChain = decisionSteps(slug, mainModel).length > 0;
    const hasBackup = Boolean(backup) || hasChain;
    // A model that failed a moment ago (out of quota, a refused key) is left alone: go straight to the chain, and come back to it only if the chain cannot answer.
    if (hasChain && isCoolingDown(prov, mainModel)) {
      const early = await callChain(slug, body, init?.signal ?? undefined, "cooling-down", budget, mainModel);
      if (early) return early;
    }
    // With a backup ready the main call gets a share of the time; without one it runs exactly as today, on the caller's own signal.
    const signal = hasBackup ? AbortSignal.any([...(init?.signal ? [init.signal] : []), AbortSignal.timeout(Math.round(budget * PRIMARY_SHARE))]) : init?.signal ?? undefined;
    const main = async (): Promise<Response> => {
      if (oa) {
        // OpenAI: the agent's own request (system, messages, limits) is sent as a chat request. Tools (function calling) are Claude-only for now.
        const s = openaiSettings();
        return chatCompletions({ baseUrl: s.baseUrl, key, body, model: openaiModel(body.model, s.model), signal, openai: true });
      }
      if (!lm) {
        const sent = hasBackup ? { ...init, signal } : init;
        // An agent with tools (Connectors tab) gets them attached and the calls run for it; an agent with none sends exactly this request, untouched.
        if (!opts.noTools) {
          const withTools = await (await import("./tools")).claudeToolLoop(slug, input, sent, body, { depth: opts.depth, trail: opts.trail });
          if (withTools) return withTools;
        }
        return fetch(input, sent);
      }
      const s = lmSettings();
      return chatCompletions({ baseUrl: s.baseUrl, key, body, model: lmModel(body.model, s.model), signal });
    };

    let res: Response;
    try {
      res = await main();
    } catch (err) {
      if (init?.signal?.aborted) throw err; // the caller gave up: nothing to retry
      noteFailure(prov, mainModel, reasonOf(err), restMin);
      const chained = hasChain ? await callChain(slug, body, init?.signal ?? undefined, reasonOf(err), budget - (Date.now() - started), mainModel) : null;
      if (chained) return chained;
      const rescued = backup ? await callBackup(slug, body, init?.signal ?? undefined, reasonOf(err), budget - (Date.now() - started)) : null;
      if (rescued) return rescued;
      throw err;
    }
    if (hasBackup && shouldFailOver(res.status)) {
      noteFailure(prov, mainModel, String(res.status), restMin);
      const chained = hasChain ? await callChain(slug, body, init?.signal ?? undefined, String(res.status), budget - (Date.now() - started), mainModel) : null;
      if (chained) return chained;
      const rescued = !backup ? null : await callBackup(slug, body, init?.signal ?? undefined, String(res.status), budget - (Date.now() - started));
      if (rescued) return rescued;
    }
    return res;
  }) as typeof fetch;
}
