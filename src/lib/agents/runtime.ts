// The runtime every agent calls: `resolveAgent(slug)` before the model call (loads the live config and assembles the prompt) and
// `gateAction(slug, action)` before any side effect (the approval-tier gate). `recordAgentRun` logs the run against the exact
// version that produced it. Where there is no config, no key, or the agent is paused, callers keep today's built-in behaviour.
//
// The gate sits IN FRONT of the existing Policy Gate / action log / undo, which keep running unchanged.

import { SAFEGUARD } from "./guard";
import { createHash } from "node:crypto";
import { costUsd } from "./model";
import { renderGlobalPolicy, renderPolicy } from "./policy";
import { renderDuties } from "./duties";
import { renderTools } from "./tool-defs";
import {
  draftVersion, getAgent, getAgentConnectors, getGuardrails, getDuties, getGlobalPolicy, getMemory, getPolicy, getTiers, listConnectors, listFiles, liveVersion, masterPaused,
  queueApproval, recordRun, capStatus, getOutputSpec,
} from "./store";
import { saveRunOutput } from "./output-store";
import { logDaily } from "./memory";
import { condenseFile, formatHit, retrieve } from "./memory-retrieve";
import { renderSkills, skillSummaries } from "./skills";
import { DAILY_IN_PROMPT, EMPTY_ROLE, MEMORY_PART_PATHS, RETRIEVED_MAX_CHARS, RETRIEVED_MAX_HITS, STABLE_IN_PROMPT_KB, isDailyPath, memoryPartIsEmpty, type Agent, type AgentFile, type AgentRun, type AgentVersion, type Guardrails, type LoadedAgentConfig, type Tier, type TierOutcome } from "./types";

/** In tests with no store path set, the runtime stays out of the way (agents keep their built-in prompts). */
export const runtimeEnabled = (): boolean => !(process.env.VITEST && !process.env.AGENT_CONFIG_STORE_PATH);

export type ResolveFailure = "no-config" | "paused" | "master-paused" | "over-cap";
export type Resolved = { ok: true; config: LoadedAgentConfig } | { ok: false; reason: ResolveFailure };

const bullets = (items: string[]): string => items.map((i) => `- ${i}`).join("\n");
const words = (s: string): string[] => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);

/** An SOP applies when its name shares a word with the task; with two or fewer SOPs they all apply. */
function sopMatches(files: AgentFile[], task: string): AgentFile[] {
  const sops = files.filter((f) => f.kind === "sop");
  if (sops.length <= 2) return sops;
  const t = new Set(words(task));
  return sops.filter((f) => words(f.path.replace(/\.[a-z]+$/i, "")).some((w) => t.has(w)));
}

/** How much supporting skill text one prompt may carry (the SKILL.md itself always loads in full). */
export const SUPPORT_BUDGET_BYTES = 12 * 1024;

/** The Company's global rules, then this agent's rules, then its tools guide, then its responsibilities and SOPs: the text added after its role and instructions. */
export const guidanceFor = (slug: string): string => [renderGlobalPolicy(getGlobalPolicy()), renderPolicy(getPolicy(slug)), renderDuties(getDuties(slug)), renderTools(slug)].filter((x) => x.trim()).join("\n\n");

export interface PromptParts {
  version: AgentVersion;
  guardrails: Guardrails;
  files: AgentFile[];
  maxMemoryKb: number;
  /** This agent's own rules (renderPolicy output). Placed after the role and instructions, before guardrails and files. */
  policy?: string;
  /** The skills from the shared library that are enabled for this agent: only their names and descriptions go in the prompt. */
  skills?: { name: string; description: string }[];
}

/**
 * The system prompt, in a fixed order: role, instructions, guardrails & brand voice, CLAUDE.md, matching SOPs and project context,
 * MEMORY.md, then the skill files (SKILL.md loads in full; supporting files are listed and load on demand).
 * The seeded version (author "seed", also what a rollback to it produces) is the original built-in prompt: the Role block joins from the first
 * edit onward, so an untouched agent behaves exactly as before.
 */
export function assemblePrompt(p: PromptParts, task = ""): string {
  const out: string[] = [];
  const { version: v, guardrails: g } = p;
  const roleFilled = Object.values(v.role).some((x) => x.trim());
  if (roleFilled && v.author !== "seed") {
    out.push([
      "# Role",
      v.role.responsibilities && `Responsibilities: ${v.role.responsibilities}`,
      v.role.inputs && `Inputs: ${v.role.inputs}`,
      v.role.outputStandard && `Output standard: ${v.role.outputStandard}`,
      v.role.stopRules && `Stop rules: ${v.role.stopRules}`,
      v.role.handoffs && `Hand-offs: ${v.role.handoffs}`,
    ].filter(Boolean).join("\n"));
  }
  if (v.instructions.trim()) out.push(v.instructions.trim());
  // The agent's rules come right after the agent's own role and instructions (so an untouched agent's original prompt still comes first, byte for
  // byte) and before its guardrails, files, memory and skills. They state that they win over anything that conflicts.
  if (p.policy?.trim()) out.push(p.policy.trim());

  const gr: string[] = [];
  if (g.brandVoice.trim()) gr.push(`Brand voice: ${g.brandVoice.trim()}`);
  if (g.bannedTerms.length) gr.push(`Never use these words or phrases:\n${bullets(g.bannedTerms)}`);
  if (g.neverDo.length) gr.push(`Never do any of these:\n${bullets(g.neverDo)}`);
  if (g.confirmBeforeDelete) gr.push("Always ask for confirmation before deleting anything.");
  if (gr.length) out.push(`# Guardrails\n${gr.join("\n\n")}`);

  const one = (kind: AgentFile["kind"]) => p.files.find((f) => f.kind === kind);
  const claude = one("claude_md");
  if (claude) out.push(`# CLAUDE.md\n${claude.content.trim()}`);
  for (const f of sopMatches(p.files, task)) out.push(`# SOP: ${f.path}\n${f.content.trim()}`);
  for (const f of p.files.filter((x) => x.kind === "project_context")) out.push(`# Project context: ${f.path}\n${f.content.trim()}`);
  const memory = one("memory_md");
  if (memory) out.push(`# MEMORY.md\n${memory.content.trim().slice(0, p.maxMemoryKb * 1024)}`);
  // The designed memory files: the user profile and long-term memory in the standard order, then any the admin added. The daily files (the detailed
  // history) are not loaded whole: what matches the request comes in as "Relevant memory" below. Untouched files (starting text only) are left out.
  let partBudget = p.maxMemoryKb * 1024;
  const parts = p.files.filter((x) => x.kind === "memory_part");
  const order = (f: AgentFile): number => { const i = MEMORY_PART_PATHS.indexOf(f.path); return i < 0 ? MEMORY_PART_PATHS.length : i; };
  const daily = parts.filter((f) => isDailyPath(f.path)).sort((a, b) => b.path.localeCompare(a.path)).slice(0, DAILY_IN_PROMPT).reverse();
  const stable = parts.filter((f) => !isDailyPath(f.path)).sort((a, b) => order(a) - order(b) || a.path.localeCompare(b.path));
  const loaded = new Set<string>(); // files whose every line is in the prompt: the retrieval below looks only at the rest
  for (const f of [...stable, ...daily]) {
    if (memoryPartIsEmpty(f.content) || partBudget <= 0) continue;
    // A big file is not loaded whole: its lines that match this request and its newest ones, up to a size; the rest is found by search.
    const big = f.content.length > STABLE_IN_PROMPT_KB * 1024;
    const cut = big ? condenseFile(f, task, Math.min(partBudget, STABLE_IN_PROMPT_KB * 1024)) : null;
    const text = (cut ? cut.text : f.content.trim()).slice(0, partBudget);
    partBudget -= text.length;
    out.push(`# Memory: ${f.path}${cut && cut.omitted ? ` (${cut.omitted} older lines are not shown: use memory_search)` : ""}\n${text}`);
    if (!cut || !cut.omitted) loaded.add(f.path);
  }
  // Everything else saved in memory (older days, the lines left out above) is searched for what matches THIS request, and only that comes along.
  if (task.trim() && partBudget > 0) {
    const rest = parts.filter((f) => !loaded.has(f.path) && !memoryPartIsEmpty(f.content));
    const shown = out.join("\n");
    const hits = retrieve(rest, task, { limit: RETRIEVED_MAX_HITS + 6, maxChars: Math.min(RETRIEVED_MAX_CHARS, partBudget) + 2000 }).filter((h) => !shown.includes(h.text)).slice(0, RETRIEVED_MAX_HITS);
    if (hits.length) out.push(`# Relevant memory (found for this request; more is in memory_search)\n${hits.map(formatHit).map((l) => `- ${l}`).join("\n")}`);
  }

  const library = renderSkills(p.skills ?? []);
  if (library) out.push(library);
  const skills = p.files.filter((f) => f.kind === "skill");
  const entry = skills.find((f) => f.path === "SKILL.md");
  if (entry) out.push(`# Skill: SKILL.md\n${entry.content.trim()}`);
  // A model call cannot ask for a file later, so supporting skill files are included in full, up to a cap; the rest are only named.
  let budget = SUPPORT_BUDGET_BYTES;
  const named: string[] = [];
  for (const f of skills.filter((x) => x !== entry)) {
    if (f.size <= budget) { out.push(`# Skill reference: ${f.path}\n${f.content.trim()}`); budget -= f.size; } else named.push(f.path);
  }
  if (named.length) out.push(`Further skill files exist but are not loaded (over the size budget): ${named.join(", ")}`);
  out.push(SAFEGUARD); // last, so it is the final word the model reads; in code, so it is not an admin setting
  return out.join("\n\n");
}

/** The files an agent has, with the staged changes of a draft laid over them (used to test a draft before it is published). */
function filesFor(slug: string, version: AgentVersion): AgentFile[] {
  const files = listFiles(slug).map((f) => ({ ...f }));
  for (const p of version.pendingFiles ?? []) {
    const at = files.find((f) => f.kind === p.kind && f.path === p.path);
    if (at) at.content = p.content;
    else files.push({ id: `pending_${p.path}`, agent: slug, kind: p.kind, path: p.path, content: p.content, hash: "", size: p.content.length, updatedAt: Date.now(), author: "", history: [] });
  }
  return files;
}

/** The prompt exactly as the agent would run it for a given version (live or draft) — used by the test runner and the preview. */
export function promptForVersion(slug: string, version: AgentVersion, task = ""): string {
  return assemblePrompt({ version, guardrails: getGuardrails(slug), files: filesFor(slug, version), maxMemoryKb: getMemory(slug).maxKb, skills: skillSummaries(slug), policy: guidanceFor(slug) }, task);
}

/** Identifies everything that shapes a loaded config, so a change to ANY of it (connectors, tiers, memory settings too) is picked up on the next run. */
function configHash(agent: Agent, version: AgentVersion, files: AgentFile[], g: Guardrails, extra: unknown): string {
  return createHash("sha256").update(JSON.stringify([getGlobalPolicy(), getPolicy(agent.slug), getDuties(agent.slug), agent.status, version.id, version.model, version.maxTokens, files.map((f) => `${f.path}:${f.hash}`), g, extra])).digest("hex").slice(0, 16);
}

const cache = new Map<string, LoadedAgentConfig>();

/** Step 1–3 of a run: switches, then the live version, its files, guardrails and connectors, assembled into the system prompt. */
export function resolveAgent(slug: string, opts: { task?: string; now?: number } = {}): Resolved {
  if (!runtimeEnabled()) return { ok: false, reason: "no-config" };
  try {
    const agent = getAgent(slug);
    const version = liveVersion(slug);
    if (!agent || !version) return { ok: false, reason: "no-config" };
    if (masterPaused()) return { ok: false, reason: "master-paused" };
    if (agent.status === "paused") return { ok: false, reason: "paused" };
    if (capStatus(slug, opts.now).stoppedBy) return { ok: false, reason: "over-cap" };

    const files = filesFor(slug, version);
    const guardrails = getGuardrails(slug);
    const memory = getMemory(slug);
    const skills = skillSummaries(slug);
    const hash = configHash(agent, version, files, guardrails, [getAgentConnectors(slug), getTiers(slug), memory, listConnectors().map((c) => `${c.id}:${c.type}`), skills]);
    const task = opts.task ?? "";
    const key = `${slug}:${hash}:${task}`;
    const hit = cache.get(key);
    if (hit) return { ok: true, config: hit };
    const policy = guidanceFor(slug);
    const library = listConnectors();
    const config: LoadedAgentConfig = {
      agent, version,
      systemPrompt: assemblePrompt({ version, guardrails, files, maxMemoryKb: memory.maxKb, policy, skills }, task),
      supplement: assemblePrompt({ version: { ...version, role: { ...EMPTY_ROLE }, instructions: "" }, guardrails, files, maxMemoryKb: memory.maxKb, policy, skills }, task),
      model: version.model, maxTokens: version.maxTokens, guardrails, tiers: getTiers(slug), memory,
      // Only the connectors this agent may use, at the access level set.
      connectors: getAgentConnectors(slug).flatMap((c) => { const l = library.find((x) => x.id === c.connectorId); return l ? [{ ...c, type: l.type, name: l.name }] : []; }),
      fileNames: files.map((f) => f.path), hash,
    };
    if (cache.size > 200) cache.clear();
    cache.set(key, config);
    return { ok: true, config };
  } catch {
    return { ok: false, reason: "no-config" };
  }
}

/** Is the agent allowed to call this connector type? (Read = fetch data; write = act on it.) */
export function mayUseConnector(config: LoadedAgentConfig, type: string, need: "read" | "write" = "read"): boolean {
  const c = config.connectors.find((x) => x.type === type);
  return !!c && (need === "read" || c.access === "write");
}

/**
 * May this agent use a service of this type? With no config (or the center off) the answer is yes, so nothing changes until an
 * administrator removes a connector on the agent's Connectors tab. Used where the agent's code reaches an optional service.
 */
export function connectorAllowed(slug: string, type: string, need: "read" | "write" = "read"): boolean {
  const r = resolveAgent(slug);
  if (!r.ok) return r.reason === "no-config" || r.reason === "over-cap";
  return mayUseConnector(r.config, type, need);
}

// ─── The approval-tier gate ───────────────────────────────────────────────────────────────────────────────────────

export interface GateResult { allowed: boolean; outcome: TierOutcome; tier: Tier | null; approvalId?: string; reason: string }

/**
 * Every side-effect an agent proposes goes through here first.
 *  automate           → runs at once, logged.
 *  human_approval     → with a person acting it counts as approved; without one it is queued for an admin and does not run.
 *  never_autonomous   → the agent never executes it; a person doing it themselves is allowed, an agent on its own is not.
 * An action the registry doesn't know is treated as human approval (the safe default).
 */
export function gateAction(slug: string, action: string, ctx: { humanPresent?: boolean; detail?: string } = {}): GateResult {
  if (!runtimeEnabled()) return { allowed: true, outcome: "n/a", tier: null, reason: "Configuration Center not active." };
  try {
    const agent = getAgent(slug);
    if (!agent) return { allowed: true, outcome: "n/a", tier: null, reason: "Agent not registered." };
    if (masterPaused() || agent.status === "paused") return { allowed: false, outcome: "blocked", tier: null, reason: "This agent is paused." };
    const entry = getTiers(slug)[action];
    const tier: Tier = entry?.tier ?? "human_approval";
    if (tier === "automate") return { allowed: true, outcome: "automated", tier, reason: "Automated." };
    if (ctx.humanPresent) return { allowed: true, outcome: "human_approved", tier, reason: "A person is doing this themselves." };
    if (tier === "never_autonomous") return { allowed: false, outcome: "blocked", tier, reason: "Never autonomous: draft only." };
    const item = queueApproval(slug, action, ctx.detail ?? "");
    return { allowed: false, outcome: "queued", tier, approvalId: item.id, reason: "Queued for an admin to approve." };
  } catch {
    return { allowed: true, outcome: "n/a", tier: null, reason: "Gate unavailable." };
  }
}

// ─── Run log ──────────────────────────────────────────────────────────────────────────────────────────────────────

export interface RunInfo {
  resolved?: Resolved;
  input: string;
  output: string;
  ok: boolean;
  engine: AgentRun["engine"];
  model?: string;
  /** Set when OmniRoute answered: the model it used and why the main call was not used. */
  backupModel?: string;
  failoverReason?: string;
  tokensIn?: number;
  tokensOut?: number;
  latencyMs?: number;
  tierOutcome?: TierOutcome;
  fallback?: boolean;
  outcome?: string;
  source?: AgentRun["source"];
  /** Set for a model that costs nothing per call (a local one); otherwise the price table is used. */
  costUsd?: number;
}

/** Records a run against the version that produced it. Never throws: logging must not break an agent. */
export function recordAgentRun(slug: string, r: RunInfo): AgentRun | null {
  if (!runtimeEnabled()) return null;
  try {
    const cfg = r.resolved?.ok ? r.resolved.config : null;
    // A run OmniRoute answered shows the backup model (its cost is an estimate: OmniRoute's prices are not known here).
    const model = r.backupModel || (r.model ?? cfg?.model ?? "");
    const tokensIn = r.tokensIn ?? 0;
    const tokensOut = r.tokensOut ?? 0;
    const run = recordRun({
      agent: slug, versionId: cfg?.version.id ?? null, versionN: cfg?.version.n ?? null, at: Date.now(), input: r.input, output: r.output, ok: r.ok, engine: r.engine, model,
      tokensIn, tokensOut, costUsd: r.costUsd ?? costUsd(model, tokensIn, tokensOut), latencyMs: r.latencyMs ?? 0, tierOutcome: r.tierOutcome ?? "n/a", fallback: r.fallback ?? false,
      outcome: r.outcome ?? "", source: r.source ?? "run",
      ...(r.backupModel ? { backupModel: r.backupModel, failoverReason: (r.failoverReason ?? "").slice(0, 40) } : {}),
    });
    // Everything that happens is written to today's daily memory file, so the agent (and its owner) can look back at recent conversations and activity.
    // Tool calls, scheduled tasks and test-suite runs are not conversations, and are left out.
    const o = r.outcome ?? "";
    if ((r.source ?? "run") === "run" ? !/^(tool call|scheduled task)/.test(o) : o === "ask") {
      logDaily(slug, { at: run.at, input: r.input.replace(/^Ask:\s*/, ""), output: r.output, ok: r.ok, kind: o === "ask" ? "Chat" : "Run" });
    }
    // The agent's Output option: also keep this run's answer as a file (the whole answer, not the clipped copy in the run log).
    if (r.ok && (r.source ?? "run") === "run") {
      try {
        const spec = getOutputSpec(slug);
        if (spec.enabled) saveRunOutput(spec, { slug, agentName: getAgent(slug)?.name ?? slug, runId: run.id, at: run.at, input: r.input, output: r.output });
      } catch { /* a file that cannot be saved never breaks the agent */ }
    }
    return run;
  } catch {
    return null;
  }
}

export { draftVersion };
