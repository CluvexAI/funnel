// Ideal Customer Persona: the link to the Agent Configuration Center (Admin > AI agents). The three ICP agents are registered there
// (lib/agents/defs.ts): the persona writer, the analysis writer and the customer analyst. Every OpenAI call of theirs starts here, so the
// admin's settings apply: the pause switch and spend cap, the model, extra instructions added after the built-in prompt, the API key (the
// agent's own, the shared OpenAI connector's, or OPENAI_API_KEY) and the OpenAI address, and every run is logged against the agent.
// Until an admin publishes a version, the agent runs exactly as it did before. Server only.

import { isCoolingDown, noteFailure } from "@/lib/agents/decision";
import { agentApiKey, openaiSettings } from "@/lib/agents/keys";
import { backupAnswer } from "@/lib/agents/provider";
import { recordAgentRun } from "@/lib/agents/runtime";
import { getDecision } from "@/lib/agents/store";
import { openAgentCall } from "@/lib/agents/use";
import type { AgentRun } from "@/lib/agents/types";
import { agentModel } from "./agent";
import type { IcpSlug } from "./slugs";

export interface IcpRunLog { input: string; output: string; ok: boolean; engine: AgentRun["engine"]; fallback: boolean; /** The model that really answered. */ model?: string; tokensIn?: number; tokensOut?: number; latencyMs?: number; outcome?: string; backupModel?: string; failoverReason?: string }

export interface IcpCall {
  slug: IcpSlug;
  /** True when the agent must not call the model: paused by the admin, the master switch, over its spend cap, or the action is gated. */
  stopped: boolean;
  why: string;
  /** The model to ask first: the one an admin published on the agent, else ICP_AGENT_OPENAI_MODEL (and the rest of agentModel()). */
  model: string;
  /** The most tokens one answer may use (the admin's limit once a version is published). */
  maxTokens: number;
  key: string;
  /** OpenAI's address up to /v1 (the shared OpenAI connector can point it elsewhere). */
  baseUrl: string;
  /** The built-in prompt with the admin's published additions. */
  system: (builtin: string) => string;
  log: (r: IcpRunLog) => void;
  /** When OpenAI cannot answer: the agent's Decision chain (other models, in order), then OmniRoute (Admin > OmniRoute). Null when both are off or fail. `mainModel` is the one that just failed. */
  backup: (body: { system: string; user: string; maxTokens: number }, reason: string, mainModel?: string) => ReturnType<typeof backupAnswer>;
  /** The model failed (status as text, "timeout" or "network"): it rests for the agent's rest time, so the next calls go straight to the chain. */
  failed: (model: string, reason: string) => void;
  /** The model failed a moment ago and is resting. */
  resting: (model: string) => boolean;
}

const restMinutes = (slug: string): number => { try { return getDecision(slug).cooldownMin; } catch { return 10; } };

export function openIcpCall(slug: IcpSlug, o: { maxTokens: number; task?: string; action: string; env?: NodeJS.ProcessEnv }): IcpCall {
  const base = openAgentCall(slug, { model: agentModel(o.env), maxTokens: o.maxTokens }, { task: o.task, action: o.action });
  return {
    slug, stopped: base.stopped, why: base.why, model: base.model, maxTokens: base.maxTokens,
    key: agentApiKey(slug), baseUrl: openaiSettings().baseUrl, system: base.system,
    log: (r) => { recordAgentRun(slug, { resolved: base.resolved, tierOutcome: base.gate.outcome, ...r, model: r.model ?? base.model }); },
    backup: (body, reason, mainModel) => backupAnswer(slug, body, reason, undefined, mainModel),
    failed: (model, reason) => noteFailure("openai", model, reason, restMinutes(slug)),
    resting: (model) => isCoolingDown("openai", model),
  };
}

/** What to tell the person when the admin has switched the agent off. */
export const pausedMessage = (why: string): string =>
  why === "over-cap" ? "This AI agent has reached its spend limit. Ask your admin to raise it in AI agents."
    : why === "gated" ? "Your admin has set this AI agent to need approval, so it cannot run on its own."
      : "Your admin has paused this AI agent. Ask them to turn it back on in AI agents.";
