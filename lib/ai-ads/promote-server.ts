// Server side of the Promote employee: the Claude calls, the agent config (Admin → AI agents) and the run log.
// Kept apart from promote.ts because that file is also imported by browser components and must not pull in node:fs.

import { modelFetch, runTags } from "@/lib/agents/provider";
import { agentApiKey, agentCanCall } from "@/lib/agents/keys";
import { gateAction, recordAgentRun, resolveAgent, type Resolved } from "@/lib/agents/runtime";
import { PROMOTE_SYSTEM } from "./prompts";
import { builtinOffers, clean, type Engine, type PromoteContext } from "./promote";

export const AGENT_SLUG = "ai-ads-promote";
const CLAUDE_API_URL = "https://api.anthropic.com/v1/messages";
const claudeModel = (): string => process.env.CLAUDE_MODEL || "claude-sonnet-5-5";

function contextBlock(c: PromoteContext): string {
  return JSON.stringify({ niche: c.niche, discount: c.discount && c.discount !== "none" ? c.discount : null, business: c.businessName ?? null, city: c.city ?? null, website: c.website ?? null });
}

interface Asked { text: string; tokensIn: number; tokensOut: number; latencyMs: number; tags?: ReturnType<typeof runTags> }

/** Prompt, model and token limit come from the agent's published config (Admin → AI agents); without one, today's built-in values. */
async function ask(user: string, apiKey: string, fetchImpl: typeof fetch, resolved: Resolved): Promise<Asked | null> {
  const system = resolved.ok ? resolved.config.systemPrompt : PROMOTE_SYSTEM;
  const model = resolved.ok ? resolved.config.model : claudeModel();
  const maxTokens = resolved.ok ? resolved.config.maxTokens || 700 : 700;
  const started = Date.now();
  try {
    const res = await fetchImpl(CLAUDE_API_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: "user", content: user }] }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
    const text = (payload.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
    return { text, tokensIn: Number(payload.usage?.input_tokens) || 0, tokensOut: Number(payload.usage?.output_tokens) || 0, latencyMs: Date.now() - started, tags: runTags(res) };
  } catch {
    return null;
  }
}

/** Runs the agent's switches and the draft gate; returns what the call may do and a logger for the result. */
function begin(task: string) {
  const resolved = resolveAgent(AGENT_SLUG, { task });
  const gate = gateAction(AGENT_SLUG, "draft_offers");
  const stopped = (!resolved.ok && resolved.reason !== "no-config") || !gate.allowed;
  const log = (output: string, ok: boolean, engine: Engine, asked: Asked | null) =>
    recordAgentRun(AGENT_SLUG, { resolved, input: task.slice(0, 300), output, ok, engine: engine === "claude" ? asked?.tags?.engine ?? "claude" : "fallback", backupModel: asked?.tags?.backupModel, failoverReason: asked?.tags?.failoverReason, tokensIn: asked?.tokensIn, tokensOut: asked?.tokensOut, latencyMs: asked?.latencyMs, tierOutcome: gate.outcome, fallback: engine !== "claude", outcome: "offers drafted" });
  return { resolved, stopped, log };
}

function parseJson(text: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as unknown;
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Five offer ideas for the niche. `instructions` is the advertiser's own prompt text (the editable box in the builder). */
export async function suggestOffers(
  ctx: PromoteContext,
  instructions: string,
  round: number,
  deps: { apiKey?: string; fetchImpl?: typeof fetch } = {},
): Promise<{ suggestions: string[]; engine: Engine }> {
  const fallback = { suggestions: builtinOffers(ctx.niche, ctx.discount, round), engine: "builtin" as const };
  const apiKey = (deps.apiKey ?? agentApiKey(AGENT_SLUG)).trim();
  const canCall = deps.apiKey !== undefined ? !!apiKey : agentCanCall(AGENT_SLUG);
  const run = begin(`${ctx.niche} · suggest offers #${round + 1}`);
  if (!canCall || run.stopped) {
    run.log(fallback.suggestions.join(" | "), true, "builtin", null);
    return fallback;
  }
  const user =
    `Context: ${contextBlock(ctx)}\n` +
    `<advertiser_instructions>${clean(instructions, 500)}</advertiser_instructions>\n` +
    `Write 5 DIFFERENT high-converting ad offers for this business (variation ${round + 1}). ` +
    `Reply with JSON only: {"suggestions": [string, string, string, string, string]}.`;
  const asked = await ask(user, apiKey, deps.fetchImpl ?? modelFetch(AGENT_SLUG, { budgetMs: 25_000 }), run.resolved);
  const json = asked?.text ? parseJson(asked.text) : null;
  const list = Array.isArray(json?.suggestions) ? (json!.suggestions as unknown[]).map((x) => clean(x, 100)).filter(Boolean) : [];
  if (list.length < 3) {
    run.log(fallback.suggestions.join(" | "), false, "builtin", asked);
    return fallback;
  }
  // Top up with built-in ideas if Claude returned fewer than five.
  const extra = builtinOffers(ctx.niche, ctx.discount, round).filter((b) => !list.includes(b));
  const suggestions = [...list, ...extra].slice(0, 5);
  run.log(suggestions.join(" | "), true, "claude", asked);
  return { suggestions, engine: "claude" };
}

/** Sharpen an offer the advertiser wrote themselves (Write Your Own). Returns the original text unchanged when Claude is unavailable. */
export async function improveOffer(
  ctx: PromoteContext,
  offer: string,
  deps: { apiKey?: string; fetchImpl?: typeof fetch } = {},
): Promise<{ offer: string; engine: Engine }> {
  const original = clean(offer, 300);
  const apiKey = (deps.apiKey ?? agentApiKey(AGENT_SLUG)).trim();
  const canCall = deps.apiKey !== undefined ? !!apiKey : agentCanCall(AGENT_SLUG);
  if (!canCall || !original) return { offer: original, engine: "builtin" };
  const run = begin(`${ctx.niche} · improve: ${original}`);
  if (run.stopped) {
    run.log(original, true, "builtin", null);
    return { offer: original, engine: "builtin" };
  }
  const user =
    `Context: ${contextBlock(ctx)}\n` +
    `<advertiser_instructions>Improve this ad offer: ${original}</advertiser_instructions>\n` +
    `Rewrite it as ONE clearer, more specific, higher-converting offer (max 90 characters, one emoji at the end). Keep the advertiser's meaning and any prices or facts they gave; add none. ` +
    `Reply with JSON only: {"offer": string}.`;
  const asked = await ask(user, apiKey, deps.fetchImpl ?? modelFetch(AGENT_SLUG, { budgetMs: 25_000 }), run.resolved);
  const json = asked?.text ? parseJson(asked.text) : null;
  const better = clean(json?.offer, 100);
  run.log(better || original, !!better, better ? "claude" : "builtin", asked);
  return better ? { offer: better, engine: "claude" } : { offer: original, engine: "builtin" };
}
