// The one call every Claude agent makes to pick up its Configuration Center settings. It wraps the loader (resolveAgent), the
// approval-tier gate (gateAction) and the run log (recordAgentRun) so an agent file needs three lines, not thirty.
//
// Two ways an agent can take its prompt from the center:
//   • replace  — the agent's built-in prompt is a fixed string, kept as a named constant and used as the default. Once a version is
//                published the center's assembled prompt replaces it (Create Ad, Promote use this through their own code).
//   • overlay  — the built-in prompt is built from live data (the business, the findings) and carries the output format, so it
//                always stays. What an admin writes is added after it, under "Additional instructions from the administrator".
// Either way, until an admin publishes a version the agent runs EXACTLY as it did before: the seeded version 1 is "pristine" and
// is ignored here, so its prompt, model and token limit are the built-in ones. That is what the parity tests prove.
//
// Server only (the loader reads the store). Browser components must not import this file.

import { gateAction, guidanceFor, recordAgentRun, resolveAgent, runtimeEnabled, type Resolved } from "./runtime";
import type { AgentRun, TierOutcome } from "./types";

/** Agents whose built-in prompt is built from live data: an admin's text is added to it, never replaces it. */
export const OVERLAY_AGENTS: ReadonlySet<string> = new Set([
  "icp-persona-writer", "icp-analysis-writer", "icp-customer-analyst", "icp-report-writer", "ai-audit-agent", "ai-audit-narrative", "vsl-script", "ai-product-agent", "ad-offers-agent", "ai-content-agent", "business-profile-inference", "content-studio-video-ai", "ai-video-director", "social-viral-strategist", "website-builder-agent", "viral-reel-agent", "seo-geo-content-judge", "seo-geo-fix-writer", "outreach-writer", "outreach-search-lmstudio",
]);
export const isOverlayAgent = (slug: string): boolean => OVERLAY_AGENTS.has(slug);

/** Placeholder text older seeds carried; never sent to the model. */
const PLACEHOLDER = /^(seeded from|documentation only)/i;

export interface AgentCall {
  /** True when the agent must not call the model: paused, the master switch, over its cap, or the action is gated. Use the built-in path. */
  stopped: boolean;
  why: string;
  resolved: Resolved;
  gate: { allowed: boolean; outcome: TierOutcome };
  /** The system prompt to send: the built-in one, with the admin's published additions when there are any. */
  system: (builtin: string) => string;
  /** Model and token limit: the built-in ones until a version is published, then the version's. */
  model: string;
  maxTokens: number;
  /** Records the run against the version that produced it. Never throws. */
  log: (r: { input: string; output: string; ok: boolean; engine: AgentRun["engine"]; fallback: boolean; tokensIn?: number; tokensOut?: number; latencyMs?: number; outcome?: string; costUsd?: number; backupModel?: string; failoverReason?: string }) => void;
}

/** True for the seeded version that no admin has changed (a rollback to it counts too). */
const pristine = (r: Resolved): boolean => r.ok && r.config.version.author === "seed";

export function openAgentCall(slug: string, builtin: { model: string; maxTokens: number }, opts: { task?: string; action?: string } = {}): AgentCall {
  const resolved = resolveAgent(slug, { task: opts.task ?? "" });
  const gate = opts.action ? gateAction(slug, opts.action) : { allowed: true, outcome: "n/a" as TierOutcome };
  const stopped = (!resolved.ok && resolved.reason !== "no-config") || !gate.allowed;
  const why = !gate.allowed ? "gated" : !resolved.ok ? resolved.reason : "";
  const live = resolved.ok && !pristine(resolved);

  const system = (base: string): string => {
    if (!resolved.ok) {
      // An agent with no published version still follows the Company rules; a paused or capped one does not call the model at all.
      let rules = "";
      // A store that cannot be read must never stop an agent: it keeps its built-in prompt, as before.
      if (resolved.reason === "no-config" && runtimeEnabled()) { try { rules = guidanceFor(slug).trim(); } catch { rules = ""; } }
      return rules ? `${base}

${rules}` : base;
    }
    // Untouched agent: its own prompt stays exactly as it was, plus the starting skill, memory and guardrails (not the role or instructions).
    if (!live) {
      const extra = resolved.config.supplement.trim();
      return extra ? (isOverlayAgent(slug) ? `${base}\n\n# Additional instructions from the administrator\n${extra}` : `${base}\n\n${extra}`) : base;
    }
    const cfg = resolved.config;
    // The assembled prompt, minus a placeholder instruction text an older seed may still carry.
    let layer = cfg.systemPrompt;
    if (PLACEHOLDER.test(cfg.version.instructions.trim())) layer = layer.replace(cfg.version.instructions.trim(), "");
    layer = layer.trim();
    if (!layer) return base;
    return isOverlayAgent(slug) ? `${base}\n\n# Additional instructions from the administrator\n${layer}` : layer;
  };

  const model = live && resolved.ok && resolved.config.model && resolved.config.model !== "—" ? resolved.config.model : builtin.model;
  const maxTokens = live && resolved.ok && resolved.config.maxTokens > 0 ? resolved.config.maxTokens : builtin.maxTokens;

  return {
    stopped, why, resolved, gate, system, model, maxTokens,
    log: (r) => { recordAgentRun(slug, { resolved, tierOutcome: gate.outcome, model, ...r }); },
  };
}
