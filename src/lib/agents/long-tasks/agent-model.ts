// One model call for a long task, made AS the agent: its own live version (model, token limit, prompt, memory, skills), its own key and provider,
// its tools (every tool call still goes through the same gate and approval queue as any other run), the OmniRoute backup, and its spend cap.
// Server only.

import { apiMessage, reasonFor } from "../ask";
import { CLAUDE_API_URL, costUsd } from "../model";
import { agentApiKey, agentCanCall, PROVIDERS, providerFor } from "../keys";
import { ENGINE_HEADER, MODEL_HEADER, modelFetch, PROVIDER_ENGINE } from "../provider";
import { promptForVersion, recordAgentRun } from "../runtime";
import { capStatus, getAgent, liveVersion } from "../store";
import type { ModelFn } from "./graph";

/** The agent cannot continue right now for a reason an admin must fix (spend cap, no key, no version). The task is paused, not failed. */
export class NeedsAdmin extends Error {}

export function agentModel(slug: string, taskTitle: string, now: () => number = Date.now, opts: { noTools?: boolean; outcome?: string } = {}): ModelFn {
  return async (user, o) => {
    const agent = getAgent(slug);
    if (!agent) throw new NeedsAdmin("The agent does not exist any more.");
    const version = liveVersion(slug);
    if (agent.cls === "C" || !version || version.model === "—" || version.maxTokens <= 0) throw new NeedsAdmin("This agent runs on rules and has no model, so it cannot work on a long task.");
    if (capStatus(slug, now()).stoppedBy) throw new NeedsAdmin("The agent's monthly spend cap has been reached. Raise it on the Performance tab, then resume the task.");
    if (!agentCanCall(slug)) throw new NeedsAdmin(`No ${PROVIDERS[providerFor(slug)].label} key is set for this agent.`);

    const started = now();
    const body = {
      model: version.model,
      max_tokens: Math.min(o?.maxTokens ?? (version.maxTokens || 1500), 3000),
      system: promptForVersion(slug, version, user),
      messages: [{ role: "user", content: user }],
    };
    const res = await modelFetch(slug, { budgetMs: 55_000, noTools: opts.noTools })(CLAUDE_API_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": agentApiKey(slug), "anthropic-version": "2023-06-01" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(58_000),
    });
    // Say what the provider said (out of quota, a rate limit, a key it refused), not only the number: the same wording as Ask.
    if (!res.ok) throw new Error(reasonFor(res.status, PROVIDERS[providerFor(slug)].label, apiMessage(await res.text().catch(() => ""))));
    const j = (await res.json().catch(() => ({}))) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
    const text = (j.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("").trim();
    if (!text) throw new Error("The model answered with no text.");
    const answeredBy = res.headers.get(ENGINE_HEADER);
    const backupModel = answeredBy === "omniroute-backup" || answeredBy === PROVIDER_ENGINE ? res.headers.get(MODEL_HEADER) ?? "" : "";
    const tokensIn = Number(j.usage?.input_tokens) || 0, tokensOut = Number(j.usage?.output_tokens) || 0;
    const cost = costUsd(backupModel || version.model, tokensIn, tokensOut);
    try {
      recordAgentRun(slug, { input: `Long task "${taskTitle.slice(0, 80)}": ${user.slice(0, 200)}`, output: text.slice(0, 400), ok: true, engine: backupModel ? (answeredBy === PROVIDER_ENGINE ? PROVIDER_ENGINE : "omniroute-backup") : "claude", model: version.model, ...(backupModel ? { backupModel } : {}), tokensIn, tokensOut, latencyMs: now() - started, costUsd: cost, outcome: opts.outcome ?? "long task" });
    } catch { /* logging never stops the task */ }
    return { text, tokensIn, tokensOut, costUsd: cost };
  };
}
